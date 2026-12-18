import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  fetchWeatherData,
  formatTemperature,
  formatTime,
  formatDayName,
  formatRainAmount,
  getWeatherIcon,
  getUVCategoryColor,
  getFireDangerColor,
} from './weatherApi';

describe('weatherApi', () => {
  describe('fetchWeatherData', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should fetch weather data with lat and lng query params', async () => {
      const mockPayload = {
        location: {
          name: 'Brisbane',
          state: 'QLD',
          geohash: 'r7hgdp',
          lat: -27.4698,
          lng: 153.0251,
        },
        observations: {
          temp: 28,
          humidity: 60,
        },
        forecast: {
          today: {
            date: '2026-12-18',
            temp_max: 31,
            temp_min: 21,
            short_text: 'Partly cloudy',
          },
          daily: [],
        },
      };

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(
          new Response(JSON.stringify(mockPayload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );

      const data = await fetchWeatherData(-27.4698, 153.0251);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [requestedUrl, init] = fetchSpy.mock.calls[0];
      const parsedUrl = new URL(String(requestedUrl));

      expect(parsedUrl.origin).toBe('http://localhost:3001');
      expect(parsedUrl.pathname).toBe('/api/weather');
      expect(parsedUrl.searchParams.get('lat')).toBe('-27.4698');
      expect(parsedUrl.searchParams.get('lng')).toBe('153.0251');
      expect(parsedUrl.searchParams.has('name')).toBe(false);
      expect(parsedUrl.searchParams.has('state')).toBe(false);
      expect(init).toBeUndefined();
      expect(data.location.name).toBe('Brisbane');
      expect(data.observations?.temp).toBe(28);
    });

    it('should include name and state query params when provided', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            location: {
              name: 'Surry Hills',
              state: 'NSW',
              geohash: 'r3gx2f',
              lat: -33.8886,
              lng: 151.2094,
            },
            observations: null,
            forecast: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const data = await fetchWeatherData(-33.8886, 151.2094, {
        name: 'Surry Hills',
        state: 'NSW',
      });

      const [requestedUrl] = fetchSpy.mock.calls[0];
      const parsedUrl = new URL(String(requestedUrl));

      expect(parsedUrl.searchParams.get('lat')).toBe('-33.8886');
      expect(parsedUrl.searchParams.get('lng')).toBe('151.2094');
      expect(parsedUrl.searchParams.get('name')).toBe('Surry Hills');
      expect(parsedUrl.searchParams.get('state')).toBe('NSW');
      expect(data.location.name).toBe('Surry Hills');
    });

    it('should throw server error message on non-OK JSON response', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({ error: 'Upstream weather service unavailable' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        )
      );

      await expect(fetchWeatherData(-27.47, 153.02)).rejects.toThrow(
        'Upstream weather service unavailable'
      );
    });

    it('should throw HTTP status error on non-OK non-JSON response', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('Gateway Timeout', {
          status: 504,
          statusText: 'Gateway Timeout',
        })
      );

      await expect(fetchWeatherData(-27.47, 153.02)).rejects.toThrow(/HTTP 504/);
    });

    it('should throw error when payload is missing location', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ observations: null, forecast: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      await expect(fetchWeatherData(-27.47, 153.02)).rejects.toThrow(
        'Invalid weather data: missing location'
      );
    });

    it('should pass AbortSignal to fetch and abort cleanly without logging error', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const abortError = new DOMException('The operation was aborted.', 'AbortError');
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(abortError);

      const controller = new AbortController();
      controller.abort();

      await expect(
        fetchWeatherData(-27.47, 153.02, { signal: controller.signal })
      ).rejects.toThrow(/aborted/i);

      expect(fetchSpy).toHaveBeenCalledWith(expect.any(String), {
        signal: controller.signal,
      });
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  describe('formatTemperature', () => {
    it('should format positive temperature with degree symbol', () => {
      expect(formatTemperature(25)).toBe('25°');
      expect(formatTemperature(30.5)).toBe('31°');
    });

    it('should format negative temperature', () => {
      expect(formatTemperature(-5)).toBe('-5°');
      expect(formatTemperature(-10.7)).toBe('-11°');
    });

    it('should format zero temperature', () => {
      expect(formatTemperature(0)).toBe('0°');
      expect(formatTemperature(-0.2)).toBe('0°');
    });

    it('should round decimal temperatures', () => {
      expect(formatTemperature(25.4)).toBe('25°');
      expect(formatTemperature(25.6)).toBe('26°');
    });

    it('should return -- for undefined temperature', () => {
      expect(formatTemperature(undefined)).toBe('--');
    });

    it('should return -- for null temperature', () => {
      expect(formatTemperature(null as unknown as undefined)).toBe('--');
    });

    it('should handle large numbers', () => {
      expect(formatTemperature(100)).toBe('100°');
      expect(formatTemperature(-50)).toBe('-50°');
    });
  });

  describe('formatTime', () => {
    it('should format valid ISO string to 12-hour time', () => {
      const result = formatTime('2025-12-04T14:30:00Z');
      expect(result).toMatch(/^\d{1,2}:\d{2}\s(am|pm)$/);
    });

    it('should return -- for undefined', () => {
      expect(formatTime(undefined)).toBe('--');
    });

    it('should return -- for empty string', () => {
      expect(formatTime('')).toBe('--');
    });

    it('should return -- for invalid ISO string', () => {
      expect(formatTime('invalid date')).toBe('--');
      expect(formatTime('not a date')).toBe('--');
    });

    it('should handle midnight', () => {
      const result = formatTime('2025-12-04T00:00:00Z');
      expect(result).toMatch(/^\d{1,2}:\d{2}\s(am|pm)$/);
    });

    it('should handle noon', () => {
      const result = formatTime('2025-12-04T12:00:00Z');
      expect(result).toMatch(/^\d{1,2}:\d{2}\s(am|pm)$/);
    });

    it('should use 12-hour format', () => {
      const afternoon = formatTime('2025-12-04T15:30:00Z');
      expect(afternoon).toMatch(/^\d{1,2}:\d{2}\s(am|pm)$/);
    });

    it('should format with 2-digit minutes', () => {
      const result = formatTime('2025-12-04T14:05:00Z');
      expect(result).toMatch(/:\d{2}\s(am|pm)$/);
    });
  });

  describe('formatDayName', () => {
    it('should return Today for index 0 and Tomorrow for index 1', () => {
      expect(formatDayName('2026-12-18', 0)).toBe('Today');
      expect(formatDayName(undefined, 0)).toBe('Today');
      expect(formatDayName('2026-12-19', 1)).toBe('Tomorrow');
      expect(formatDayName(undefined, 1)).toBe('Tomorrow');
    });

    it('should return accurate short weekdays for YYYY-MM-DD without UTC shift', () => {
      // 2026-12-20 is Sunday, 2026-12-21 is Monday, ..., 2026-12-26 is Saturday
      expect(formatDayName('2026-12-20', 2)).toBe('Sun');
      expect(formatDayName('2026-12-21', 3)).toBe('Mon');
      expect(formatDayName('2026-12-22', 4)).toBe('Tue');
      expect(formatDayName('2026-12-23', 5)).toBe('Wed');
      expect(formatDayName('2026-12-24', 6)).toBe('Thu');
      expect(formatDayName('2026-12-25', 2)).toBe('Fri');
      expect(formatDayName('2026-12-26', 2)).toBe('Sat');
    });

    it('should fallback cleanly for missing or invalid dates', () => {
      expect(formatDayName(undefined, 2)).toBe('Day 3');
      expect(formatDayName('not-a-date', 4)).toBe('Day 5');
      expect(formatDayName('2026-02-31', 3)).toBe('Day 4');
    });
  });

  describe('formatRainAmount', () => {
    it('should return null when undefined, empty, or zero', () => {
      expect(formatRainAmount(undefined)).toBeNull();
      expect(formatRainAmount({})).toBeNull();
      expect(formatRainAmount({ min: 0, max: 0, units: 'mm' })).toBeNull();
      expect(formatRainAmount({ max: 0, units: 'mm' })).toBeNull();
      expect(formatRainAmount({ min: 0, max: 0.04, units: 'mm' })).toBeNull();
    });

    it('should format single positive amounts cleanly', () => {
      expect(formatRainAmount({ max: 0.5, units: 'mm' })).toBe('0.5 mm');
      expect(formatRainAmount({ min: 0, max: 1.3, units: 'mm' })).toBe('1.3 mm');
      expect(formatRainAmount({ min: 12, max: 12, units: 'mm' })).toBe('12 mm');
      expect(formatRainAmount({ max: 12.4 })).toBe('12 mm');
      expect(formatRainAmount({ min: 3 })).toBe('3 mm');
    });

    it('should format min-max range when both are positive and distinct', () => {
      expect(formatRainAmount({ min: 2, max: 8, units: 'mm' })).toBe('2-8 mm');
      expect(formatRainAmount({ min: 0.5, max: 2.5, units: 'mm' })).toBe('0.5-2.5 mm');
    });
  });

  describe('getWeatherIcon', () => {
    it('should map standard weather descriptors to appropriate icons', () => {
      expect(getWeatherIcon('sunny')).toBe('☀️');
      expect(getWeatherIcon('mostly_sunny')).toBe('🌤️');
      expect(getWeatherIcon('clear')).toBe('🌙');
      expect(getWeatherIcon('partly_cloudy')).toBe('⛅');
      expect(getWeatherIcon('cloudy')).toBe('☁️');
      expect(getWeatherIcon('fog')).toBe('🌫️');
      expect(getWeatherIcon('light_shower')).toBe('🌦️');
      expect(getWeatherIcon('shower')).toBe('🌧️');
      expect(getWeatherIcon('rain')).toBe('🌧️');
      expect(getWeatherIcon('storm')).toBe('⛈️');
      expect(getWeatherIcon('thunderstorm')).toBe('⛈️');
      expect(getWeatherIcon('snow')).toBe('🌨️');
      expect(getWeatherIcon('frost')).toBe('❄️');
      expect(getWeatherIcon('wind')).toBe('💨');
    });

    it('should handle uppercase, whitespace, and undefined gracefully', () => {
      expect(getWeatherIcon('PARTLY_CLOUDY')).toBe('⛅');
      expect(getWeatherIcon('  Sunny  ')).toBe('☀️');
      expect(getWeatherIcon(undefined)).toBe('🌤️');
      expect(getWeatherIcon('unknown_code')).toBe('🌤️');
    });
  });

  describe('getUVCategoryColor', () => {
    it('should return green for low UV', () => {
      expect(getUVCategoryColor('low')).toBe('text-green-600');
    });

    it('should return yellow for moderate UV', () => {
      expect(getUVCategoryColor('moderate')).toBe('text-yellow-600');
    });

    it('should return orange for high UV', () => {
      expect(getUVCategoryColor('high')).toBe('text-orange-600');
    });

    it('should return red for very high UV', () => {
      expect(getUVCategoryColor('very high')).toBe('text-red-600');
    });

    it('should return purple for extreme UV', () => {
      expect(getUVCategoryColor('extreme')).toBe('text-purple-600');
    });

    it('should return gray for undefined', () => {
      expect(getUVCategoryColor(undefined)).toBe('text-gray-500');
    });

    it('should return gray for unknown category', () => {
      expect(getUVCategoryColor('unknown')).toBe('text-gray-500');
    });

    it('should be case-insensitive', () => {
      expect(getUVCategoryColor('LOW')).toBe('text-green-600');
      expect(getUVCategoryColor('Moderate')).toBe('text-yellow-600');
      expect(getUVCategoryColor('HIGH')).toBe('text-orange-600');
    });
  });

  describe('getFireDangerColor', () => {
    it('should return green for none', () => {
      expect(getFireDangerColor('none')).toBe('text-green-600');
    });

    it('should return green for low-moderate', () => {
      expect(getFireDangerColor('low-moderate')).toBe('text-green-600');
    });

    it('should return orange for high', () => {
      expect(getFireDangerColor('high')).toBe('text-orange-600');
    });

    it('should return red for very high', () => {
      expect(getFireDangerColor('very high')).toBe('text-red-600');
    });

    it('should return purple for severe', () => {
      expect(getFireDangerColor('severe')).toBe('text-purple-600');
    });

    it('should return purple for extreme', () => {
      expect(getFireDangerColor('extreme')).toBe('text-purple-600');
    });

    it('should return purple for catastrophic', () => {
      expect(getFireDangerColor('catastrophic')).toBe('text-purple-600');
    });

    it('should return gray for undefined', () => {
      expect(getFireDangerColor(undefined)).toBe('text-gray-500');
    });

    it('should return gray for unknown danger level', () => {
      expect(getFireDangerColor('unknown')).toBe('text-gray-500');
    });

    it('should be case-insensitive', () => {
      expect(getFireDangerColor('SEVERE')).toBe('text-purple-600');
      expect(getFireDangerColor('High')).toBe('text-orange-600');
    });
  });
});
