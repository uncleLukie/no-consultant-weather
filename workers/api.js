/**
 * No-Consultant Weather - Cloudflare Worker API
 *
 * Proxies BoM radar loops, Open-Meteo weather & geocoding, and Cloudflare
 * IP geolocation with multi-layer edge/memory caching and abuse protection.
 */

export const USER_AGENT = 'NoConsultantWeather/2.0 (+https://ncw.unclelukie.com)';
export const FETCH_TIMEOUT_MS = 8000;
export const RADAR_PRODUCT_ID_REGEX = /^IDR\d{2,3}[1234I]$/;
export const AU_BOUNDS = Object.freeze({
  minLat: -46,
  maxLat: -8,
  minLng: 96,
  maxLng: 170,
});

export const RADAR_CACHE_TTL_SEC = 120;
export const WEATHER_CACHE_TTL_SEC = 600;
export const GEOCODE_CACHE_TTL_SEC = 86400;
export const MAX_CACHE_ENTRIES = 500;

export const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
});

const ALLOWED_EXACT_ORIGINS = new Set([
  'https://ncw.unclelukie.com',
  'https://no-consultant-weather.pages.dev',
]);

const ALLOWED_ORIGIN_PATTERNS = [
  /^https:\/\/[a-z0-9-]+\.no-consultant-weather\.pages\.dev$/,
  /^http:\/\/localhost(:\d{1,5})?$/,
  /^http:\/\/127\.0\.0\.1(:\d{1,5})?$/,
];

const COMPASS_DIRECTIONS = [
  'N', 'NNE', 'NE', 'ENE',
  'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW',
  'W', 'WNW', 'NW', 'NNW',
];

const AU_STATE_MAP = {
  'new south wales': 'NSW',
  nsw: 'NSW',
  victoria: 'VIC',
  vic: 'VIC',
  queensland: 'QLD',
  qld: 'QLD',
  'south australia': 'SA',
  sa: 'SA',
  'western australia': 'WA',
  wa: 'WA',
  tasmania: 'TAS',
  tas: 'TAS',
  'northern territory': 'NT',
  nt: 'NT',
  'australian capital territory': 'ACT',
  act: 'ACT',
  'jervis bay territory': 'ACT',
  'norfolk island': 'NI',
  ni: 'NI',
  'christmas island': 'WA',
  'cocos (keeling) islands': 'WA',
};

