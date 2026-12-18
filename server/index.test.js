import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import {
  createApp,
  USER_AGENT,
  createBoundedCache,
  isAllowedOrigin,
  normalizeProductId,
  isWithinAustralia,
  snapCoordinate,
  sanitizeText,
  mapAuStateCode,
  haversineKm,
  findNearestAustralianCity,
  degreesToCompass,
  kmhToKnots,
  mapWmoWeatherCode,
  getUVCategory,
  normalizeOpenMeteoWeather,
  deduplicateGeocodeResults,
  parseImageNames,
  extractTimestamp,
} from './index.js';

function createMockOpenMeteoResponse(overrides = {}) {
  return {
    timezone: 'Australia/Brisbane',
    current: {
      time: '2026-12-18T14:00',
      temperature_2m: 28.4,
      relative_humidity_2m: 62,
      apparent_temperature: 30.1,
      is_day: 1,
      precipitation: 0.4,
      weather_code: 2,
      wind_speed_10m: 18.5,
      wind_direction_10m: 45,
      wind_gusts_10m: 29.0,
    },
    daily: {
      time: [
        '2026-12-18',
        '2026-12-19',
        '2026-12-20',
        '2026-12-21',
        '2026-12-22',
        '2026-12-23',
        '2026-12-24',
      ],
      weather_code: [2, 0, 61, 80, 95, 3, 1],
      temperature_2m_max: [30, 31, 27, 26, 29, 28, 32],
      temperature_2m_min: [21, 22, 19, 18, 20, 19, 22],
      sunrise: [
        '2026-12-18T04:48',
        '2026-12-19T04:49',
        '2026-12-20T04:49',
        '2026-12-21T04:50',
        '2026-12-22T04:50',
        '2026-12-23T04:51',
        '2026-12-24T04:51',
      ],
      sunset: [
        '2026-12-18T18:42',
        '2026-12-19T18:43',
        '2026-12-20T18:43',
        '2026-12-21T18:44',
        '2026-12-22T18:44',
        '2026-12-23T18:45',
        '2026-12-24T18:45',
      ],
      uv_index_max: [11.4, 9.2, 6.5, 4.1, 2.3, 7.8, 12.0],
      precipitation_probability_max: [20, 10, 80, 60, 90, 30, 5],
      precipitation_sum: [0.5, 0, 12.4, 4.2, 25.0, 1.1, 0],
    },
    ...overrides,
  };
}

