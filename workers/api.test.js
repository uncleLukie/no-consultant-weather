import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker, {
  USER_AGENT,
  clearCaches,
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
} from './api.js';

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

function makeRequest(path, { method = 'GET', headers = {}, cf } = {}) {
  const req = new Request(`https://ncw.unclelukie.com${path}`, {
    method,
  });
  const normalizedHeaders = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])
  );
  Object.defineProperty(req, 'headers', {
    value: {
      get: (name) => normalizedHeaders.get(name.toLowerCase()) ?? null,
      has: (name) => normalizedHeaders.has(name.toLowerCase()),
    },
    configurable: true,
  });
  if (cf !== undefined) {
    Object.defineProperty(req, 'cf', {
      value: cf,
      configurable: true,
    });
  }
  return req;
}

function createMockEdgeCache() {
  const entries = new Map();
  return {
    entries,
    match: vi.fn(async (req) => {
      const key = typeof req === 'string' ? req : req.url;
      const stored = entries.get(key);
      return stored ? stored.clone() : undefined;
    }),
    put: vi.fn(async (req, res) => {
      const key = typeof req === 'string' ? req : req.url;
      entries.set(key, res.clone());
    }),
  };
}

describe('Cloudflare Worker Pure Helpers', () => {
  describe('isAllowedOrigin', () => {
    it('allows production, Pages previews, and localhost origins', () => {
      expect(isAllowedOrigin('https://ncw.unclelukie.com')).toBe(true);
      expect(isAllowedOrigin('https://no-consultant-weather.pages.dev')).toBe(true);
      expect(isAllowedOrigin('https://feat-123.no-consultant-weather.pages.dev')).toBe(true);
      expect(isAllowedOrigin('http://localhost')).toBe(true);
      expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
      expect(isAllowedOrigin('http://127.0.0.1')).toBe(true);
      expect(isAllowedOrigin('http://127.0.0.1:3000')).toBe(true);
    });

    it('rejects untrusted and spoofed origins', () => {
      expect(isAllowedOrigin('')).toBe(false);
      expect(isAllowedOrigin(null)).toBe(false);
      expect(isAllowedOrigin('https://evil.com')).toBe(false);
      expect(isAllowedOrigin('http://ncw.unclelukie.com')).toBe(false);
      expect(isAllowedOrigin('https://ncw.unclelukie.com.evil.com')).toBe(false);
      expect(isAllowedOrigin('https://a.b.no-consultant-weather.pages.dev')).toBe(false);
      expect(isAllowedOrigin('https://sub.no-consultant-weather.pages.dev.evil.com')).toBe(false);
    });
  });

  describe('normalizeProductId', () => {
    it('accepts and normalizes valid BoM radar product IDs', () => {
      expect(normalizeProductId('IDR663')).toBe('IDR663');
      expect(normalizeProductId('idr663')).toBe('IDR663');
      expect(normalizeProductId(' idr66i ')).toBe('IDR66I');
      expect(normalizeProductId('IDR1033')).toBe('IDR1033');
      expect(normalizeProductId('IDR714')).toBe('IDR714');
      expect(normalizeProductId('IDR021')).toBe('IDR021');
    });

    it('rejects malformed or potentially dangerous product IDs', () => {
      expect(normalizeProductId('INVALID')).toBeNull();
      expect(normalizeProductId('IDR665')).toBeNull();
      expect(normalizeProductId('IDR63')).toBeNull();
      expect(normalizeProductId('IDR12345')).toBeNull();
      expect(normalizeProductId('../etc/passwd')).toBeNull();
      expect(normalizeProductId('')).toBeNull();
      expect(normalizeProductId(null)).toBeNull();
    });
  });

  describe('isWithinAustralia & snapCoordinate', () => {
    it('validates Australian bounding box including territories', () => {
      expect(isWithinAustralia(-33.8688, 151.2093)).toBe(true); // Sydney
      expect(isWithinAustralia(-42.8821, 147.3272)).toBe(true); // Hobart
      expect(isWithinAustralia(-12.1642, 96.871)).toBe(true); // Cocos Islands
      expect(isWithinAustralia(-10.4475, 105.6904)).toBe(true); // Christmas Island
      expect(isWithinAustralia(-29.0408, 167.9547)).toBe(true); // Norfolk Island
      expect(isWithinAustralia(-16.2881, 149.965)).toBe(true); // Willis Island
      expect(isWithinAustralia(-46, 96)).toBe(true);
      expect(isWithinAustralia(-8, 170)).toBe(true);

      expect(isWithinAustralia(0, 0)).toBe(false);
      expect(isWithinAustralia(51.5074, -0.1278)).toBe(false); // London
      expect(isWithinAustralia(-46.1, 147)).toBe(false);
      expect(isWithinAustralia(-7.9, 130)).toBe(false);
      expect(isWithinAustralia(-30, 95.9)).toBe(false);
      expect(isWithinAustralia(-30, 170.1)).toBe(false);
      expect(isWithinAustralia(NaN, 150)).toBe(false);
    });

    it('snaps coordinates to 0.05 degree grid formatted to 2 decimal places', () => {
      expect(snapCoordinate(-27.4698)).toBe('-27.45');
      expect(snapCoordinate(153.0251)).toBe('153.05');
      expect(snapCoordinate(-33.8688)).toBe('-33.85');
      expect(snapCoordinate(151.2093)).toBe('151.20');
      expect(snapCoordinate(-0.01)).toBe('0.00');
    });
  });

  describe('sanitizeText, mapAuStateCode & nearest city', () => {
    it('sanitizes unsafe characters and enforces length limits', () => {
      expect(sanitizeText('  Surry   Hills  ', 60)).toBe('Surry Hills');
      expect(sanitizeText('<script>alert(1)</script>', 60)).toBe('scriptalert(1)/script');
      expect(sanitizeText('a'.repeat(100), 10)).toBe('aaaaaaaaaa');
      expect(sanitizeText(null, 60)).toBe('');
    });

    it('maps full state names and abbreviations to Australian state codes', () => {
      expect(mapAuStateCode('Queensland')).toBe('QLD');
      expect(mapAuStateCode('New South Wales')).toBe('NSW');
      expect(mapAuStateCode('Victoria')).toBe('VIC');
      expect(mapAuStateCode('South Australia')).toBe('SA');
      expect(mapAuStateCode('Western Australia')).toBe('WA');
      expect(mapAuStateCode('Tasmania')).toBe('TAS');
      expect(mapAuStateCode('Northern Territory')).toBe('NT');
      expect(mapAuStateCode('Australian Capital Territory')).toBe('ACT');
      expect(mapAuStateCode('nsw')).toBe('NSW');
      expect(mapAuStateCode('Norfolk Island')).toBe('NI');
      expect(mapAuStateCode('CustomState')).toBe('CustomState');
      expect(mapAuStateCode('')).toBe('');
      expect(mapAuStateCode(null)).toBe('');
    });

    it('finds nearest Australian city via Haversine distance', () => {
      expect(haversineKm(-27.4698, 153.0251, -27.4698, 153.0251)).toBeCloseTo(0, 5);
      expect(findNearestAustralianCity(-27.47, 153.03)).toMatchObject({
        name: 'Brisbane',
        state: 'QLD',
      });
      expect(findNearestAustralianCity(-42.88, 147.33)).toMatchObject({
        name: 'Hobart',
        state: 'TAS',
      });
      expect(findNearestAustralianCity(-29.04, 167.95)).toMatchObject({
        name: 'Norfolk Island',
        state: 'NI',
      });
    });
  });

  describe('Weather Conversion Helpers', () => {
    it('converts degrees to 16-point compass directions', () => {
      expect(degreesToCompass(0)).toBe('N');
      expect(degreesToCompass(22.5)).toBe('NNE');
      expect(degreesToCompass(45)).toBe('NE');
      expect(degreesToCompass(67.5)).toBe('ENE');
      expect(degreesToCompass(90)).toBe('E');
      expect(degreesToCompass(135)).toBe('SE');
      expect(degreesToCompass(180)).toBe('S');
      expect(degreesToCompass(225)).toBe('SW');
      expect(degreesToCompass(270)).toBe('W');
      expect(degreesToCompass(315)).toBe('NW');
      expect(degreesToCompass(337.5)).toBe('NNW');
      expect(degreesToCompass(355)).toBe('N');
      expect(degreesToCompass(-45)).toBe('NW');
      expect(degreesToCompass(null)).toBeUndefined();
      expect(degreesToCompass(NaN)).toBeUndefined();
    });

    it('converts km/h to knots', () => {
      expect(kmhToKnots(18.52)).toBe(10);
      expect(kmhToKnots(0)).toBe(0);
      expect(kmhToKnots(null)).toBeUndefined();
    });

    it('maps all WMO weather codes for day and night', () => {
      expect(mapWmoWeatherCode(0, true)).toEqual({ icon_descriptor: 'sunny', short_text: 'Sunny' });
      expect(mapWmoWeatherCode(0, false)).toEqual({ icon_descriptor: 'clear', short_text: 'Clear' });
      expect(mapWmoWeatherCode(1, true)).toEqual({ icon_descriptor: 'mostly_sunny', short_text: 'Mostly sunny' });
      expect(mapWmoWeatherCode(1, false)).toEqual({ icon_descriptor: 'clear', short_text: 'Mostly clear' });
      expect(mapWmoWeatherCode(2, true)).toEqual({ icon_descriptor: 'partly_cloudy', short_text: 'Partly cloudy' });
      expect(mapWmoWeatherCode(3, true)).toEqual({ icon_descriptor: 'cloudy', short_text: 'Overcast' });
      expect(mapWmoWeatherCode(45)).toEqual({ icon_descriptor: 'fog', short_text: 'Fog' });
      expect(mapWmoWeatherCode(48)).toEqual({ icon_descriptor: 'fog', short_text: 'Fog' });
      expect(mapWmoWeatherCode(51)).toEqual({ icon_descriptor: 'light_shower', short_text: 'Drizzle' });
      expect(mapWmoWeatherCode(56)).toEqual({ icon_descriptor: 'frost', short_text: 'Freezing drizzle' });
      expect(mapWmoWeatherCode(61)).toEqual({ icon_descriptor: 'rain', short_text: 'Light rain' });
      expect(mapWmoWeatherCode(63)).toEqual({ icon_descriptor: 'rain', short_text: 'Rain' });
      expect(mapWmoWeatherCode(65)).toEqual({ icon_descriptor: 'rain', short_text: 'Heavy rain' });
      expect(mapWmoWeatherCode(66)).toEqual({ icon_descriptor: 'rain', short_text: 'Freezing rain' });
      expect(mapWmoWeatherCode(73)).toEqual({ icon_descriptor: 'snow', short_text: 'Snow' });
      expect(mapWmoWeatherCode(80)).toEqual({ icon_descriptor: 'shower', short_text: 'Light showers' });
      expect(mapWmoWeatherCode(81)).toEqual({ icon_descriptor: 'shower', short_text: 'Showers' });
      expect(mapWmoWeatherCode(82)).toEqual({ icon_descriptor: 'shower', short_text: 'Heavy showers' });
      expect(mapWmoWeatherCode(85)).toEqual({ icon_descriptor: 'snow', short_text: 'Snow showers' });
      expect(mapWmoWeatherCode(95)).toEqual({ icon_descriptor: 'storm', short_text: 'Thunderstorm' });
      expect(mapWmoWeatherCode(99)).toEqual({ icon_descriptor: 'storm', short_text: 'Thunderstorm' });
      expect(mapWmoWeatherCode(999)).toEqual({ icon_descriptor: 'partly_cloudy', short_text: 'Partly cloudy' });
    });

    it('maps UV index to Australian ARPANSA categories', () => {
      expect(getUVCategory(0)).toBe('Low');
      expect(getUVCategory(2.9)).toBe('Low');
      expect(getUVCategory(3)).toBe('Moderate');
      expect(getUVCategory(5.9)).toBe('Moderate');
      expect(getUVCategory(6)).toBe('High');
      expect(getUVCategory(7.9)).toBe('High');
      expect(getUVCategory(8)).toBe('Very High');
      expect(getUVCategory(10.9)).toBe('Very High');
      expect(getUVCategory(11)).toBe('Extreme');
      expect(getUVCategory(14.5)).toBe('Extreme');
      expect(getUVCategory(null)).toBeUndefined();
    });

    it('normalizes Open-Meteo payloads with missing optional fields', () => {
      const result = normalizeOpenMeteoWeather({
        timezone: 'Australia/Sydney',
        current: {
          time: '2026-12-18T22:00',
          temperature_2m: 20,
          apparent_temperature: 19,
          relative_humidity_2m: 70,
          is_day: 0,
          precipitation: null,
          weather_code: 0,
          wind_speed_10m: 10,
          wind_direction_10m: 180,
          wind_gusts_10m: null,
        },
        daily: null,
      });

      expect(result.observations.is_day).toBe(false);
      expect(result.observations.icon_descriptor).toBe('clear');
      expect(result.observations.rain_since_9am).toBe(0);
      expect(result.observations.gust).toBeUndefined();
      expect(result.forecast).toBeNull();
    });
  });

  describe('Radar & Geocode & Cache Helpers', () => {
    it('parses radar image names and extracts timestamps', () => {
      const html = `
        theImageNames[0] = "/radar/IDR663.T.202512040100.png";
        theImageNames[1] = '/radar/IDR663.T.202512040106.png';
      `;
      expect(parseImageNames(html)).toEqual([
        '/radar/IDR663.T.202512040100.png',
        '/radar/IDR663.T.202512040106.png',
      ]);
      expect(parseImageNames(null)).toEqual([]);
      expect(extractTimestamp('/radar/IDR663.T.202512040100.png')).toBe('202512040100');
      expect(extractTimestamp('/radar/invalid.png')).toBe('');
      expect(extractTimestamp(null)).toBe('');
    });

    it('deduplicates nearby matching geocode results and prefers entries with postcodes', () => {
      const deduped = deduplicateGeocodeResults([
        { name: 'Brisbane', state: 'QLD', lat: -27.4698, lng: 153.0251 },
        { name: 'Brisbane', state: 'QLD', postcode: '4000', lat: -27.471, lng: 153.026 },
        { name: 'Brisbane', state: 'NSW', postcode: '2250', lat: -33.43, lng: 151.34 },
      ]);
      expect(deduped).toHaveLength(2);
      expect(deduped[0].postcode).toBe('4000');
      expect(deduped[1].state).toBe('NSW');
    });

    it('evicts oldest entries and respects TTL in bounded cache', () => {
      const cache = createBoundedCache(2);
      cache.set('a', 1, 10_000);
      cache.set('b', 2, 10_000);
      cache.set('c', 3, 10_000);

      expect(cache.size).toBe(2);
      expect(cache.get('a')).toBeNull();
      expect(cache.get('b')).toBe(2);
      expect(cache.get('c')).toBe(3);

      // Updating an existing key should not evict others
      cache.set('b', 20, 10_000);
      expect(cache.size).toBe(2);
      expect(cache.get('b')).toBe(20);

      // Expired entry returns null
      cache.set('expired', 99, -1);
      expect(cache.get('expired')).toBeNull();
    });
  });
});

