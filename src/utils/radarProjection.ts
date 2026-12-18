import { RadarMode, RadarRange } from '../types/radar';

/**
 * Projection utilities for Bureau of Meteorology (BoM) weather radar maps.
 *
 * Verified directly against BoM 512x512 radar PNGs and transparency overlays:
 * - Image dimensions are always 512x512 px.
 * - The radar site (radarLat, radarLng) is centered at pixel (256, 256).
 * - Projection is Azimuthal Equidistant with scale `256 / effectiveRangeKm` px/km:
 *   - 64 km  -> 4.0 px/km
 *   - 128 km -> 2.0 px/km
 *   - 256 km -> 1.0 px/km
 *   - 512 km -> 0.5 px/km
 *   - Doppler mode always uses the 128 km overlay scale (2.0 px/km).
 */

export const RADAR_IMAGE_SIZE_PX = 512;
export const RADAR_CENTER_PX = RADAR_IMAGE_SIZE_PX / 2;
const EARTH_RADIUS_KM = 6371;
const MIN_IN_BOUNDS_PERCENT = 2;
const MAX_IN_BOUNDS_PERCENT = 98;

const COMPASS_DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

const RANGE_TO_KM: Record<RadarRange, number> = {
  '64': 64,
  '128': 128,
  '256': 256,
  '512': 512,
};

export interface RadarPointProjection {
  xPx: number;
  yPx: number;
  xPercent: number; // 0..100
  yPercent: number; // 0..100
  distanceKm: number; // exact floating-point distance in km
  roundedDistanceKm: number;
  bearingDeg: number; // 0..360 (0 = North, 90 = East)
  compass: string; // 8-point compass ('N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW')
  isWithinBounds: boolean; // xPercent >= 2 && xPercent <= 98 && yPercent >= 2 && yPercent <= 98
  effectiveRangeKm: number;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Calculate exact great-circle distance in kilometres between two points
 * using the Haversine formula (unrounded).
 */
export function calculateExactDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);

  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * sinHalfLng * sinHalfLng;

  const clampedA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));

  return EARTH_RADIUS_KM * c;
}

/**
 * Calculate initial great-circle bearing in degrees [0, 360) from point 1 to point 2.
 * 0 = North, 90 = East, 180 = South, 270 = West.
 */
export function calculateBearingDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const dLambda = toRadians(lng2 - lng1);

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

  const rawDeg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return rawDeg === 360 || Object.is(rawDeg, -0) ? 0 : rawDeg;
}

/**
 * Convert a bearing in degrees to an 8-point compass direction.
 */
export function bearingToCompass(bearingDeg: number): string {
  const normalized = ((bearingDeg % 360) + 360) % 360;
  const index = Math.floor((normalized + 22.5) / 45) % COMPASS_DIRECTIONS.length;
  return COMPASS_DIRECTIONS[index];
}

/**
 * Project a geographic coordinate onto a BoM 512x512 Azimuthal Equidistant radar image.
 */
export function projectToRadarMap(
  pointLat: number,
  pointLng: number,
  radarLat: number,
  radarLng: number,
  range: RadarRange,
  mode: RadarMode = 'rain'
): RadarPointProjection {
  const effectiveRangeKm = mode === 'doppler' ? 128 : RANGE_TO_KM[range];
  const distanceKm = calculateExactDistanceKm(radarLat, radarLng, pointLat, pointLng);
  const bearingDeg = calculateBearingDeg(radarLat, radarLng, pointLat, pointLng);
  const compass = bearingToCompass(bearingDeg);

  const pxPerKm = RADAR_CENTER_PX / effectiveRangeKm;
  const radiusPx = distanceKm * pxPerKm;
  const bearingRad = toRadians(bearingDeg);

  const xPx = RADAR_CENTER_PX + radiusPx * Math.sin(bearingRad);
  const yPx = RADAR_CENTER_PX - radiusPx * Math.cos(bearingRad);

  const xPercent = (xPx / RADAR_IMAGE_SIZE_PX) * 100;
  const yPercent = (yPx / RADAR_IMAGE_SIZE_PX) * 100;

  const isWithinBounds =
    xPercent >= MIN_IN_BOUNDS_PERCENT &&
    xPercent <= MAX_IN_BOUNDS_PERCENT &&
    yPercent >= MIN_IN_BOUNDS_PERCENT &&
    yPercent <= MAX_IN_BOUNDS_PERCENT;

  return {
    xPx,
    yPx,
    xPercent,
    yPercent,
    distanceKm,
    roundedDistanceKm: Math.round(distanceKm),
    bearingDeg,
    compass,
    isWithinBounds,
    effectiveRangeKm,
  };
}