describe('Express Backend API (Real createApp)', () => {
  let app;
  let mockFetch;

  beforeEach(() => {
    app = createApp();
    mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('Security, CORS & HTTP Methods', () => {
    it('sets security headers and omits wildcard ACAO when Origin is absent', async () => {
      const response = await request(app).get('/health');
      expect(response.status).toBe(200);
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(response.headers.vary).toBe('Origin');
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
      expect(response.headers['x-powered-by']).toBeUndefined();
    });

    it('echoes exact allowed Origin and handles OPTIONS preflight', async () => {
      const origin = 'https://ncw.unclelukie.com';
      const response = await request(app)
        .options('/api/weather')
        .set('Origin', origin);

      expect(response.status).toBe(204);
      expect(response.headers['access-control-allow-origin']).toBe(origin);
      expect(response.headers['access-control-allow-methods']).toBe('GET, OPTIONS');
      expect(response.headers.vary).toBe('Origin');
    });

    it('blocks disallowed Origin on /api/* with 403', async () => {
      const response = await request(app)
        .get('/api/location')
        .set('Origin', 'https://evil.example.com');

      expect(response.status).toBe(403);
      expect(response.body).toEqual({ error: 'Origin not allowed' });
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('rejects non-GET/OPTIONS methods with 405', async () => {
      const postRes = await request(app).post('/api/weather');
      expect(postRes.status).toBe(405);
      expect(postRes.headers.allow).toBe('GET, OPTIONS');
      expect(postRes.body).toEqual({ error: 'Method not allowed' });

      const delRes = await request(app).delete('/api/radar/IDR663');
      expect(delRes.status).toBe(405);
    });
  });

  describe('GET /health, GET /, and 404', () => {
    it('returns health status on /health', async () => {
      const response = await request(app).get('/health');
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toEqual({
        status: 'ok',
        message: 'No-Consultant Weather API is running',
      });
    });

    it('returns API endpoint directory on /', async () => {
      const response = await request(app).get('/');
      expect(response.status).toBe(200);
      expect(response.body.message).toBe('No-Consultant Weather API');
      expect(response.body.endpoints).toHaveProperty('/api/radar/:productId');
      expect(response.body.endpoints).toHaveProperty('/api/weather?lat={lat}&lng={lng}');
      expect(response.body.endpoints).toHaveProperty('/api/location');
      expect(response.body.endpoints).toHaveProperty('/api/geocode?q={query}');
      expect(response.body.endpoints).toHaveProperty('/health');
    });

    it('returns 404 JSON for unknown routes', async () => {
      const response = await request(app).get('/not-a-route');
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'Not found' });
    });
  });

  describe('GET /api/radar/:productId', () => {
    it('returns 400 for invalid product IDs without calling fetch', async () => {
      const r1 = await request(app).get('/api/radar/INVALID');
      expect(r1.status).toBe(400);
      expect(r1.body).toEqual({ error: 'Invalid radar product ID' });

      const r2 = await request(app).get('/api/radar/IDR665');
      expect(r2.status).toBe(400);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('normalizes lowercase productId, fetches BoM loop, and caches for 120s', async () => {
      const mockHtml = `
        <script>
          theImageNames[0] = "/radar/IDR663.T.202512040100.png";
          theImageNames[1] = "/radar/IDR663.T.202512040106.png";
          theImageNames[2] = "/radar/IDR663.T.202512040112.png";
        </script>
      `;

      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => mockHtml,
        status: 200,
        statusText: 'OK',
      });

      const response1 = await request(app).get('/api/radar/idr663');
      expect(response1.status).toBe(200);
      expect(response1.headers['cache-control']).toBe(
        'public, max-age=120, s-maxage=120, stale-while-revalidate=60'
      );
      expect(response1.body).toEqual({
        productId: 'IDR663',
        images: [
          {
            url: 'https://reg.bom.gov.au/radar/IDR663.T.202512040100.png',
            timestamp: '202512040100',
          },
          {
            url: 'https://reg.bom.gov.au/radar/IDR663.T.202512040106.png',
            timestamp: '202512040106',
          },
          {
            url: 'https://reg.bom.gov.au/radar/IDR663.T.202512040112.png',
            timestamp: '202512040112',
          },
        ],
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][1].headers['User-Agent']).toBe(USER_AGENT);

      // Cached hit on second call
      const response2 = await request(app).get('/api/radar/IDR663');
      expect(response2.status).toBe(200);
      expect(response2.body).toEqual(response1.body);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Clear caches helper works
      app.clearCaches();
      expect(app.locals.caches.radarCache.size).toBe(0);
    });

    it('returns 404 when no radar images found in BoM HTML', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => '<html><body>No radar images</body></html>',
        status: 200,
        statusText: 'OK',
      });

      const response = await request(app).get('/api/radar/IDR713');
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'No radar images found' });
    });

    it('handles BoM upstream error, network error, and timeout', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
      });
      const r1 = await request(app).get('/api/radar/IDR663');
      expect(r1.status).toBe(503);

      mockFetch.mockRejectedValueOnce(new Error('Network error'));
      const r2 = await request(app).get('/api/radar/IDR663');
      expect(r2.status).toBe(500);
      expect(r2.body).toEqual({ error: 'Internal server error', message: 'Network error' });

      const timeoutErr = new Error('Timed out');
      timeoutErr.name = 'TimeoutError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      const r3 = await request(app).get('/api/radar/IDR663');
      expect(r3.status).toBe(504);
    });
  });

  describe('GET /api/weather', () => {
    it('validates missing, invalid, and out-of-bounds coordinates', async () => {
      const r1 = await request(app).get('/api/weather');
      expect(r1.status).toBe(400);
      expect(r1.body.error).toBe('Missing required parameters: lat and lng');

      const r2 = await request(app).get('/api/weather?lat=invalid&lng=123');
      expect(r2.status).toBe(400);
      expect(r2.body.error).toBe('Invalid coordinates: lat and lng must be numbers');

      const r3 = await request(app).get('/api/weather?lat=0&lng=0');
      expect(r3.status).toBe(400);
      expect(r3.body.error).toBe('Coordinates must be within the Australian region');
    });

    it('fetches Open-Meteo once per snapped 0.05° grid cell and overlays custom location', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => createMockOpenMeteoResponse(),
      });

      const res1 = await request(app).get('/api/weather?lat=-27.4698&lng=153.0251');
      expect(res1.status).toBe(200);
      expect(res1.headers['cache-control']).toBe(
        'public, max-age=300, s-maxage=600, stale-while-revalidate=300'
      );
      expect(res1.body.location).toEqual({
        name: 'Brisbane',
        state: 'QLD',
        geohash: '-27.45,153.05',
        lat: -27.4698,
        lng: 153.0251,
      });
      expect(res1.body.observations.temp).toBe(28.4);
      expect(res1.body.observations.wind).toEqual({
        speed_kilometre: 18.5,
        speed_knot: 10,
        direction: 'NE',
      });
      expect(res1.body.forecast.daily).toHaveLength(7);
      expect(res1.body.forecast.today.uv).toEqual({ max_index: 11.4, category: 'Extreme' });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toContain('latitude=-27.45&longitude=153.05');

      // Second request in same snapped cell with custom name & state hits cache
      const res2 = await request(app).get(
        '/api/weather?lat=-27.4510&lng=153.0490&name=Paddington&state=Queensland'
      );
      expect(res2.status).toBe(200);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(res2.body.location).toEqual({
        name: 'Paddington',
        state: 'QLD',
        geohash: '-27.45,153.05',
        lat: -27.451,
        lng: 153.049,
      });
    });

    it('handles Open-Meteo errors, network errors, and timeouts', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
      });
      const r1 = await request(app).get('/api/weather?lat=-33.8688&lng=151.2093');
      expect(r1.status).toBe(502);

      mockFetch.mockRejectedValueOnce(new Error('ECONNRESET'));
      const r2 = await request(app).get('/api/weather?lat=-33.8688&lng=151.2093');
      expect(r2.status).toBe(500);

      const timeoutErr = new Error('Timed out');
      timeoutErr.name = 'TimeoutError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      const r3 = await request(app).get('/api/weather?lat=-33.8688&lng=151.2093');
      expect(r3.status).toBe(504);
    });
  });

  describe('GET /api/location', () => {
    it('returns local dev fallback with private no-store header', async () => {
      const response = await request(app).get('/api/location');
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.body).toEqual({
        inAustralia: false,
        country: null,
        source: 'ip',
      });
    });
  });

  describe('GET /api/geocode', () => {
    it('validates missing and invalid query lengths', async () => {
      const r1 = await request(app).get('/api/geocode');
      expect(r1.status).toBe(400);

      const r2 = await request(app).get('/api/geocode?q=x');
      expect(r2.status).toBe(400);

      const r3 = await request(app).get(`/api/geocode?q=${'a'.repeat(61)}`);
      expect(r3.status).toBe(400);
    });

    it('proxies Open-Meteo geocoding, deduplicates, and caches by lowercase query', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [
            {
              name: 'Sydney',
              admin1: 'New South Wales',
              admin2: 'City of Sydney',
              latitude: -33.8688,
              longitude: 151.2093,
            },
            {
              name: 'Sydney',
              admin1: 'New South Wales',
              postcodes: ['2000'],
              latitude: -33.869,
              longitude: 151.21,
            },
          ],
        }),
      });

      const r1 = await request(app).get('/api/geocode?q=Sydney');
      expect(r1.status).toBe(200);
      expect(r1.headers['cache-control']).toBe('public, max-age=3600, s-maxage=86400');
      expect(r1.body).toEqual({
        results: [
          {
            name: 'Sydney',
            state: 'NSW',
            postcode: '2000',
            lat: -33.869,
            lng: 151.21,
          },
        ],
      });

      const r2 = await request(app).get('/api/geocode?q=sydney');
      expect(r2.status).toBe(200);
      expect(r2.body).toEqual(r1.body);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('supports 4-digit AU postcodes and /api/health', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            lat: '-27.4659',
            lon: '153.0239',
            address: {
              postcode: '4000',
              suburb: 'Brisbane City',
              city: 'Brisbane',
              state: 'Queensland',
            },
          },
        ],
      });

      const r1 = await request(app).get('/api/geocode?q=4000');
      expect(r1.status).toBe(200);
      expect(r1.headers['cache-control']).toBe('public, max-age=3600, s-maxage=604800');
      expect(r1.body).toEqual({
        results: [
          {
            name: 'Brisbane City',
            state: 'QLD',
            postcode: '4000',
            admin2: 'Brisbane',
            lat: -27.4659,
            lng: 153.0239,
          },
        ],
      });

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
      });
      const rErr = await request(app).get('/api/geocode?q=3000');
      expect(rErr.status).toBe(502);

      const health = await request(app).get('/api/health');
      expect(health.status).toBe(200);
      expect(health.body.status).toBe('ok');
    });

    it('handles empty matches, upstream error, network failure, and timeout', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ generationtime_ms: 0.2 }),
      });
      const r0 = await request(app).get('/api/geocode?q=Nowhere');
      expect(r0.status).toBe(200);
      expect(r0.body).toEqual({ results: [] });

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      });
      const r1 = await request(app).get('/api/geocode?q=Darwin');
      expect(r1.status).toBe(502);

      mockFetch.mockRejectedValueOnce(new Error('Socket closed'));
      const r2 = await request(app).get('/api/geocode?q=Cairns');
      expect(r2.status).toBe(500);

      const timeoutErr = new Error('Timed out');
      timeoutErr.name = 'TimeoutError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      const r3 = await request(app).get('/api/geocode?q=Hobart');
      expect(r3.status).toBe(504);
    });
  });
});