export const AU_CITIES = [
  // Capitals
  { name: 'Sydney', state: 'NSW', lat: -33.8688, lng: 151.2093 },
  { name: 'Melbourne', state: 'VIC', lat: -37.8136, lng: 144.9631 },
  { name: 'Brisbane', state: 'QLD', lat: -27.4698, lng: 153.0251 },
  { name: 'Perth', state: 'WA', lat: -31.9505, lng: 115.8605 },
  { name: 'Adelaide', state: 'SA', lat: -34.9285, lng: 138.6007 },
  { name: 'Hobart', state: 'TAS', lat: -42.8821, lng: 147.3272 },
  { name: 'Darwin', state: 'NT', lat: -12.4634, lng: 130.8456 },
  { name: 'Canberra', state: 'ACT', lat: -35.2809, lng: 149.1300 },

  // NSW Regional
  { name: 'Newcastle', state: 'NSW', lat: -32.9283, lng: 151.7817 },
  { name: 'Wollongong', state: 'NSW', lat: -34.4278, lng: 150.8931 },
  { name: 'Albury', state: 'NSW', lat: -36.0737, lng: 146.9135 },
  { name: 'Wagga Wagga', state: 'NSW', lat: -35.1082, lng: 147.3598 },
  { name: 'Tamworth', state: 'NSW', lat: -31.0927, lng: 150.9320 },
  { name: 'Port Macquarie', state: 'NSW', lat: -31.4333, lng: 152.9000 },
  { name: 'Orange', state: 'NSW', lat: -33.2833, lng: 149.1000 },
  { name: 'Dubbo', state: 'NSW', lat: -32.2569, lng: 148.6011 },
  { name: 'Nowra', state: 'NSW', lat: -34.8800, lng: 150.6000 },
  { name: 'Bathurst', state: 'NSW', lat: -33.4193, lng: 149.5775 },
  { name: 'Coffs Harbour', state: 'NSW', lat: -30.2963, lng: 153.1157 },
  { name: 'Lismore', state: 'NSW', lat: -28.8135, lng: 153.2773 },
  { name: 'Byron Bay', state: 'NSW', lat: -28.6474, lng: 153.6020 },
  { name: 'Grafton', state: 'NSW', lat: -29.6900, lng: 152.9333 },
  { name: 'Armidale', state: 'NSW', lat: -30.5136, lng: 151.6662 },
  { name: 'Moree', state: 'NSW', lat: -29.4658, lng: 149.8417 },
  { name: 'Broken Hill', state: 'NSW', lat: -31.9567, lng: 141.4678 },

  // VIC Regional
  { name: 'Geelong', state: 'VIC', lat: -38.1499, lng: 144.3617 },
  { name: 'Ballarat', state: 'VIC', lat: -37.5622, lng: 143.8503 },
  { name: 'Bendigo', state: 'VIC', lat: -36.7570, lng: 144.2794 },
  { name: 'Mildura', state: 'VIC', lat: -34.2080, lng: 142.1246 },
  { name: 'Shepparton', state: 'VIC', lat: -36.3805, lng: 145.3987 },
  { name: 'Warrnambool', state: 'VIC', lat: -38.3830, lng: 142.4880 },
  { name: 'Traralgon', state: 'VIC', lat: -38.1958, lng: 146.5403 },
  { name: 'Sale', state: 'VIC', lat: -38.1064, lng: 147.0680 },
  { name: 'Horsham', state: 'VIC', lat: -36.7113, lng: 142.1998 },
  { name: 'Bairnsdale', state: 'VIC', lat: -37.8286, lng: 147.6275 },

  // QLD Regional
  { name: 'Gold Coast', state: 'QLD', lat: -28.0167, lng: 153.4000 },
  { name: 'Sunshine Coast', state: 'QLD', lat: -26.6500, lng: 153.0667 },
  { name: 'Townsville', state: 'QLD', lat: -19.2590, lng: 146.8169 },
  { name: 'Cairns', state: 'QLD', lat: -16.9186, lng: 145.7781 },
  { name: 'Toowoomba', state: 'QLD', lat: -27.5598, lng: 151.9507 },
  { name: 'Mackay', state: 'QLD', lat: -21.1411, lng: 149.1860 },
  { name: 'Rockhampton', state: 'QLD', lat: -23.3791, lng: 150.5100 },
  { name: 'Bundaberg', state: 'QLD', lat: -24.8661, lng: 152.3489 },
  { name: 'Hervey Bay', state: 'QLD', lat: -25.2882, lng: 152.7677 },
  { name: 'Gladstone', state: 'QLD', lat: -23.8489, lng: 151.2555 },
  { name: 'Mount Isa', state: 'QLD', lat: -20.7256, lng: 139.4927 },
  { name: 'Longreach', state: 'QLD', lat: -23.4422, lng: 144.2489 },
  { name: 'Emerald', state: 'QLD', lat: -23.5273, lng: 148.1646 },
  { name: 'Roma', state: 'QLD', lat: -26.5733, lng: 148.7869 },
  { name: 'Charleville', state: 'QLD', lat: -26.4016, lng: 146.2383 },
  { name: 'Weipa', state: 'QLD', lat: -12.6333, lng: 141.8833 },
  { name: 'Willis Island', state: 'QLD', lat: -16.2881, lng: 149.9650 },

  // SA Regional
  { name: 'Mount Gambier', state: 'SA', lat: -37.8284, lng: 140.7804 },
  { name: 'Whyalla', state: 'SA', lat: -33.0333, lng: 137.5667 },
  { name: 'Port Augusta', state: 'SA', lat: -32.4936, lng: 137.7743 },
  { name: 'Ceduna', state: 'SA', lat: -32.1268, lng: 133.6743 },
  { name: 'Port Lincoln', state: 'SA', lat: -34.7240, lng: 135.8586 },
  { name: 'Coober Pedy', state: 'SA', lat: -29.0135, lng: 134.7544 },
  { name: 'Renmark', state: 'SA', lat: -34.1743, lng: 140.7443 },

  // WA Regional
  { name: 'Bunbury', state: 'WA', lat: -33.3271, lng: 115.6414 },
  { name: 'Geraldton', state: 'WA', lat: -28.7774, lng: 114.6150 },
  { name: 'Albany', state: 'WA', lat: -35.0269, lng: 117.8837 },
  { name: 'Kalgoorlie', state: 'WA', lat: -30.7490, lng: 121.4660 },
  { name: 'Broome', state: 'WA', lat: -17.9614, lng: 122.2359 },
  { name: 'Karratha', state: 'WA', lat: -20.7364, lng: 116.8463 },
  { name: 'Port Hedland', state: 'WA', lat: -20.3106, lng: 118.6011 },
  { name: 'Esperance', state: 'WA', lat: -33.8613, lng: 121.8914 },
  { name: 'Carnarvon', state: 'WA', lat: -24.8840, lng: 113.6594 },
  { name: 'Kununurra', state: 'WA', lat: -15.7736, lng: 128.7386 },
  { name: 'Newman', state: 'WA', lat: -23.3569, lng: 119.7319 },

  // TAS Regional
  { name: 'Launceston', state: 'TAS', lat: -41.4332, lng: 147.1441 },
  { name: 'Devonport', state: 'TAS', lat: -41.1789, lng: 146.3519 },
  { name: 'Burnie', state: 'TAS', lat: -41.0510, lng: 145.9068 },

  // NT Regional
  { name: 'Alice Springs', state: 'NT', lat: -23.6980, lng: 133.8807 },
  { name: 'Katherine', state: 'NT', lat: -14.4652, lng: 132.2635 },
  { name: 'Tennant Creek', state: 'NT', lat: -19.6497, lng: 134.1910 },
  { name: 'Nhulunbuy', state: 'NT', lat: -12.1825, lng: 136.7819 },

  // External Territories
  { name: 'Norfolk Island', state: 'NI', lat: -29.0408, lng: 167.9547 },
  { name: 'Christmas Island', state: 'WA', lat: -10.4475, lng: 105.6904 },
  { name: 'Cocos Islands', state: 'WA', lat: -12.1642, lng: 96.8710 },
];

