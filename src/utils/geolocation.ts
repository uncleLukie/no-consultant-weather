import { RadarLocation, UserLocation, LocationSource } from '../types/radar';
import { getApiBaseUrl } from './apiConfig';
import { calculateExactDistanceKm } from './radarProjection';

export type { UserLocation, LocationSource };

/**
 * Geolocation utilities for finding nearest radar locations and resolving user position
 */

export interface RadarWithDistance extends RadarLocation {
  distance: number; // Distance in kilometers
}

const GEOCODE_TIMEOUT_MS = 5000;

const AU_STATE_CODES = new Set(['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'NT', 'ACT']);

const AU_STATE_NAME_TO_CODE: Record<string, string> = {
  'new south wales': 'NSW',
  victoria: 'VIC',
  queensland: 'QLD',
  'western australia': 'WA',
  'south australia': 'SA',
  tasmania: 'TAS',
  'northern territory': 'NT',
  'australian capital territory': 'ACT',
};

interface TimezoneCity {
  lat: number;
  lng: number;
  name: string;
  state: string;
}

const SYDNEY_TZ: TimezoneCity = { lat: -33.8688, lng: 151.2093, name: 'Sydney', state: 'NSW' };
const MELBOURNE_TZ: TimezoneCity = { lat: -37.8136, lng: 144.9631, name: 'Melbourne', state: 'VIC' };
const BRISBANE_TZ: TimezoneCity = { lat: -27.4698, lng: 153.0251, name: 'Brisbane', state: 'QLD' };
const PERTH_TZ: TimezoneCity = { lat: -31.9505, lng: 115.8605, name: 'Perth', state: 'WA' };
const ADELAIDE_TZ: TimezoneCity = { lat: -34.9285, lng: 138.6007, name: 'Adelaide', state: 'SA' };
const HOBART_TZ: TimezoneCity = { lat: -42.8821, lng: 147.3272, name: 'Hobart', state: 'TAS' };
const DARWIN_TZ: TimezoneCity = { lat: -12.4634, lng: 130.8456, name: 'Darwin', state: 'NT' };
const BROKEN_HILL_TZ: TimezoneCity = { lat: -31.9539, lng: 141.4539, name: 'Broken Hill', state: 'NSW' };
const LORD_HOWE_TZ: TimezoneCity = { lat: -31.5553, lng: 159.0821, name: 'Lord Howe Island', state: 'NSW' };
const EUCLA_TZ: TimezoneCity = { lat: -31.6761, lng: 128.8891, name: 'Eucla', state: 'WA' };
const AIRLIE_BEACH_TZ: TimezoneCity = { lat: -20.2678, lng: 148.7169, name: 'Airlie Beach', state: 'QLD' };
const NORFOLK_TZ: TimezoneCity = { lat: -29.0408, lng: 167.9547, name: 'Norfolk Island', state: 'OTHER' };

const AUSTRALIAN_TIMEZONE_MAP: Record<string, TimezoneCity> = {
  'Australia/Sydney': SYDNEY_TZ,
  'Australia/NSW': SYDNEY_TZ,
  'Australia/Canberra': SYDNEY_TZ,
  'Australia/ACT': SYDNEY_TZ,
  'Australia/Melbourne': MELBOURNE_TZ,
  'Australia/Victoria': MELBOURNE_TZ,
  'Australia/Brisbane': BRISBANE_TZ,
  'Australia/Queensland': BRISBANE_TZ,
  'Australia/Perth': PERTH_TZ,
  'Australia/West': PERTH_TZ,
  'Australia/Adelaide': ADELAIDE_TZ,
  'Australia/South': ADELAIDE_TZ,
  'Australia/Hobart': HOBART_TZ,
  'Australia/Tasmania': HOBART_TZ,
  'Australia/Currie': HOBART_TZ,
  'Australia/Darwin': DARWIN_TZ,
  'Australia/North': DARWIN_TZ,
  'Australia/Broken_Hill': BROKEN_HILL_TZ,
  'Australia/Yancowinna': BROKEN_HILL_TZ,
  'Australia/Lord_Howe': LORD_HOWE_TZ,
  'Australia/LHI': LORD_HOWE_TZ,
  'Australia/Eucla': EUCLA_TZ,
  'Australia/Lindeman': AIRLIE_BEACH_TZ,
  'Pacific/Norfolk': NORFOLK_TZ,
};

export const DEFAULT_AUSTRALIAN_LOCATION: UserLocation = {
  lat: -33.8688,
  lng: 151.2093,
  name: 'Sydney',
  state: 'NSW',
  source: 'default',
};

function normalizeAustralianState(code?: unknown, name?: unknown): string | undefined {
  if (typeof code === 'string') {
    const trimmed = code.trim().toUpperCase();
    const isoMatch = trimmed.match(/^AU-([A-Z]{2,3})$/);
    if (isoMatch && AU_STATE_CODES.has(isoMatch[1])) {
      return isoMatch[1];
    }
    if (AU_STATE_CODES.has(trimmed)) {
      return trimmed;
    }
  }

  if (typeof name === 'string') {
    const trimmed = name.trim();
    const upper = trimmed.toUpperCase();
    if (AU_STATE_CODES.has(upper)) {
      return upper;
    }
    const mapped = AU_STATE_NAME_TO_CODE[trimmed.toLowerCase()];
    if (mapped) {
      return mapped;
    }
  }

  return undefined;
}

/**
 * Validate whether coordinates fall within Australia and its external territories.
 */
export function isValidAustralianCoords(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -46 &&
    lat <= -8 &&
    lng >= 96 &&
    lng <= 170
  );
}

/**
 * Get user's current position using browser geolocation API.
 * Returns `{ lat, lng }` for backward compatibility.
 */
export async function getCurrentPosition(): Promise<UserLocation> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported by your browser'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
      },
      (error) => {
        // Provide more helpful error messages based on error code
        let errorMessage = 'Unable to get your location';

        switch (error.code) {
          case error.PERMISSION_DENIED:
            errorMessage =
              'Location access denied. Please enable location permissions in your browser settings (Settings → Safari → Location Services).';
            break;
          case error.POSITION_UNAVAILABLE:
            errorMessage = 'Location information unavailable. Please try again.';
            break;
          case error.TIMEOUT:
            errorMessage = 'Location request timed out. Please try again.';
            break;
          default:
            errorMessage = `Geolocation error: ${error.message}`;
        }

        reject(new Error(errorMessage));
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 300000, // Cache position for 5 minutes
      }
    );
  });
}

