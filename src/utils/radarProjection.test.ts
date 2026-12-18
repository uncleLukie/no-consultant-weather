import { describe, it, expect } from 'vitest';
import {
  calculateExactDistanceKm,
  calculateBearingDeg,
  bearingToCompass,
  projectToRadarMap,
  RADAR_CENTER_PX,
} from './radarProjection';

// Real Australian coordinates verified against BoM 512x512 radar PNGs
const MT_STAPYLTON = { lat: -27.7183, lng: 153.2403 };
const BRISBANE_CBD = { lat: -27.4698, lng: 153.0251 };
const IPSWICH = { lat: -27.6144, lng: 152.7608 };
const SYDNEY_CBD = { lat: -33.8688, lng: 151.2093 };

describe('radarProjection', () => {
  describe('calculateExactDistanceKm', () => {
    it('returns 0 for identical coordinates', () => {
      expect(
        calculateExactDistanceKm(
          MT_STAPYLTON.lat,
          MT_STAPYLTON.lng,
          MT_STAPYLTON.lat,
          MT_STAPYLTON.lng
        )
      ).toBe(0);
    });

    it('calculates unrounded floating-point distance between Mt Stapylton and Brisbane CBD', () => {
      const km = calculateExactDistanceKm(
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        BRISBANE_CBD.lat,
        BRISBANE_CBD.lng
      );
      expect(km).toBeGreaterThan(34.5);
      expect(km).toBeLessThan(35.2);
      expect(Number.isInteger(km)).toBe(false);
    });

    it('is symmetric regardless of point order', () => {
      const ab = calculateExactDistanceKm(
        BRISBANE_CBD.lat,
        BRISBANE_CBD.lng,
        SYDNEY_CBD.lat,
        SYDNEY_CBD.lng
      );
      const ba = calculateExactDistanceKm(
        SYDNEY_CBD.lat,
        SYDNEY_CBD.lng,
        BRISBANE_CBD.lat,
        BRISBANE_CBD.lng
      );
      expect(ab).toBeCloseTo(ba, 10);
      expect(ab).toBeGreaterThan(730);
      expect(ab).toBeLessThan(736);
    });
  });

  describe('calculateBearingDeg', () => {
    it('returns 0 for identical coordinates', () => {
      expect(calculateBearingDeg(-27.7, 153.2, -27.7, 153.2)).toBe(0);
    });

    it('returns accurate cardinal bearings', () => {
      // Due North
      expect(calculateBearingDeg(-27.7, 153.2, -27.2, 153.2)).toBeCloseTo(0, 5);
      // Due South
      expect(calculateBearingDeg(-27.7, 153.2, -28.2, 153.2)).toBeCloseTo(180, 5);
      // Due East (near equator, exact 90)
      expect(calculateBearingDeg(0, 150, 0, 151)).toBeCloseTo(90, 5);
      // Due West (near equator, exact 270)
      expect(calculateBearingDeg(0, 150, 0, 149)).toBeCloseTo(270, 5);
    });

    it('returns NW bearing from Mt Stapylton to Brisbane CBD', () => {
      const bearing = calculateBearingDeg(
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        BRISBANE_CBD.lat,
        BRISBANE_CBD.lng
      );
      expect(bearing).toBeGreaterThan(315);
      expect(bearing).toBeLessThan(330);
    });

    it('always stays in [0, 360)', () => {
      const samples: Array<[number, number, number, number]> = [
        [-27.7, 153.2, -27.5, 153.0],
        [-27.7, 153.2, -27.9, 153.4],
        [-33.8, 151.2, -33.8, 151.0],
        [-33.8, 151.2, -33.7, 151.2],
      ];
      for (const [lat1, lng1, lat2, lng2] of samples) {
        const b = calculateBearingDeg(lat1, lng1, lat2, lng2);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThan(360);
      }
    });
  });

  describe('bearingToCompass', () => {
    it('maps all 8 primary directions correctly', () => {
      expect(bearingToCompass(0)).toBe('N');
      expect(bearingToCompass(45)).toBe('NE');
      expect(bearingToCompass(90)).toBe('E');
      expect(bearingToCompass(135)).toBe('SE');
      expect(bearingToCompass(180)).toBe('S');
      expect(bearingToCompass(225)).toBe('SW');
      expect(bearingToCompass(270)).toBe('W');
      expect(bearingToCompass(315)).toBe('NW');
    });

    it('handles sector boundaries accurately', () => {
      expect(bearingToCompass(22.4)).toBe('N');
      expect(bearingToCompass(22.5)).toBe('NE');
      expect(bearingToCompass(67.4)).toBe('NE');
      expect(bearingToCompass(67.5)).toBe('E');
      expect(bearingToCompass(337.4)).toBe('NW');
      expect(bearingToCompass(337.5)).toBe('N');
    });

    it('normalizes negative and >= 360 degree values', () => {
      expect(bearingToCompass(360)).toBe('N');
      expect(bearingToCompass(450)).toBe('E');
      expect(bearingToCompass(-90)).toBe('W');
      expect(bearingToCompass(-45)).toBe('NW');
    });
  });

  describe('projectToRadarMap', () => {
    it('projects the radar site itself to exact center (256px, 50%)', () => {
      for (const range of ['64', '128', '256', '512'] as const) {
        const result = projectToRadarMap(
          MT_STAPYLTON.lat,
          MT_STAPYLTON.lng,
          MT_STAPYLTON.lat,
          MT_STAPYLTON.lng,
          range
        );
        expect(result.xPx).toBe(RADAR_CENTER_PX);
        expect(result.yPx).toBe(RADAR_CENTER_PX);
        expect(result.xPercent).toBe(50);
        expect(result.yPercent).toBe(50);
        expect(result.distanceKm).toBe(0);
        expect(result.roundedDistanceKm).toBe(0);
        expect(result.isWithinBounds).toBe(true);
        expect(result.effectiveRangeKm).toBe(Number(range));
      }
    });

    it('projects Brisbane CBD on Mt Stapylton across 64/128/256/512km with exact scale ratios', () => {
      const p64 = projectToRadarMap(
        BRISBANE_CBD.lat,
        BRISBANE_CBD.lng,
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        '64'
      );
      const p128 = projectToRadarMap(
        BRISBANE_CBD.lat,
        BRISBANE_CBD.lng,
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        '128'
      );
      const p256 = projectToRadarMap(
        BRISBANE_CBD.lat,
        BRISBANE_CBD.lng,
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        '256'
      );
      const p512 = projectToRadarMap(
        BRISBANE_CBD.lat,
        BRISBANE_CBD.lng,
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        '512'
      );

      // Brisbane CBD is NW of Mt Stapylton (~34.8 km)
      expect(p128.compass).toBe('NW');
      expect(p128.roundedDistanceKm).toBe(35);
      expect(p64.xPx).toBeLessThan(RADAR_CENTER_PX);
      expect(p64.yPx).toBeLessThan(RADAR_CENTER_PX);

      // Verify exact 128km pixel coordinates (~213.6, ~200.7)
      expect(p128.xPx).toBeCloseTo(213.6, 0);
      expect(p128.yPx).toBeCloseTo(200.7, 0);

      // Offsets from center halve each time the range doubles
      const dx64 = p64.xPx - RADAR_CENTER_PX;
      const dy64 = p64.yPx - RADAR_CENTER_PX;
      expect(p128.xPx - RADAR_CENTER_PX).toBeCloseTo(dx64 / 2, 8);
      expect(p128.yPx - RADAR_CENTER_PX).toBeCloseTo(dy64 / 2, 8);
      expect(p256.xPx - RADAR_CENTER_PX).toBeCloseTo(dx64 / 4, 8);
      expect(p256.yPx - RADAR_CENTER_PX).toBeCloseTo(dy64 / 4, 8);
      expect(p512.xPx - RADAR_CENTER_PX).toBeCloseTo(dx64 / 8, 8);
      expect(p512.yPx - RADAR_CENTER_PX).toBeCloseTo(dy64 / 8, 8);

      // All within bounds
      expect(p64.isWithinBounds).toBe(true);
      expect(p128.isWithinBounds).toBe(true);
      expect(p256.isWithinBounds).toBe(true);
      expect(p512.isWithinBounds).toBe(true);
    });

    it('projects Ipswich on Mt Stapylton accurately in WNW quadrant', () => {
      const p128 = projectToRadarMap(
        IPSWICH.lat,
        IPSWICH.lng,
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        '128'
      );
      expect(p128.roundedDistanceKm).toBe(49);
      expect(p128.compass).toBe('W');
      expect(p128.xPx).toBeLessThan(RADAR_CENTER_PX);
      expect(p128.yPx).toBeLessThan(RADAR_CENTER_PX);
      expect(p128.isWithinBounds).toBe(true);
    });

    it('uses 128km effective range in doppler mode regardless of selectedRange', () => {
      const rain128 = projectToRadarMap(
        BRISBANE_CBD.lat,
        BRISBANE_CBD.lng,
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        '128',
        'rain'
      );
      for (const range of ['64', '128', '256', '512'] as const) {
        const doppler = projectToRadarMap(
          BRISBANE_CBD.lat,
          BRISBANE_CBD.lng,
          MT_STAPYLTON.lat,
          MT_STAPYLTON.lng,
          range,
          'doppler'
        );
        expect(doppler.effectiveRangeKm).toBe(128);
        expect(doppler.xPx).toBeCloseTo(rain128.xPx, 10);
        expect(doppler.yPx).toBeCloseTo(rain128.yPx, 10);
        expect(doppler.xPercent).toBeCloseTo(rain128.xPercent, 10);
        expect(doppler.yPercent).toBeCloseTo(rain128.yPercent, 10);
      }
    });

    it('projects points in all four cardinal directions into the correct map positions', () => {
      const centerLat = -27.7183;
      const centerLng = 153.2403;

      // North -> same x (50%), y < 50%
      const north = projectToRadarMap(centerLat + 0.5, centerLng, centerLat, centerLng, '128');
      expect(north.xPercent).toBeCloseTo(50, 5);
      expect(north.yPercent).toBeLessThan(30);
      expect(north.compass).toBe('N');

      // South -> same x (50%), y > 50%
      const south = projectToRadarMap(centerLat - 0.5, centerLng, centerLat, centerLng, '128');
      expect(south.xPercent).toBeCloseTo(50, 5);
      expect(south.yPercent).toBeGreaterThan(70);
      expect(south.compass).toBe('S');

      // East -> x > 50%, y ≈ 50%
      const east = projectToRadarMap(centerLat, centerLng + 0.5, centerLat, centerLng, '128');
      expect(east.xPercent).toBeGreaterThan(65);
      expect(east.yPercent).toBeCloseTo(50, 0);
      expect(east.compass).toBe('E');

      // West -> x < 50%, y ≈ 50%
      const west = projectToRadarMap(centerLat, centerLng - 0.5, centerLat, centerLng, '128');
      expect(west.xPercent).toBeLessThan(35);
      expect(west.yPercent).toBeCloseTo(50, 0);
      expect(west.compass).toBe('W');
    });

    it('detects out-of-bounds locations accurately', () => {
      // Sydney is ~712 km SSW of Mt Stapylton -> out of bounds even on 512km
      const sydneyOnBrisbane = projectToRadarMap(
        SYDNEY_CBD.lat,
        SYDNEY_CBD.lng,
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        '128'
      );
      expect(sydneyOnBrisbane.isWithinBounds).toBe(false);
      expect(sydneyOnBrisbane.roundedDistanceKm).toBeGreaterThan(700);
      expect(sydneyOnBrisbane.compass).toBe('S');

      // Test exact 2%..98% margin boundary (64km range => 48% of 64km = 61.44km)
      // At 128km range, 98% corresponds to 0.96 * 128 = 122.88km from center.
      // 120 km north (~1.079 deg) should be within bounds (~3.1% from top)
      const insideEdge = projectToRadarMap(
        MT_STAPYLTON.lat + 1.079,
        MT_STAPYLTON.lng,
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        '128'
      );
      expect(insideEdge.yPercent).toBeGreaterThanOrEqual(2);
      expect(insideEdge.isWithinBounds).toBe(true);

      // 126 km north (~1.133 deg) should be outside the 2% safety margin (~0.8% from top)
      const outsideEdge = projectToRadarMap(
        MT_STAPYLTON.lat + 1.133,
        MT_STAPYLTON.lng,
        MT_STAPYLTON.lat,
        MT_STAPYLTON.lng,
        '128'
      );
      expect(outsideEdge.yPercent).toBeLessThan(2);
      expect(outsideEdge.isWithinBounds).toBe(false);
    });
  });
});