/**
 * Creates a bounded TTL in-memory cache that evicts oldest entries when full.
 */
export function createBoundedCache(maxSize = MAX_CACHE_ENTRIES) {
  const store = new Map();

  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    set(key, value, ttlMs) {
      if (store.has(key)) {
        store.delete(key);
      } else {
        while (store.size >= maxSize) {
          const oldestKey = store.keys().next().value;
          if (oldestKey === undefined) break;
          store.delete(oldestKey);
        }
      }
      store.set(key, {
        value,
        expiresAt: Date.now() + ttlMs,
      });
    },
    clear() {
      store.clear();
    },
    get size() {
      return store.size;
    },
  };
}

const radarCache = createBoundedCache(MAX_CACHE_ENTRIES);
const weatherCache = createBoundedCache(MAX_CACHE_ENTRIES);
const geocodeCache = createBoundedCache(MAX_CACHE_ENTRIES);

/**
 * Clears all in-memory Worker caches (primarily for testing).
 */
export function clearCaches() {
  radarCache.clear();
  weatherCache.clear();
  geocodeCache.clear();
}

/**
 * Validates whether an Origin header is permitted to access /api/* endpoints.
 */
export function isAllowedOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  if (ALLOWED_EXACT_ORIGINS.has(origin)) return true;
  return ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
}

/**
 * Builds CORS headers without wildcard '*' exposure.
 */
export function buildCorsHeaders(origin) {
  if (origin && isAllowedOrigin(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
  }
  return {
    Vary: 'Origin',
  };
}

/**
 * Validates and normalizes a BoM radar product ID to uppercase.
 */
export function normalizeProductId(productId) {
  if (typeof productId !== 'string') return null;
  const normalized = productId.trim().toUpperCase();
  return RADAR_PRODUCT_ID_REGEX.test(normalized) ? normalized : null;
}

/**
 * Checks whether coordinates fall within the Australian region bounding box.
 */
export function isWithinAustralia(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= AU_BOUNDS.minLat &&
    lat <= AU_BOUNDS.maxLat &&
    lng >= AU_BOUNDS.minLng &&
    lng <= AU_BOUNDS.maxLng
  );
}

/**
 * Snaps a latitude or longitude to a 0.05-degree grid, formatted to 2 decimal places.
 */
export function snapCoordinate(val) {
  const snapped = Math.round(val * 20) / 20;
  return (Object.is(snapped, -0) ? 0 : snapped).toFixed(2);
}

/**
 * Sanitizes user-provided location strings by stripping control/HTML characters.
 */
export function sanitizeText(value, maxLength = 60) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\x00-\x1F\x7F<>"`\\;{}[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Maps Australian state/territory names or codes to standard abbreviations.
 */
export function mapAuStateCode(region) {
  if (!region || typeof region !== 'string') return '';
  const trimmed = region.trim();
  if (!trimmed) return '';
  const mapped = AU_STATE_MAP[trimmed.toLowerCase()];
  if (mapped) return mapped;
  return sanitizeText(trimmed, 16);
}

/**
 * Calculates great-circle distance in km between two lat/lng points (Haversine).
 */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Finds the nearest curated Australian city/regional hub to the given coordinates.
 */
export function findNearestAustralianCity(lat, lng) {
  let nearest = AU_CITIES[0];
  let minDist = Infinity;

  for (const city of AU_CITIES) {
    const dist = haversineKm(lat, lng, city.lat, city.lng);
    if (dist < minDist) {
      minDist = dist;
      nearest = city;
    }
  }

  return {
    name: nearest.name,
    state: nearest.state,
    lat: nearest.lat,
    lng: nearest.lng,
    distanceKm: Math.round(minDist),
  };
}

/**
 * Converts wind bearing in degrees to a 16-point compass string.
 */
export function degreesToCompass(degrees) {
  if (degrees === null || degrees === undefined || !Number.isFinite(degrees)) {
    return undefined;
  }
  const normalized = ((degrees % 360) + 360) % 360;
  const index = Math.round(normalized / 22.5) % 16;
  return COMPASS_DIRECTIONS[index];
}

/**
 * Converts wind speed from km/h to knots (rounded).
 */
export function kmhToKnots(kmh) {
  if (kmh === null || kmh === undefined || !Number.isFinite(kmh)) {
    return undefined;
  }
  return Math.round(kmh / 1.852);
}

/**
 * Maps a WMO weather interpretation code (0-99) and day/night flag to icon & text.
 */