describe('Cloudflare Worker Endpoints & Security', () => {
  let mockFetch;

  beforeEach(() => {
    clearCaches();
    mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('Security, CORS, Methods & Rate Limiting', () => {
    it('adds security headers and omits wildcard ACAO when no Origin header is sent', async () => {
      const res = await worker.fetch(makeRequest('/health'), {});
      expect(res.status).toBe(200);
      expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
      expect(res.headers.get('Vary')).toBe('Origin');
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    });

    it('echoes exact allowed Origin on GET and OPTIONS preflight', async () => {
      const origin = 'https://preview-42.no-consultant-weather.pages.dev';
      const preflight = await worker.fetch(
        makeRequest('/api/location', { method: 'OPTIONS', headers: { Origin: origin } }),
        {}
      );
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(origin);
      expect(preflight.headers.get('Vary')).toBe('Origin');
      expect(preflight.headers.get('X-Content-Type-Options')).toBe('nosniff');

      const getRes = await worker.fetch(
        makeRequest('/api/location', { headers: { Origin: 'https://ncw.unclelukie.com' } }),
        {}
      );
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get('Access-Control-Allow-Origin')).toBe('https://ncw.unclelukie.com');
      expect(getRes.headers.get('Vary')).toBe('Origin');
    });

    it('returns 403 for disallowed Origin on /api/* GET and OPTIONS routes', async () => {
      const res = await worker.fetch(
        makeRequest('/api/location', { headers: { Origin: 'https://evil.example.com' } }),
        {}
      );
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'Origin not allowed' });
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();

      const optRes = await worker.fetch(
        makeRequest('/api/weather', {
          method: 'OPTIONS',
          headers: { Origin: 'https://evil.example.com' },
        }),
        {}
      );
      expect(optRes.status).toBe(403);
      expect(await optRes.json()).toEqual({ error: 'Origin not allowed' });
    });

    it('returns 405 for non-GET/OPTIONS methods', async () => {
      for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
        const res = await worker.fetch(makeRequest('/api/weather', { method }), {});
        expect(res.status).toBe(405);
        expect(res.headers.get('Allow')).toBe('GET, OPTIONS');
        expect(await res.json()).toEqual({ error: 'Method not allowed' });
      }
    });

    it('returns 429 when API_RATE_LIMITER denies request', async () => {
      const apiLimiter = { limit: vi.fn(async () => ({ success: false })) };
      const res = await worker.fetch(
        makeRequest('/api/location', { headers: { 'CF-Connecting-IP': '203.0.113.10' } }),
        { API_RATE_LIMITER: apiLimiter }
      );
      expect(res.status).toBe(429);
      expect(res.headers.get('Retry-After')).toBe('60');
      expect(await res.json()).toEqual({ error: 'Too many requests. Please slow down.' });
      expect(apiLimiter.limit).toHaveBeenCalledWith({ key: 'api:203.0.113.10' });
    });

    it('returns 429 when GEOCODE_RATE_LIMITER denies /api/geocode', async () => {
      const apiLimiter = { limit: vi.fn(async () => ({ success: true })) };
      const geocodeLimiter = { limit: vi.fn(async () => ({ success: false })) };
      const res = await worker.fetch(
        makeRequest('/api/geocode?q=Brisbane', { headers: { 'CF-Connecting-IP': '203.0.113.11' } }),
        { API_RATE_LIMITER: apiLimiter, GEOCODE_RATE_LIMITER: geocodeLimiter }
      );
      expect(res.status).toBe(429);
      expect(res.headers.get('Retry-After')).toBe('60');
      expect(geocodeLimiter.limit).toHaveBeenCalledWith({ key: 'geocode:203.0.113.11' });
    });
  });

  describe('GET /health, GET /, and 404', () => {
    it('returns ok status on /health', async () => {
      const res = await worker.fetch(makeRequest('/health'), {});
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({
        status: 'ok',
        message: 'No-Consultant Weather API is running',
      });
    });

    it('lists all API endpoints on /', async () => {
      const res = await worker.fetch(makeRequest('/'), {});
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.message).toBe('No-Consultant Weather API');
      expect(Object.keys(body.endpoints)).toEqual(
        expect.arrayContaining([
          '/api/radar/:productId',
          '/api/weather?lat={lat}&lng={lng}',
          '/api/location',
          '/api/geocode?q={query}',
          '/health',
        ])
      );
    });

    it('returns 404 for unknown routes', async () => {
      const res = await worker.fetch(makeRequest('/api/does-not-exist'), {});
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Not found' });
    });
  });

  describe('GET /api/radar/:productId', () => {
    it('rejects invalid product IDs with 400 without fetching upstream', async () => {
      const res1 = await worker.fetch(makeRequest('/api/radar/INVALID'), {});
      expect(res1.status).toBe(400);
      expect(await res1.json()).toEqual({ error: 'Invalid radar product ID' });

      const res2 = await worker.fetch(makeRequest('/api/radar/IDR665'), {});
      expect(res2.status).toBe(400);

      const res3 = await worker.fetch(makeRequest('/api/radar/%E0%A4%A'), {});
      expect(res3.status).toBe(400);

      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('normalizes lowercase product ID, parses images, caches in memory & edge cache', async () => {
      const edgeCache = createMockEdgeCache();
      vi.stubGlobal('caches', { default: edgeCache });
      const waitUntilPromises = [];
      const ctx = { waitUntil: (p) => waitUntilPromises.push(p) };

      const html = `
        <script>
          theImageNames[0] = "/radar/IDR663.T.202612180100.png";
          theImageNames[1] = "/radar/IDR663.T.202612180106.png";
        </script>
      `;
      mockFetch.mockResolvedValueOnce(new Response(html, { status: 200 }));

      const res1 = await worker.fetch(makeRequest('/api/radar/idr663'), {}, ctx);
      await Promise.all(waitUntilPromises);

      expect(res1.status).toBe(200);
      expect(res1.headers.get('Cache-Control')).toBe(
        'public, max-age=120, s-maxage=120, stale-while-revalidate=60'
      );
      const body1 = await res1.json();
      expect(body1).toEqual({
        productId: 'IDR663',
        images: [
          {
            url: 'https://reg.bom.gov.au/radar/IDR663.T.202612180100.png',
            timestamp: '202612180100',
          },
          {
            url: 'https://reg.bom.gov.au/radar/IDR663.T.202612180106.png',
            timestamp: '202612180106',
          },
        ],
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toBe('https://reg.bom.gov.au/products/IDR663.loop.shtml');
      expect(mockFetch.mock.calls[0][1].headers['User-Agent']).toBe(USER_AGENT);
      expect(edgeCache.put).toHaveBeenCalledTimes(1);

      // Second request hits in-memory cache
      const res2 = await worker.fetch(makeRequest('/api/radar/IDR663'), {}, ctx);
      expect(res2.status).toBe(200);
      expect(await res2.json()).toEqual(body1);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Clear memory cache -> third request hits Cloudflare Edge Cache
      clearCaches();
      const res3 = await worker.fetch(makeRequest('/api/radar/IDR663'), {}, ctx);
      expect(res3.status).toBe(200);
      expect(await res3.json()).toEqual(body1);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('returns 404 when BoM loop HTML contains no radar images', async () => {
      mockFetch.mockResolvedValueOnce(new Response('<html>No images</html>', { status: 200 }));
      const res = await worker.fetch(makeRequest('/api/radar/IDR713'), {});
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'No radar images found' });
    });

    it('handles upstream error, network failure, and timeout', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('Down', { status: 503, statusText: 'Service Unavailable' })
      );
      const res1 = await worker.fetch(makeRequest('/api/radar/IDR713'), {});
      expect(res1.status).toBe(503);

      mockFetch.mockRejectedValueOnce(new Error('DNS failure'));
      const res2 = await worker.fetch(makeRequest('/api/radar/IDR713'), {});
      expect(res2.status).toBe(500);
      expect(await res2.json()).toMatchObject({ error: 'Internal server error', message: 'DNS failure' });

      const timeoutErr = new Error('The operation timed out');
      timeoutErr.name = 'TimeoutError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      const res3 = await worker.fetch(makeRequest('/api/radar/IDR713'), {});
      expect(res3.status).toBe(504);
    });
  });

  describe('GET /api/weather', () => {
    it('validates missing, non-numeric, and out-of-bounds coordinates', async () => {
      const r1 = await worker.fetch(makeRequest('/api/weather'), {});
      expect(r1.status).toBe(400);
      expect(await r1.json()).toEqual({ error: 'Missing required parameters: lat and lng' });

      const r2 = await worker.fetch(makeRequest('/api/weather?lat=abc&lng=153'), {});
      expect(r2.status).toBe(400);
      expect(await r2.json()).toEqual({ error: 'Invalid coordinates: lat and lng must be numbers' });

      const r3 = await worker.fetch(makeRequest('/api/weather?lat=51.5&lng=-0.12'), {});
      expect(r3.status).toBe(400);
      expect(await r3.json()).toEqual({ error: 'Coordinates must be within the Australian region' });

      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('fetches Open-Meteo once per snapped 0.05° grid cell, normalizes data, and overlays custom name/state', async () => {
      const edgeCache = createMockEdgeCache();
      vi.stubGlobal('caches', { default: edgeCache });
      const waitUntilPromises = [];
      const ctx = { waitUntil: (p) => waitUntilPromises.push(p) };

      mockFetch.mockResolvedValueOnce(
        new Response(JSON.stringify(createMockOpenMeteoResponse()), { status: 200 })
      );

      // First request: Brisbane CBD (snaps to -27.45, 153.05)
      const res1 = await worker.fetch(
        makeRequest('/api/weather?lat=-27.4698&lng=153.0251'),
        {},
        ctx
      );
      await Promise.all(waitUntilPromises);

      expect(res1.status).toBe(200);
      expect(res1.headers.get('Cache-Control')).toBe(
        'public, max-age=300, s-maxage=600, stale-while-revalidate=300'
      );

      const data1 = await res1.json();
      expect(data1.source).toBe('open-meteo');
      expect(data1.timezone).toBe('Australia/Brisbane');
      expect(data1.location).toEqual({
        name: 'Brisbane',
        state: 'QLD',
        geohash: '-27.45,153.05',
        lat: -27.4698,
        lng: 153.0251,
      });
      expect(data1.observations).toEqual({
        temp: 28.4,
        temp_feels_like: 30.1,
        humidity: 62,
        rain_since_9am: 0.4,
        wind: {
          speed_kilometre: 18.5,
          speed_knot: 10,
          direction: 'NE',
        },
        gust: { speed_kilometre: 29.0 },
        weather_code: 2,
        icon_descriptor: 'partly_cloudy',
        short_text: 'Partly cloudy',
        is_day: true,
        updated_at: '2026-12-18T14:00',
        station: { name: 'Open-Meteo' },
      });
      expect(data1.forecast.daily).toHaveLength(7);
      expect(data1.forecast.today).toEqual({
        date: '2026-12-18',
        temp_max: 30,
        temp_min: 21,
        short_text: 'Partly cloudy',
        icon_descriptor: 'partly_cloudy',
        rain: {
          chance: 20,
          amount: { max: 0.5, units: 'mm' },
        },
        uv: {
          max_index: 11.4,
          category: 'Extreme',
        },
        astronomical: {
          sunrise_time: '2026-12-18T04:48',
          sunset_time: '2026-12-18T18:42',
        },
      });

      // Verify Open-Meteo called with snapped coordinates
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toContain('latitude=-27.45&longitude=153.05');

      // Second request: nearby suburb in SAME grid cell with custom name & full state name
      const res2 = await worker.fetch(
        makeRequest('/api/weather?lat=-27.4510&lng=153.0490&name=New+Farm&state=Queensland'),
        {},
        ctx
      );
      expect(res2.status).toBe(200);
      const data2 = await res2.json();
      expect(mockFetch).toHaveBeenCalledTimes(1); // Cache HIT!
      expect(data2.location).toEqual({
        name: 'New Farm',
        state: 'QLD',
        geohash: '-27.45,153.05',
        lat: -27.451,
        lng: 153.049,
      });
      expect(data2.observations).toEqual(data1.observations);

      // Clear memory cache -> third request hits Cloudflare Edge Cache
      clearCaches();
      const res3 = await worker.fetch(
        makeRequest('/api/weather?lat=-27.4600&lng=153.0300&name=South+Bank'),
        {},
        ctx
      );
      expect(res3.status).toBe(200);
      const data3 = await res3.json();
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(data3.location).toEqual({
        name: 'South Bank',
        state: 'QLD',
        geohash: '-27.45,153.05',
        lat: -27.46,
        lng: 153.03,
      });
    });

    it('handles Open-Meteo upstream error, network error, and timeout', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('Bad Gateway', { status: 503, statusText: 'Service Unavailable' })
      );
      const r1 = await worker.fetch(makeRequest('/api/weather?lat=-33.86&lng=151.21'), {});
      expect(r1.status).toBe(502);

      mockFetch.mockRejectedValueOnce(new Error('Connection reset'));
      const r2 = await worker.fetch(makeRequest('/api/weather?lat=-33.86&lng=151.21'), {});
      expect(r2.status).toBe(500);

      const timeoutErr = new Error('Timed out');
      timeoutErr.name = 'TimeoutError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      const r3 = await worker.fetch(makeRequest('/api/weather?lat=-33.86&lng=151.21'), {});
      expect(r3.status).toBe(504);
    });
  });

  describe('GET /api/location', () => {
    it('returns Australian IP geolocation from request.cf with private no-store header', async () => {
      const res = await worker.fetch(
        makeRequest('/api/location', {
          cf: {
            country: 'AU',
            latitude: '-27.4698',
            longitude: '153.0251',
            city: 'Brisbane',
            regionCode: 'QLD',
            postalCode: '4000',
            timezone: 'Australia/Brisbane',
          },
        }),
        {}
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await res.json()).toEqual({
        inAustralia: true,
        lat: -27.4698,
        lng: 153.0251,
        name: 'Brisbane',
        state: 'QLD',
        postcode: '4000',
        country: 'AU',
        timezone: 'Australia/Brisbane',
        source: 'ip',
      });
    });

    it('falls back to nearest Australian city when request.cf omits city/region', async () => {
      const res = await worker.fetch(
        makeRequest('/api/location', {
          cf: {
            country: 'AU',
            latitude: '-37.8136',
            longitude: '144.9631',
          },
        }),
        {}
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        inAustralia: true,
        lat: -37.8136,
        lng: 144.9631,
        name: 'Melbourne',
        state: 'VIC',
        country: 'AU',
        source: 'ip',
      });
    });

    it('returns inAustralia: false for non-AU users, out-of-bounds coords, or missing request.cf', async () => {
      const r1 = await worker.fetch(
        makeRequest('/api/location', {
          cf: { country: 'US', latitude: '37.7749', longitude: '-122.4194' },
        }),
        {}
      );
      expect(r1.status).toBe(200);
      expect(r1.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await r1.json()).toEqual({ inAustralia: false, country: 'US', source: 'ip' });

      const r2 = await worker.fetch(
        makeRequest('/api/location', {
          cf: { country: 'AU', latitude: '50', longitude: '10' },
        }),
        {}
      );
      expect(await r2.json()).toEqual({ inAustralia: false, country: 'AU', source: 'ip' });

      const r3 = await worker.fetch(makeRequest('/api/location'), {});
      expect(await r3.json()).toEqual({ inAustralia: false, country: null, source: 'ip' });
    });
  });

  describe('GET /api/geocode', () => {
    it('validates query length and strips control characters', async () => {
      const r1 = await worker.fetch(makeRequest('/api/geocode'), {});
      expect(r1.status).toBe(400);

      const r2 = await worker.fetch(makeRequest('/api/geocode?q=a'), {});
      expect(r2.status).toBe(400);

      const r3 = await worker.fetch(makeRequest(`/api/geocode?q=${'a'.repeat(61)}`), {});
      expect(r3.status).toBe(400);

      const r4 = await worker.fetch(makeRequest('/api/geocode?q=%00a%07'), {});
      expect(r4.status).toBe(400);

      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('proxies Open-Meteo geocoding, maps & deduplicates results, and caches by lowercase query', async () => {
      const edgeCache = createMockEdgeCache();
      vi.stubGlobal('caches', { default: edgeCache });
      const waitUntilPromises = [];
      const ctx = { waitUntil: (p) => waitUntilPromises.push(p) };

      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                name: 'Brisbane',
                admin1: 'Queensland',
                admin2: 'Brisbane City',
                latitude: -27.4698,
                longitude: 153.0251,
              },
              {
                name: 'Brisbane',
                admin1: 'Queensland',
                admin2: 'Brisbane City',
                postcodes: ['4000'],
                latitude: -27.4705,
                longitude: 153.026,
              },
              {
                name: 'Brisbane Water',
                admin1: 'New South Wales',
                postcodes: ['2250'],
                latitude: -33.45,
                longitude: 151.33,
              },
            ],
          }),
          { status: 200 }
        )
      );

      const res1 = await worker.fetch(makeRequest('/api/geocode?q=Brisbane'), {}, ctx);
      await Promise.all(waitUntilPromises);

      expect(res1.status).toBe(200);
      expect(res1.headers.get('Cache-Control')).toBe('public, max-age=3600, s-maxage=86400');
      const body1 = await res1.json();
      expect(body1).toEqual({
        results: [
          {
            name: 'Brisbane',
            state: 'QLD',
            postcode: '4000',
            admin2: 'Brisbane City',
            lat: -27.4705,
            lng: 153.026,
          },
          {
            name: 'Brisbane Water',
            state: 'NSW',
            postcode: '2250',
            lat: -33.45,
            lng: 151.33,
          },
        ],
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toContain('countryCode=AU');

      // Case-insensitive memory cache hit
      const res2 = await worker.fetch(makeRequest('/api/geocode?q=brisbane'), {}, ctx);
      expect(res2.status).toBe(200);
      expect(await res2.json()).toEqual(body1);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Edge cache hit after clearing memory cache
      clearCaches();
      const res3 = await worker.fetch(makeRequest('/api/geocode?q=BRISBANE'), {}, ctx);
      expect(res3.status).toBe(200);
      expect(await res3.json()).toEqual(body1);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('supports 4-digit Australian postcode lookup via Nominatim and caches for 7 days', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              lat: '-27.4659791',
              lon: '153.0239410',
              address: {
                postcode: '4000',
                city_district: 'Brisbane City',
                city: 'Brisbane',
                state: 'Queensland',
              },
            },
          ]),
          { status: 200 }
        )
      );

      const res = await worker.fetch(makeRequest('/api/geocode?q=4000'), {});
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600, s-maxage=604800');
      expect(await res.json()).toEqual({
        results: [
          {
            name: 'Brisbane City',
            state: 'QLD',
            postcode: '4000',
            admin2: 'Brisbane',
            lat: -27.4659791,
            lng: 153.023941,
          },
        ],
      });
      expect(mockFetch.mock.calls[0][0]).toContain('postalcode=4000');
    });

    it('sorts suburb geocode results by population descending and serves /api/health', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              { name: 'Paddington', admin1: 'Western Australia', population: 0, latitude: -30.48, longitude: 121.33 },
              { name: 'Paddington', admin1: 'New South Wales', population: 12686, latitude: -33.88, longitude: 151.23 },
              { name: 'Paddington', admin1: 'Queensland', population: 8315, latitude: -27.46, longitude: 152.99 },
            ],
          }),
          { status: 200 }
        )
      );

      const res = await worker.fetch(makeRequest('/api/geocode?q=Paddington'), {});
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.results.map((r) => r.state)).toEqual(['NSW', 'QLD', 'WA']);

      const healthRes = await worker.fetch(makeRequest('/api/health'), {});
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({
        status: 'ok',
        message: 'No-Consultant Weather API is running',
      });
    });

    it('returns empty results when Open-Meteo finds no matches and handles errors', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response(JSON.stringify({ generationtime_ms: 0.4 }), { status: 200 })
      );
      const r0 = await worker.fetch(makeRequest('/api/geocode?q=ZzzNoSuchPlace'), {});
      expect(r0.status).toBe(200);
      expect(await r0.json()).toEqual({ results: [] });

      mockFetch.mockResolvedValueOnce(
        new Response('Error', { status: 500, statusText: 'Internal Server Error' })
      );
      const r1 = await worker.fetch(makeRequest('/api/geocode?q=Perth'), {});
      expect(r1.status).toBe(502);

      mockFetch.mockRejectedValueOnce(new Error('Network down'));
      const r2 = await worker.fetch(makeRequest('/api/geocode?q=Adelaide'), {});
      expect(r2.status).toBe(500);

      const timeoutErr = new Error('Timeout');
      timeoutErr.name = 'TimeoutError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      const r3 = await worker.fetch(makeRequest('/api/geocode?q=Hobart'), {});
      expect(r3.status).toBe(504);
    });
  });
});