/**
 * Reverse geocode coordinates client-side via BigDataCloud's free keyless API.
 * Gracefully returns null on network error, timeout, or non-OK response.
 */
export async function reverseGeocodeClient(
  lat: number,
  lng: number
): Promise<{ name?: string; state?: string; postcode?: string } | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GEOCODE_TIMEOUT_MS);

  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`;
    const response = await fetch(url, { signal: controller.signal });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    if (!data || typeof data !== 'object') {
      return null;
    }

    const rawName =
      (typeof data.locality === 'string' && data.locality.trim()) ||
      (typeof data.city === 'string' && data.city.trim()) ||
      undefined;

    const state = normalizeAustralianState(
      data.principalSubdivisionCode,
      data.principalSubdivision
    );

    const postcode =
      (typeof data.postcode === 'string' && data.postcode.trim()) || undefined;

    if (!rawName && !state && !postcode) {
      return null;
    }

    return {
      ...(rawName ? { name: rawName } : {}),
      ...(state ? { state } : {}),
      ...(postcode ? { postcode } : {}),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Get precise GPS location enriched with suburb/state/postcode via client-side reverse geocoding.
 */
export async function getPreciseUserLocation(): Promise<UserLocation> {
  const coords = await getCurrentPosition();
  const geo = await reverseGeocodeClient(coords.lat, coords.lng);

  return {
    lat: coords.lat,
    lng: coords.lng,
    ...(geo?.name ? { name: geo.name } : {}),
    ...(geo?.state ? { state: geo.state } : {}),
    ...(geo?.postcode ? { postcode: geo.postcode } : {}),
    source: 'gps',
    updatedAt: Date.now(),
  };
}

/**
 * Fetch approximate IP-based location from Cloudflare edge (`/api/location`).
 * Returns null if outside Australia or on network/API failure (never throws).
 */
export async function fetchEdgeLocation(): Promise<UserLocation | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GEOCODE_TIMEOUT_MS);

  try {
    const response = await fetch(`${getApiBaseUrl()}/api/location`, {
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    if (!data || data.inAustralia !== true) {
      return null;
    }

    const lat =
      typeof data.lat === 'number'
        ? data.lat
        : typeof data.lat === 'string' && data.lat.trim() !== ''
          ? Number(data.lat)
          : NaN;
    const lng =
      typeof data.lng === 'number'
        ? data.lng
        : typeof data.lng === 'string' && data.lng.trim() !== ''
          ? Number(data.lng)
          : NaN;

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }

    const name =
      (typeof data.name === 'string' && data.name.trim()) ||
      (typeof data.city === 'string' && data.city.trim()) ||
      undefined;

    const rawState =
      typeof data.state === 'string' && data.state.trim()
        ? normalizeAustralianState(data.state, data.state) || data.state.trim()
        : typeof data.region === 'string' && data.region.trim()
          ? normalizeAustralianState(data.regionCode, data.region) || data.region.trim()
          : undefined;

    const postcode =
      (typeof data.postcode === 'string' && data.postcode.trim()) ||
      (typeof data.postalCode === 'string' && data.postalCode.trim()) ||
      undefined;

    return {
      lat,
      lng,
      ...(name ? { name } : {}),
      ...(rawState ? { state: rawState } : {}),
      ...(postcode ? { postcode } : {}),
      source: 'ip',
      accuracyKm: 15,
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Estimate Australian city from an IANA timezone string (or the browser's local timezone).
 * Returns null for non-Australian timezones.
 */
export function guessLocationFromTimezone(timeZone?: string): UserLocation | null {
  let tz = timeZone;
  if (!tz) {
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return null;
    }
  }

  if (!tz) {
    return null;
  }

  const city = AUSTRALIAN_TIMEZONE_MAP[tz];
  if (!city) {
    return null;
  }

  return {
    lat: city.lat,
    lng: city.lng,
    name: city.name,
    state: city.state,
    source: 'timezone',
    accuracyKm: 50,
    updatedAt: Date.now(),
  };
}

/**
 * Resolve an initial location without prompting the user:
 * 1. Cloudflare edge IP geolocation (`/api/location`)
 * 2. Browser IANA timezone heuristic
 * 3. Default Australian location (Sydney, NSW)
 */
export async function resolveSmartLocation(): Promise<UserLocation> {
  const edgeLocation = await fetchEdgeLocation();
  if (edgeLocation) {
    return edgeLocation;
  }

  const tzLocation = guessLocationFromTimezone();
  if (tzLocation) {
    return tzLocation;
  }

  return { ...DEFAULT_AUSTRALIAN_LOCATION };
}

/**
 * Safely query the browser's geolocation permission state.
 */
export async function getGeolocationPermissionState(): Promise<
  'granted' | 'prompt' | 'denied' | 'unsupported'
> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return 'unsupported';
  }

  if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
    return 'prompt';
  }

  try {
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    if (
      status.state === 'granted' ||
      status.state === 'prompt' ||
      status.state === 'denied'
    ) {
      return status.state;
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

/**
 * Calculate distance between two points using Haversine formula
 * Returns distance in rounded kilometers
 */
export function calculateDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  return Math.round(calculateExactDistanceKm(lat1, lng1, lat2, lng2));
}

/**
 * Find nearest radars to a given location
 * Returns radars sorted by distance with distance information
 */
export function findNearestRadars(
  userLat: number,
  userLng: number,
  radars: RadarLocation[],
  limit?: number
): RadarWithDistance[] {
  const radarsWithDistance: RadarWithDistance[] = radars.map((radar) => ({
    ...radar,
    distance: calculateDistance(userLat, userLng, radar.lat, radar.lng),
  }));

  // Sort by distance (closest first)
  radarsWithDistance.sort((a, b) => a.distance - b.distance);

  // Return limited results if specified
  return limit ? radarsWithDistance.slice(0, limit) : radarsWithDistance;
}

/**
 * Basic Australian postcode to approximate coordinates mapping
 * This is a simplified lookup for common postcodes
 * For production, consider using a proper geocoding API
 */
const POSTCODE_MAP: Record<string, UserLocation> = {
  // NSW
  '2000': { lat: -33.8688, lng: 151.2093 }, // Sydney CBD
  '2010': { lat: -33.8812, lng: 151.2020 }, // Surry Hills
  '2060': { lat: -33.8200, lng: 151.1800 }, // North Sydney
  '2100': { lat: -33.7500, lng: 151.2500 }, // Northern Beaches
  '2150': { lat: -33.8000, lng: 151.0000 }, // Parramatta
  '2300': { lat: -32.9267, lng: 151.7789 }, // Newcastle
  '2500': { lat: -34.4278, lng: 150.8931 }, // Wollongong
  '2600': { lat: -35.2809, lng: 149.1300 }, // Canberra

  // VIC
  '3000': { lat: -37.8136, lng: 144.9631 }, // Melbourne CBD
  '3004': { lat: -37.8300, lng: 144.9800 }, // Melbourne inner
  '3121': { lat: -37.8200, lng: 145.0000 }, // Richmond
  '3150': { lat: -37.9000, lng: 145.1300 }, // Glen Waverley
  '3175': { lat: -38.0000, lng: 145.1800 }, // Dandenong
  '3550': { lat: -36.7667, lng: 144.2833 }, // Bendigo
  '3850': { lat: -37.2833, lng: 146.4167 }, // Sale

  // QLD
  '4000': { lat: -27.4698, lng: 153.0251 }, // Brisbane CBD
  '4101': { lat: -27.4833, lng: 153.0167 }, // South Brisbane
  '4217': { lat: -28.0167, lng: 153.4000 }, // Gold Coast
  '4350': { lat: -27.5598, lng: 151.9507 }, // Toowoomba
  '4810': { lat: -19.2590, lng: 146.8169 }, // Townsville
  '4870': { lat: -16.9186, lng: 145.7781 }, // Cairns

  // SA
  '5000': { lat: -34.9285, lng: 138.6007 }, // Adelaide CBD
  '5062': { lat: -34.9667, lng: 138.6333 }, // Adelaide inner
  '5095': { lat: -34.8333, lng: 138.6667 }, // Mawson Lakes
  '5290': { lat: -37.8278, lng: 140.7825 }, // Mount Gambier

  // WA
  '6000': { lat: -31.9505, lng: 115.8605 }, // Perth CBD
  '6008': { lat: -31.9167, lng: 115.8000 }, // Subiaco
  '6160': { lat: -32.0333, lng: 115.8333 }, // Fremantle
  '6430': { lat: -30.7497, lng: 121.4655 }, // Kalgoorlie
  '6725': { lat: -17.9614, lng: 122.2359 }, // Broome

  // TAS
  '7000': { lat: -42.8821, lng: 147.3272 }, // Hobart
  '7250': { lat: -41.4332, lng: 147.1441 }, // Launceston

  // NT
  '0800': { lat: -12.4634, lng: 130.8456 }, // Darwin
  '0870': { lat: -23.6980, lng: 133.8807 }, // Alice Springs
};

/**
 * Get coordinates for an Australian postcode
 * Returns null if postcode not found
 */
export function getCoordinatesFromPostcode(postcode: string): UserLocation | null {
  const cleaned = postcode.trim();

  // Direct lookup
  if (POSTCODE_MAP[cleaned]) {
    return POSTCODE_MAP[cleaned];
  }

  // Try to find approximate match (e.g., 2001 -> use 2000)
  const prefix = cleaned.substring(0, 3);
  for (const key in POSTCODE_MAP) {
    if (key.startsWith(prefix)) {
      return POSTCODE_MAP[key];
    }
  }

  return null;
}

/**
 * Validate Australian postcode format (4 digits)
 */
export function isValidAustralianPostcode(postcode: string): boolean {
  return /^\d{4}$/.test(postcode.trim());
}

/**
 * Save user location preference to localStorage
 */
export function saveLocationPreference(location: UserLocation): void {
  try {
    localStorage.setItem('userLocation', JSON.stringify(location));
  } catch (error) {
    console.error('Failed to save location preference:', error);
  }
}

/**
 * Load user location preference from localStorage
 */
export function loadLocationPreference(): UserLocation | null {
  try {
    const stored = localStorage.getItem('userLocation');
    return stored ? JSON.parse(stored) : null;
  } catch (error) {
    console.error('Failed to load location preference:', error);
    return null;
  }
}

/**
 * Clear saved location preference
 */
export function clearLocationPreference(): void {
  try {
    localStorage.removeItem('userLocation');
  } catch (error) {
    console.error('Failed to clear location preference:', error);
  }
}