export function mapWmoWeatherCode(code, isDay = true) {
  switch (code) {
    case 0:
      return isDay
        ? { icon_descriptor: 'sunny', short_text: 'Sunny' }
        : { icon_descriptor: 'clear', short_text: 'Clear' };
    case 1:
      return isDay
        ? { icon_descriptor: 'mostly_sunny', short_text: 'Mostly sunny' }
        : { icon_descriptor: 'clear', short_text: 'Mostly clear' };
    case 2:
      return { icon_descriptor: 'partly_cloudy', short_text: 'Partly cloudy' };
    case 3:
      return { icon_descriptor: 'cloudy', short_text: 'Overcast' };
    case 45:
    case 48:
      return { icon_descriptor: 'fog', short_text: 'Fog' };
    case 51:
    case 53:
    case 55:
      return { icon_descriptor: 'light_shower', short_text: 'Drizzle' };
    case 56:
    case 57:
      return { icon_descriptor: 'frost', short_text: 'Freezing drizzle' };
    case 61:
      return { icon_descriptor: 'rain', short_text: 'Light rain' };
    case 63:
      return { icon_descriptor: 'rain', short_text: 'Rain' };
    case 65:
      return { icon_descriptor: 'rain', short_text: 'Heavy rain' };
    case 66:
    case 67:
      return { icon_descriptor: 'rain', short_text: 'Freezing rain' };
    case 71:
    case 73:
    case 75:
    case 77:
      return { icon_descriptor: 'snow', short_text: 'Snow' };
    case 80:
      return { icon_descriptor: 'shower', short_text: 'Light showers' };
    case 81:
      return { icon_descriptor: 'shower', short_text: 'Showers' };
    case 82:
      return { icon_descriptor: 'shower', short_text: 'Heavy showers' };
    case 85:
    case 86:
      return { icon_descriptor: 'snow', short_text: 'Snow showers' };
    case 95:
    case 96:
    case 99:
      return { icon_descriptor: 'storm', short_text: 'Thunderstorm' };
    default:
      return { icon_descriptor: 'partly_cloudy', short_text: 'Partly cloudy' };
  }
}

/**
 * Maps UV index to the Australian ARPANSA UV category scale.
 */
export function getUVCategory(uvIndex) {
  if (uvIndex === null || uvIndex === undefined || !Number.isFinite(uvIndex)) {
    return undefined;
  }
  if (uvIndex < 3) return 'Low';
  if (uvIndex < 6) return 'Moderate';
  if (uvIndex < 8) return 'High';
  if (uvIndex < 11) return 'Very High';
  return 'Extreme';
}

/**
 * Normalizes an Open-Meteo forecast API response into the WeatherData core shape.
 */
export function normalizeOpenMeteoWeather(data) {
  const current = data?.current;
  let observations = null;

  if (current && typeof current === 'object') {
    const isDay = current.is_day === 1;
    const currentCond = mapWmoWeatherCode(current.weather_code, isDay);
    observations = {
      temp: current.temperature_2m,
      temp_feels_like: current.apparent_temperature,
      humidity: current.relative_humidity_2m,
      rain_since_9am: current.precipitation ?? 0,
      wind: {
        speed_kilometre: current.wind_speed_10m,
        speed_knot: kmhToKnots(current.wind_speed_10m),
        direction: degreesToCompass(current.wind_direction_10m),
      },
      ...(current.wind_gusts_10m != null
        ? { gust: { speed_kilometre: current.wind_gusts_10m } }
        : {}),
      weather_code: current.weather_code,
      icon_descriptor: currentCond.icon_descriptor,
      short_text: currentCond.short_text,
      is_day: isDay,
      updated_at: current.time,
      station: { name: 'Open-Meteo' },
    };
  }

  const dailyRaw = data?.daily;
  let forecast = null;

  if (dailyRaw && Array.isArray(dailyRaw.time) && dailyRaw.time.length > 0) {
    const daily = dailyRaw.time.map((date, i) => {
      const dayCond = mapWmoWeatherCode(dailyRaw.weather_code?.[i], true);
      const uvRaw = dailyRaw.uv_index_max?.[i];
      const uv =
        uvRaw !== null && uvRaw !== undefined && Number.isFinite(uvRaw)
          ? {
              max_index: Math.round(uvRaw * 10) / 10,
              category: getUVCategory(uvRaw),
            }
          : undefined;

      return {
        date,
        temp_max: dailyRaw.temperature_2m_max?.[i],
        temp_min: dailyRaw.temperature_2m_min?.[i],
        short_text: dayCond.short_text,
        icon_descriptor: dayCond.icon_descriptor,
        rain: {
          chance: dailyRaw.precipitation_probability_max?.[i],
          amount: {
            max: dailyRaw.precipitation_sum?.[i],
            units: 'mm',
          },
        },
        ...(uv ? { uv } : {}),
        astronomical: {
          sunrise_time: dailyRaw.sunrise?.[i],
          sunset_time: dailyRaw.sunset?.[i],
        },
      };
    });

    forecast = {
      today: daily[0],
      daily,
    };
  }

  return {
    observations,
    forecast,
    timezone: data?.timezone || undefined,
    source: 'open-meteo',
  };
}

