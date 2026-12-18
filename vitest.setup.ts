// Polyfill standard ECMAScript Set methods for older Node environments (e.g. Node < 22)
if (typeof (Set.prototype as any).intersection !== 'function') {
  (Set.prototype as any).intersection = function <T>(this: Set<T>, other: Iterable<T>): Set<T> {
    const otherSet = other instanceof Set ? other : new Set(other);
    const result = new Set<T>();
    for (const elem of this) {
      if (otherSet.has(elem)) {
        result.add(elem);
      }
    }
    return result;
  };
}

if (typeof (Set.prototype as any).difference !== 'function') {
  (Set.prototype as any).difference = function <T>(this: Set<T>, other: Iterable<T>): Set<T> {
    const otherSet = other instanceof Set ? other : new Set(other);
    const result = new Set<T>();
    for (const elem of this) {
      if (!otherSet.has(elem)) {
        result.add(elem);
      }
    }
    return result;
  };
}

if (typeof (Set.prototype as any).union !== 'function') {
  (Set.prototype as any).union = function <T>(this: Set<T>, other: Iterable<T>): Set<T> {
    const result = new Set<T>(this);
    for (const elem of other) {
      result.add(elem);
    }
    return result;
  };
}

if (typeof (Set.prototype as any).isDisjointFrom !== 'function') {
  (Set.prototype as any).isDisjointFrom = function <T>(this: Set<T>, other: Iterable<T>): boolean {
    const otherSet = other instanceof Set ? other : new Set(other);
    for (const elem of this) {
      if (otherSet.has(elem)) return false;
    }
    return true;
  };
}

if (typeof (Set.prototype as any).isSubsetOf !== 'function') {
  (Set.prototype as any).isSubsetOf = function <T>(this: Set<T>, other: Iterable<T>): boolean {
    const otherSet = other instanceof Set ? other : new Set(other);
    if (this.size > (otherSet instanceof Set ? otherSet.size : Infinity)) return false;
    for (const elem of this) {
      if (!otherSet.has(elem)) return false;
    }
    return true;
  };
}

if (typeof (Set.prototype as any).isSupersetOf !== 'function') {
  (Set.prototype as any).isSupersetOf = function <T>(this: Set<T>, other: Iterable<T>): boolean {
    const otherSet = other instanceof Set ? other : new Set(other);
    for (const elem of otherSet) {
      if (!this.has(elem)) return false;
    }
    return true;
  };
}

if (typeof (Set.prototype as any).symmetricDifference !== 'function') {
  (Set.prototype as any).symmetricDifference = function <T>(this: Set<T>, other: Iterable<T>): Set<T> {
    const otherSet = other instanceof Set ? other : new Set(other);
    const result = new Set<T>(this);
    for (const elem of otherSet) {
      if (result.has(elem)) {
        result.delete(elem);
      } else {
        result.add(elem);
      }
    }
    return result;
  };
}

import '@testing-library/jest-dom';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { cleanup } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

// Mock API handlers
const handlers = [
  // Mock backend radar API
  http.get('http://localhost:3001/api/radar/:productId', ({ params }) => {
    const { productId } = params;
    return HttpResponse.json({
      productId,
      images: [
        {
          url: `/radar/${productId}.T.202512040100.png`,
          timestamp: '202512040100',
        },
        {
          url: `/radar/${productId}.T.202512040106.png`,
          timestamp: '202512040106',
        },
      ],
    });
  }),

  // Mock backend weather API
  http.get('http://localhost:3001/api/weather', ({ request }) => {
    const url = new URL(request.url);
    const lat = parseFloat(url.searchParams.get('lat') || '-27.4698');
    const lng = parseFloat(url.searchParams.get('lng') || '153.0251');
    const name = url.searchParams.get('name') || 'Brisbane';
    const state = url.searchParams.get('state') || 'QLD';
    return HttpResponse.json({
      location: {
        name,
        state,
        geohash: `${lat.toFixed(2)},${lng.toFixed(2)}`,
        lat,
        lng,
      },
      observations: {
        temp: 25,
        temp_feels_like: 26,
        humidity: 65,
        rain_since_9am: 0,
        wind: {
          speed_kilometre: 15,
          speed_knot: 8,
          direction: 'NE',
        },
        icon_descriptor: 'partly_cloudy',
        short_text: 'Partly cloudy',
        station: { name: 'Open-Meteo' },
      },
      forecast: {
        today: {
          date: '2026-12-18',
          temp_max: 30,
          temp_min: 19,
          short_text: 'Partly cloudy',
          icon_descriptor: 'partly_cloudy',
          rain: { chance: 20, amount: { max: 0.4, units: 'mm' } },
          uv: { max_index: 8, category: 'Very High' },
          astronomical: {
            sunrise_time: '2026-12-18T04:48',
            sunset_time: '2026-12-18T18:40',
          },
        },
        daily: [
          {
            date: '2026-12-18',
            temp_max: 30,
            temp_min: 19,
            short_text: 'Partly cloudy',
            icon_descriptor: 'partly_cloudy',
            rain: { chance: 20, amount: { max: 0.4, units: 'mm' } },
            uv: { max_index: 8, category: 'Very High' },
            astronomical: {
              sunrise_time: '2026-12-18T04:48',
              sunset_time: '2026-12-18T18:40',
            },
          },
        ],
      },
      source: 'open-meteo',
      timezone: 'Australia/Brisbane',
    });
  }),

  // Mock backend edge IP location API
  http.get('http://localhost:3001/api/location', () => {
    return HttpResponse.json({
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
  }),

  // Mock backend geocode search API
  http.get('http://localhost:3001/api/geocode', () => {
    return HttpResponse.json({
      results: [
        {
          name: 'Brisbane',
          state: 'QLD',
          postcode: '4000',
          lat: -27.4698,
          lng: 153.0251,
        },
      ],
    });
  }),

  // Mock BigDataCloud client reverse geocoding
  http.get('https://api.bigdatacloud.net/data/reverse-geocode-client', () => {
    return HttpResponse.json({
      locality: 'Brisbane',
      city: 'Brisbane',
      principalSubdivision: 'Queensland',
      principalSubdivisionCode: 'AU-QLD',
      postcode: '4000',
      countryCode: 'AU',
    });
  }),

  // Mock BoM radar images
  http.get('https://reg.bom.gov.au/radar/:image', () => {
    return new HttpResponse(null, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
      },
    });
  }),

  // Mock BoM radar transparencies
  http.get('https://reg.bom.gov.au/products/radar_transparencies/:image', () => {
    return new HttpResponse(null, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
      },
    });
  }),
];

// Setup MSW server
const server = setupServer(...handlers);

// Start server before all tests
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'warn' });
});

// Reset handlers after each test
afterEach(() => {
  server.resetHandlers();
  cleanup();
});

// Close server after all tests
afterAll(() => {
  server.close();
});

// Mock matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};

  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
});

// Mock geolocation
const mockGeolocation = {
  getCurrentPosition: vi.fn(),
  watchPosition: vi.fn(),
  clearWatch: vi.fn(),
};

Object.defineProperty(global.navigator, 'geolocation', {
  value: mockGeolocation,
  writable: true,
});

export { server, handlers };