describe('Utility Functions (Real Exports)', () => {
  it('validates allowed origins', () => {
    expect(isAllowedOrigin('https://ncw.unclelukie.com')).toBe(true);
    expect(isAllowedOrigin('https://no-consultant-weather.pages.dev')).toBe(true);
    expect(isAllowedOrigin('https://pr-7.no-consultant-weather.pages.dev')).toBe(true);
    expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedOrigin('http://127.0.0.1:3001')).toBe(true);
    expect(isAllowedOrigin('https://attacker.com')).toBe(false);
    expect(isAllowedOrigin('')).toBe(false);
  });

  it('normalizes radar product IDs and validates Australian bounds & snapping', () => {
    expect(normalizeProductId('idr663')).toBe('IDR663');
    expect(normalizeProductId('IDR66I')).toBe('IDR66I');
    expect(normalizeProductId('IDR1033')).toBe('IDR1033');
    expect(normalizeProductId('bad')).toBeNull();
    expect(normalizeProductId(123)).toBeNull();

    expect(isWithinAustralia(-27.4698, 153.0251)).toBe(true);
    expect(isWithinAustralia(40.7128, -74.006)).toBe(false);
    expect(snapCoordinate(-27.4698)).toBe('-27.45');
    expect(snapCoordinate(-0.01)).toBe('0.00');
  });

  it('sanitizes text, maps Australian state codes, and resolves nearest cities', () => {
    expect(sanitizeText('  <b>Bondi</b>  ', 60)).toBe('bBondi/b');
    expect(sanitizeText(null, 60)).toBe('');
    expect(mapAuStateCode('Tasmania')).toBe('TAS');
    expect(mapAuStateCode('Australian Capital Territory')).toBe('ACT');
    expect(mapAuStateCode('OtherRegion')).toBe('OtherRegion');
    expect(mapAuStateCode('')).toBe('');
    expect(haversineKm(-33.8688, 151.2093, -33.8688, 151.2093)).toBe(0);
    expect(findNearestAustralianCity(-31.95, 115.86)).toMatchObject({ name: 'Perth', state: 'WA' });
  });

  it('converts wind direction, speed, UV categories, and all WMO weather codes', () => {
    expect(degreesToCompass(0)).toBe('N');
    expect(degreesToCompass(90)).toBe('E');
    expect(degreesToCompass(270)).toBe('W');
    expect(degreesToCompass(null)).toBeUndefined();
    expect(kmhToKnots(37.04)).toBe(20);
    expect(kmhToKnots(null)).toBeUndefined();

    expect(getUVCategory(1)).toBe('Low');
    expect(getUVCategory(4)).toBe('Moderate');
    expect(getUVCategory(7)).toBe('High');
    expect(getUVCategory(9)).toBe('Very High');
    expect(getUVCategory(12)).toBe('Extreme');
    expect(getUVCategory(undefined)).toBeUndefined();

    expect(mapWmoWeatherCode(0, true)).toEqual({ icon_descriptor: 'sunny', short_text: 'Sunny' });
    expect(mapWmoWeatherCode(0, false)).toEqual({ icon_descriptor: 'clear', short_text: 'Clear' });
    expect(mapWmoWeatherCode(1, true)).toEqual({ icon_descriptor: 'mostly_sunny', short_text: 'Mostly sunny' });
    expect(mapWmoWeatherCode(1, false)).toEqual({ icon_descriptor: 'clear', short_text: 'Mostly clear' });
    expect(mapWmoWeatherCode(2)).toEqual({ icon_descriptor: 'partly_cloudy', short_text: 'Partly cloudy' });
    expect(mapWmoWeatherCode(3)).toEqual({ icon_descriptor: 'cloudy', short_text: 'Overcast' });
    expect(mapWmoWeatherCode(45)).toEqual({ icon_descriptor: 'fog', short_text: 'Fog' });
    expect(mapWmoWeatherCode(53)).toEqual({ icon_descriptor: 'light_shower', short_text: 'Drizzle' });
    expect(mapWmoWeatherCode(57)).toEqual({ icon_descriptor: 'frost', short_text: 'Freezing drizzle' });
    expect(mapWmoWeatherCode(61)).toEqual({ icon_descriptor: 'rain', short_text: 'Light rain' });
    expect(mapWmoWeatherCode(63)).toEqual({ icon_descriptor: 'rain', short_text: 'Rain' });
    expect(mapWmoWeatherCode(65)).toEqual({ icon_descriptor: 'rain', short_text: 'Heavy rain' });
    expect(mapWmoWeatherCode(67)).toEqual({ icon_descriptor: 'rain', short_text: 'Freezing rain' });
    expect(mapWmoWeatherCode(75)).toEqual({ icon_descriptor: 'snow', short_text: 'Snow' });
    expect(mapWmoWeatherCode(80)).toEqual({ icon_descriptor: 'shower', short_text: 'Light showers' });
    expect(mapWmoWeatherCode(81)).toEqual({ icon_descriptor: 'shower', short_text: 'Showers' });
    expect(mapWmoWeatherCode(82)).toEqual({ icon_descriptor: 'shower', short_text: 'Heavy showers' });
    expect(mapWmoWeatherCode(86)).toEqual({ icon_descriptor: 'snow', short_text: 'Snow showers' });
    expect(mapWmoWeatherCode(95)).toEqual({ icon_descriptor: 'storm', short_text: 'Thunderstorm' });
    expect(mapWmoWeatherCode(-1)).toEqual({ icon_descriptor: 'partly_cloudy', short_text: 'Partly cloudy' });
  });

  it('normalizes Open-Meteo data, parses radar images, deduplicates geocode, and bounds cache size', () => {
    const emptyNorm = normalizeOpenMeteoWeather({});
    expect(emptyNorm).toEqual({
      observations: null,
      forecast: null,
      timezone: undefined,
      source: 'open-meteo',
    });

    const html = `
      theImageNames[0] = "/radar/IDR663.T.202512040100.png";
      theImageNames[1] = '/radar/IDR663.T.202512040106.png';
    `;
    expect(parseImageNames(html)).toEqual([
      '/radar/IDR663.T.202512040100.png',
      '/radar/IDR663.T.202512040106.png',
    ]);
    expect(parseImageNames(undefined)).toEqual([]);
    expect(extractTimestamp('/radar/IDR663.T.202512040100.png')).toBe('202512040100');
    expect(extractTimestamp('/radar/IDR663.png')).toBe('');
    expect(extractTimestamp(undefined)).toBe('');

    const deduped = deduplicateGeocodeResults([
      { name: 'Perth', state: 'WA', lat: -31.95, lng: 115.86 },
      { name: 'Perth', state: 'WA', postcode: '6000', lat: -31.951, lng: 115.861 },
      { name: 'Perth', state: 'TAS', postcode: '7300', lat: -41.57, lng: 147.17 },
    ]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0].postcode).toBe('6000');

    const cache = createBoundedCache(2);
    cache.set('k1', 'v1', 5000);
    cache.set('k2', 'v2', 5000);
    cache.set('k3', 'v3', 5000);
    expect(cache.size).toBe(2);
    expect(cache.get('k1')).toBeNull();
    cache.set('k2', 'v2-updated', 5000);
    expect(cache.get('k2')).toBe('v2-updated');
    cache.set('expired', 'x', -10);
    expect(cache.get('expired')).toBeNull();
  });
});