/**
 * Deduplicates geocoding results with matching name, state, and ~0.02° proximity.
 */
export function deduplicateGeocodeResults(results) {
  const deduped = [];
  for (const item of results) {
    const nameLower = (item.name || '').toLowerCase();
    const stateLower = (item.state || '').toLowerCase();
    const existingIdx = deduped.findIndex(
      (other) =>
        (other.name || '').toLowerCase() === nameLower &&
        (other.state || '').toLowerCase() === stateLower &&
        Math.abs(other.lat - item.lat) <= 0.02 &&
        Math.abs(other.lng - item.lng) <= 0.02
    );

    if (existingIdx === -1) {
      deduped.push(item);
    } else if (!deduped[existingIdx].postcode && item.postcode) {
      deduped[existingIdx] = item;
    }
  }
  return deduped;
}

/**
 * Parses the theImageNames JavaScript array from BoM loop HTML.
 * Extracts image paths from patterns like: theImageNames[0] = "/radar/IDR663.T.202510290319.png";
 */
export function parseImageNames(html) {
  if (typeof html !== 'string') return [];
  const imageNames = [];
  const regex = /theImageNames\[\d+\]\s*=\s*["']([^"']+)["']/g;

  let match;
  while ((match = regex.exec(html)) !== null) {
    imageNames.push(match[1]);
  }

  return imageNames;
}

/**
 * Extracts timestamp from radar image path.
 * Example: /radar/IDR663.T.202510290319.png -> 202510290319
 */
export function extractTimestamp(path) {
  if (typeof path !== 'string') return '';
  const match = path.match(/\.T\.(\d+)\.png/);
  return match ? match[1] : '';
}

/**
 * Helper to create a JSON Response with standard security headers.
 */
function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function getFetchSignal() {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(FETCH_TIMEOUT_MS);
  }
  return undefined;
}

function isTimeoutError(error) {
  return error?.name === 'TimeoutError' || error?.name === 'AbortError';
}

function getEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  } catch {
    return null;
  }
}

async function readEdgeCache(cacheKeyUrl) {
  const cache = getEdgeCache();
  if (!cache) return null;
  try {
    const match = await cache.match(new Request(cacheKeyUrl, { method: 'GET' }));
    if (!match) return null;
    return await match.json();
  } catch {
    return null;
  }
}

function writeEdgeCache(cacheKeyUrl, data, ttlSeconds, ctx) {
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    const cacheRequest = new Request(cacheKeyUrl, { method: 'GET' });
    const cacheResponse = new Response(JSON.stringify(data), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`,
      },
    });
    const putPromise = Promise.resolve(cache.put(cacheRequest, cacheResponse)).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    }
  } catch {
    // Ignore edge cache write failures so user responses still succeed
  }
}

/**
 * Handles GET /api/radar/:productId
 */
async function handleRadarRequest(rawProductId, originUrl, corsHeaders, ctx) {
  let decodedId;
  try {
    decodedId = decodeURIComponent(rawProductId);
  } catch {
    return jsonResponse({ error: 'Invalid radar product ID' }, 400, {
      ...corsHeaders,
      'Cache-Control': 'no-store',
    });
  }

  const productId = normalizeProductId(decodedId);
  if (!productId) {
    return jsonResponse({ error: 'Invalid radar product ID' }, 400, {
      ...corsHeaders,
      'Cache-Control': 'no-store',
    });
  }

  const cacheHeaders = {
    ...corsHeaders,
    'Cache-Control': `public, max-age=${RADAR_CACHE_TTL_SEC}, s-maxage=${RADAR_CACHE_TTL_SEC}, stale-while-revalidate=60`,
  };

  // Layer 1: bounded in-memory cache
  const memHit = radarCache.get(productId);
  if (memHit) {
    return jsonResponse(memHit, 200, cacheHeaders);
  }

  // Layer 2: Cloudflare Edge Cache
  const edgeCacheKey = `${originUrl}/__cache/v1/radar/${productId}`;
  const edgeHit = await readEdgeCache(edgeCacheKey);
  if (edgeHit) {
    radarCache.set(productId, edgeHit, RADAR_CACHE_TTL_SEC * 1000);
    return jsonResponse(edgeHit, 200, cacheHeaders);
  }

  try {
    const loopUrl = `https://reg.bom.gov.au/products/${productId}.loop.shtml`;
    const response = await fetch(loopUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: getFetchSignal(),
    });

    if (!response.ok) {
      return jsonResponse(
        { error: `Failed to fetch radar data: ${response.statusText || response.status}` },
        response.status,
        { ...corsHeaders, 'Cache-Control': 'no-store' }
      );
    }

    const html = await response.text();
    const imageUrls = parseImageNames(html);

    if (imageUrls.length === 0) {
      return jsonResponse({ error: 'No radar images found' }, 404, {
        ...corsHeaders,
        'Cache-Control': 'no-store',
      });
    }

    const images = imageUrls.map((path) => ({
      url: `https://reg.bom.gov.au${path.startsWith('/') ? path : `/${path}`}`,
      timestamp: extractTimestamp(path),
    }));

    const payload = { productId, images };
    radarCache.set(productId, payload, RADAR_CACHE_TTL_SEC * 1000);
    writeEdgeCache(edgeCacheKey, payload, RADAR_CACHE_TTL_SEC, ctx);

    return jsonResponse(payload, 200, cacheHeaders);
  } catch (error) {
    if (isTimeoutError(error)) {
      return jsonResponse(
        { error: 'Radar request timed out', message: error.message },
        504,
        { ...corsHeaders, 'Cache-Control': 'no-store' }
      );
    }
    return jsonResponse(
      { error: 'Internal server error', message: error.message },
      500,
      { ...corsHeaders, 'Cache-Control': 'no-store' }
    );
  }
}

/**
 * Handles GET /api/weather?lat={lat}&lng={lng}[&name={name}&state={state}]
 */
async function handleWeatherRequest(searchParams, originUrl, corsHeaders, ctx) {
  const latParam = searchParams.get('lat');
  const lngParam = searchParams.get('lng');

  if (latParam === null || lngParam === null || latParam.trim() === '' || lngParam.trim() === '') {
    return jsonResponse(
      { error: 'Missing required parameters: lat and lng' },
      400,
      { ...corsHeaders, 'Cache-Control': 'no-store' }
    );
  }

  const latitude = Number(latParam.trim());
  const longitude = Number(lngParam.trim());

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return jsonResponse(
      { error: 'Invalid coordinates: lat and lng must be numbers' },
      400,
      { ...corsHeaders, 'Cache-Control': 'no-store' }
    );
  }

  if (!isWithinAustralia(latitude, longitude)) {
    return jsonResponse(
      { error: 'Coordinates must be within the Australian region' },
      400,
      { ...corsHeaders, 'Cache-Control': 'no-store' }
    );
  }

  const snappedLat = snapCoordinate(latitude);
  const snappedLng = snapCoordinate(longitude);
  const gridKey = `${snappedLat},${snappedLng}`;

  const customName = sanitizeText(searchParams.get('name'), 60);
  const rawCustomState = sanitizeText(searchParams.get('state'), 16);
  const customState = rawCustomState ? mapAuStateCode(rawCustomState) : '';

  const nearestCity =
    !customName || !customState ? findNearestAustralianCity(latitude, longitude) : null;
  const location = {
    name: customName || nearestCity.name,
    state: customState || nearestCity.state,
    geohash: gridKey,
    lat: latitude,
    lng: longitude,
  };

  const cacheHeaders = {
    ...corsHeaders,
    'Cache-Control': `public, max-age=300, s-maxage=${WEATHER_CACHE_TTL_SEC}, stale-while-revalidate=300`,
  };

  // Layer 1: bounded in-memory cache of grid weather core
  let weatherCore = weatherCache.get(gridKey);

  // Layer 2: Cloudflare Edge Cache of grid weather core
  const edgeCacheKey = `${originUrl}/__cache/v1/weather?lat=${snappedLat}&lng=${snappedLng}`;
  if (!weatherCore) {
    weatherCore = await readEdgeCache(edgeCacheKey);
    if (weatherCore) {
      weatherCache.set(gridKey, weatherCore, WEATHER_CACHE_TTL_SEC * 1000);
    }
  }

  if (!weatherCore) {
    try {
      const openMeteoUrl =
        `https://api.open-meteo.com/v1/forecast` +
        `?latitude=${snappedLat}&longitude=${snappedLng}` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,precipitation_sum` +
        `&timezone=auto&forecast_days=7`;

      const response = await fetch(openMeteoUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: getFetchSignal(),
      });

      if (!response.ok) {
        return jsonResponse(
          {
            error: 'Failed to fetch weather data',
            message: `Open-Meteo API error: ${response.statusText || response.status}`,
          },
          502,
          { ...corsHeaders, 'Cache-Control': 'no-store' }
        );
      }

      const rawData = await response.json();
      weatherCore = normalizeOpenMeteoWeather(rawData);

      weatherCache.set(gridKey, weatherCore, WEATHER_CACHE_TTL_SEC * 1000);
      writeEdgeCache(edgeCacheKey, weatherCore, WEATHER_CACHE_TTL_SEC, ctx);
    } catch (error) {
      if (isTimeoutError(error)) {
        return jsonResponse(
          { error: 'Weather request timed out', message: error.message },
          504,
          { ...corsHeaders, 'Cache-Control': 'no-store' }
        );
      }
      return jsonResponse(
        { error: 'Failed to fetch weather data', message: error.message },
        500,
        { ...corsHeaders, 'Cache-Control': 'no-store' }
      );
    }
  }

  return jsonResponse(
    {
      location,
      observations: weatherCore.observations,
      forecast: weatherCore.forecast,
      timezone: weatherCore.timezone,
      source: weatherCore.source,
    },
    200,
    cacheHeaders
  );
}

/**
 * Handles GET /api/location using Cloudflare's built-in request.cf IP geolocation.
 */
function handleLocationRequest(request, corsHeaders) {
  const cf = request.cf;
  const privateHeaders = {
    ...corsHeaders,
    'Cache-Control': 'private, no-store',
  };

  if (cf && cf.country === 'AU' && cf.latitude != null && cf.longitude != null) {
    const lat = Number(cf.latitude);
    const lng = Number(cf.longitude);

    if (isWithinAustralia(lat, lng)) {
      const fallbackNearest = findNearestAustralianCity(lat, lng);
      const cityName = sanitizeText(cf.city, 60) || fallbackNearest.name;
      const stateCode = mapAuStateCode(cf.regionCode || cf.region) || fallbackNearest.state;

      return jsonResponse(
        {
          inAustralia: true,
          lat,
          lng,
          name: cityName,
          state: stateCode,
          ...(cf.postalCode ? { postcode: String(cf.postalCode) } : {}),
          country: 'AU',
          ...(cf.timezone ? { timezone: String(cf.timezone) } : {}),
          source: 'ip',
        },
        200,
        privateHeaders
      );
    }
  }

  return jsonResponse(
    {
      inAustralia: false,
      country: cf?.country || null,
      source: 'ip',
    },
    200,
    privateHeaders
  );
}

/**
 * Handles GET /api/geocode?q={query}
 */
async function handleGeocodeRequest(searchParams, originUrl, corsHeaders, ctx) {
  const rawQuery = searchParams.get('q');
  if (typeof rawQuery !== 'string') {
    return jsonResponse(
      { error: 'Missing required parameter: q' },
      400,
      { ...corsHeaders, 'Cache-Control': 'no-store' }
    );
  }

  const query = rawQuery
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (query.length < 2 || query.length > 60) {
    return jsonResponse(
      { error: 'Query parameter q must be between 2 and 60 characters' },
      400,
      { ...corsHeaders, 'Cache-Control': 'no-store' }
    );
  }

  const cacheKey = query.toLowerCase();
  const isPostcodeQuery = /^\d{4}$/.test(query);
  const ttlSec = isPostcodeQuery ? 604800 : GEOCODE_CACHE_TTL_SEC;
  const cacheHeaders = {
    ...corsHeaders,
    'Cache-Control': `public, max-age=3600, s-maxage=${ttlSec}`,
  };

  // Layer 1: bounded in-memory cache
  const memHit = geocodeCache.get(cacheKey);
  if (memHit) {
    return jsonResponse(memHit, 200, cacheHeaders);
  }

  // Layer 2: Cloudflare Edge Cache
  const edgeCacheKey = `${originUrl}/__cache/v1/geocode?q=${encodeURIComponent(cacheKey)}`;
  const edgeHit = await readEdgeCache(edgeCacheKey);
  if (edgeHit) {
    geocodeCache.set(cacheKey, edgeHit, ttlSec * 1000);
    return jsonResponse(edgeHit, 200, cacheHeaders);
  }

  try {
    let mapped = [];

    if (isPostcodeQuery) {
      const postcodeUrl =
        `https://nominatim.openstreetmap.org/search` +
        `?postalcode=${encodeURIComponent(query)}&countrycodes=au&format=jsonv2&addressdetails=1&limit=5`;

      const response = await fetch(postcodeUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: getFetchSignal(),
      });

      if (!response.ok) {
        return jsonResponse(
          {
            error: 'Failed to fetch geocode results',
            message: `Postcode geocoding API error: ${response.statusText || response.status}`,
          },
          502,
          { ...corsHeaders, 'Cache-Control': 'no-store' }
        );
      }

      const data = await response.json();
      const rawResults = Array.isArray(data) ? data : [];

      mapped = rawResults
        .filter((r) => isWithinAustralia(Number(r?.lat), Number(r?.lon)))
        .map((r) => {
          const addr = r.address || {};
          const placeName =
            addr.suburb ||
            addr.town ||
            addr.city_district ||
            addr.city ||
            addr.village ||
            addr.municipality ||
            query;
          const state = mapAuStateCode(addr.state || addr['ISO3166-2-lvl4']?.replace(/^AU-/, ''));
          return {
            name: placeName,
            state,
            postcode: addr.postcode || query,
            ...(addr.city && addr.city !== placeName ? { admin2: addr.city } : {}),
            lat: Number(r.lat),
            lng: Number(r.lon),
          };
        });
    } else {
      const geocodeUrl =
        `https://geocoding-api.open-meteo.com/v1/search` +
        `?name=${encodeURIComponent(query)}&count=10&language=en&format=json&countryCode=AU`;

      const response = await fetch(geocodeUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: getFetchSignal(),
      });

      if (!response.ok) {
        return jsonResponse(
          {
            error: 'Failed to fetch geocode results',
            message: `Open-Meteo Geocoding API error: ${response.statusText || response.status}`,
          },
          502,
          { ...corsHeaders, 'Cache-Control': 'no-store' }
        );
      }

      const data = await response.json();
      const rawResults = Array.isArray(data?.results) ? data.results : [];

      mapped = rawResults
        .filter((r) => isWithinAustralia(Number(r?.latitude), Number(r?.longitude)))
        .sort((a, b) => (Number(b?.population) || 0) - (Number(a?.population) || 0))
        .map((r) => ({
          name: r.name,
          state: mapAuStateCode(r.admin1),
          ...(Array.isArray(r.postcodes) && r.postcodes[0] ? { postcode: r.postcodes[0] } : {}),
          ...(r.admin2 ? { admin2: r.admin2 } : {}),
          lat: Number(r.latitude),
          lng: Number(r.longitude),
        }));
    }

    const payload = { results: deduplicateGeocodeResults(mapped) };
    geocodeCache.set(cacheKey, payload, ttlSec * 1000);
    writeEdgeCache(edgeCacheKey, payload, ttlSec, ctx);

    return jsonResponse(payload, 200, cacheHeaders);
  } catch (error) {
    if (isTimeoutError(error)) {
      return jsonResponse(
        { error: 'Geocode request timed out', message: error.message },
        504,
        { ...corsHeaders, 'Cache-Control': 'no-store' }
      );
    }
    return jsonResponse(
      { error: 'Failed to fetch geocode results', message: error.message },
      500,
      { ...corsHeaders, 'Cache-Control': 'no-store' }
    );
  }
}

export default {
  async fetch(request, env = {}, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const corsHeaders = buildCorsHeaders(origin);

    // Enforce GET / OPTIONS only
    if (request.method !== 'GET' && request.method !== 'OPTIONS') {
      return jsonResponse(
        { error: 'Method not allowed' },
        405,
        {
          ...corsHeaders,
          Allow: 'GET, OPTIONS',
          'Cache-Control': 'no-store',
        }
      );
    }

    const isHealthRoute = url.pathname === '/health' || url.pathname === '/api/health';
    const isApiRoute = url.pathname.startsWith('/api/') && !isHealthRoute;

    // Block disallowed origins on /api/*
    if (isApiRoute && origin && !isAllowedOrigin(origin)) {
      return jsonResponse(
        { error: 'Origin not allowed' },
        403,
        {
          Vary: 'Origin',
          'Cache-Control': 'no-store',
        }
      );
    }

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...SECURITY_HEADERS,
          ...corsHeaders,
        },
      });
    }

    // Native Cloudflare Workers Rate Limiting on /api/*
    if (isApiRoute) {
      const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';

      if (env?.API_RATE_LIMITER) {
        const { success } = await env.API_RATE_LIMITER.limit({ key: `api:${clientIp}` });
        if (!success) {
          return jsonResponse(
            { error: 'Too many requests. Please slow down.' },
            429,
            {
              ...corsHeaders,
              'Retry-After': '60',
              'Cache-Control': 'no-store',
            }
          );
        }
      }

      if (url.pathname === '/api/geocode' && env?.GEOCODE_RATE_LIMITER) {
        const { success } = await env.GEOCODE_RATE_LIMITER.limit({ key: `geocode:${clientIp}` });
        if (!success) {
          return jsonResponse(
            { error: 'Too many requests. Please slow down.' },
            429,
            {
              ...corsHeaders,
              'Retry-After': '60',
              'Cache-Control': 'no-store',
            }
          );
        }
      }
    }

    // Route: GET /api/radar/:productId
    const radarMatch = url.pathname.match(/^\/api\/radar\/([^/]+)$/);
    if (radarMatch) {
      return handleRadarRequest(radarMatch[1], url.origin, corsHeaders, ctx);
    }

    // Route: GET /api/weather?lat={lat}&lng={lng}[&name={name}&state={state}]
    if (url.pathname === '/api/weather') {
      return handleWeatherRequest(url.searchParams, url.origin, corsHeaders, ctx);
    }

    // Route: GET /api/location
    if (url.pathname === '/api/location') {
      return handleLocationRequest(request, corsHeaders);
    }

    // Route: GET /api/geocode?q={query}
    if (url.pathname === '/api/geocode') {
      return handleGeocodeRequest(url.searchParams, url.origin, corsHeaders, ctx);
    }

    // Route: GET /health or GET /api/health
    if (isHealthRoute) {
      return jsonResponse(
        {
          status: 'ok',
          message: 'No-Consultant Weather API is running',
        },
        200,
        {
          ...corsHeaders,
          'Cache-Control': 'no-store',
        }
      );
    }

    // Route: GET /
    if (url.pathname === '/') {
      return jsonResponse(
        {
          message: 'No-Consultant Weather API',
          endpoints: {
            '/api/radar/:productId': 'Get radar images for a product ID (e.g., IDR663)',
            '/api/weather?lat={lat}&lng={lng}': 'Get weather data for Australian coordinates',
            '/api/location': 'Detect approximate Australian location via Cloudflare IP geolocation',
            '/api/geocode?q={query}': 'Search Australian suburbs, towns, and postcodes',
            '/health': 'Health check',
          },
        },
        200,
        corsHeaders
      );
    }

    // 404 for unknown routes
    return jsonResponse(
      { error: 'Not found' },
      404,
      {
        ...corsHeaders,
        'Cache-Control': 'no-store',
      }
    );
  },
};
