import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getCurrentPosition,
  getPreciseUserLocation,
  reverseGeocodeClient,
  fetchEdgeLocation,
  guessLocationFromTimezone,
  resolveSmartLocation,
  getGeolocationPermissionState,
  isValidAustralianCoords,
  DEFAULT_AUSTRALIAN_LOCATION,
  calculateDistance,
  findNearestRadars,
  getCoordinatesFromPostcode,
  isValidAustralianPostcode,
  saveLocationPreference,
  loadLocationPreference,
  clearLocationPreference,
  UserLocation,
} from './geolocation';
import { RadarLocation } from '../types/radar';

describe('geolocation utils', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getCurrentPosition', () => {
    it('should return user position on success', async () => {
      const mockPosition = {
        coords: {
          latitude: -27.4698,
          longitude: 153.0251,
        },
      };

      (navigator.geolocation.getCurrentPosition as any) = vi.fn(
        (success: PositionCallback) => {
          success(mockPosition as GeolocationPosition);
        }
      );

      const result = await getCurrentPosition();

      expect(result).toEqual({
        lat: -27.4698,
        lng: 153.0251,
      });
    });


    it('should handle PERMISSION_DENIED error', async () => {
      const mockError = {
        code: 1, // PERMISSION_DENIED
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
        message: 'User denied geolocation',
      };

      (navigator.geolocation.getCurrentPosition as any) = vi.fn(
        (_success: PositionCallback, error: PositionErrorCallback) => {
          error(mockError as GeolocationPositionError);
        }
      );

      await expect(getCurrentPosition()).rejects.toThrow(/Location access denied/);
    });

    it('should handle POSITION_UNAVAILABLE error', async () => {
      const mockError = {
        code: 2, // POSITION_UNAVAILABLE
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
        message: 'Position unavailable',
      };

      (navigator.geolocation.getCurrentPosition as any) = vi.fn(
        (_success: PositionCallback, error: PositionErrorCallback) => {
          error(mockError as GeolocationPositionError);
        }
      );

      await expect(getCurrentPosition()).rejects.toThrow(/Location information unavailable/);
    });

    it('should handle TIMEOUT error', async () => {
      const mockError = {
        code: 3, // TIMEOUT
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
        message: 'Timeout',
      };

      (navigator.geolocation.getCurrentPosition as any) = vi.fn(
        (_success: PositionCallback, error: PositionErrorCallback) => {
          error(mockError as GeolocationPositionError);
        }
      );

      await expect(getCurrentPosition()).rejects.toThrow(/Location request timed out/);
    });

    it('should handle unknown error', async () => {
      const mockError = {
        code: 999, // Unknown
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
        message: 'Unknown error',
      };

      (navigator.geolocation.getCurrentPosition as any) = vi.fn(
        (_success: PositionCallback, error: PositionErrorCallback) => {
          error(mockError as GeolocationPositionError);
        }
      );

      await expect(getCurrentPosition()).rejects.toThrow(/Geolocation error: Unknown error/);
    });
  });

  describe('calculateDistance', () => {
    it('should calculate distance between Brisbane and Sydney', () => {
      // Brisbane: -27.4698, 153.0251
      // Sydney: -33.8688, 151.2093
      // Actual distance: ~733 km
      const distance = calculateDistance(-27.4698, 153.0251, -33.8688, 151.2093);
      expect(distance).toBeGreaterThan(700);
      expect(distance).toBeLessThan(800);
    });

    it('should calculate distance between Melbourne and Adelaide', () => {
      // Melbourne: -37.8136, 144.9631
      // Adelaide: -34.9285, 138.6007
      // Actual distance: ~654 km
      const distance = calculateDistance(-37.8136, 144.9631, -34.9285, 138.6007);
      expect(distance).toBeGreaterThan(600);
      expect(distance).toBeLessThan(700);
    });

    it('should return 0 for same location', () => {
      const distance = calculateDistance(-27.4698, 153.0251, -27.4698, 153.0251);
      expect(distance).toBe(0);
    });

    it('should return rounded kilometers', () => {
      const distance = calculateDistance(-27.4698, 153.0251, -27.4700, 153.0250);
      expect(Number.isInteger(distance)).toBe(true);
    });

    it('should handle negative and positive coordinates', () => {
      // Darwin (positive) to Hobart (negative latitude)
      const distance = calculateDistance(-12.4634, 130.8456, -42.8821, 147.3272);
      expect(distance).toBeGreaterThan(3000);
    });

    it('should calculate small distances correctly', () => {
      // Very close points (should be < 1km but rounded to 0 or 1)
      const distance = calculateDistance(-27.4698, 153.0251, -27.4699, 153.0252);
      expect(distance).toBeLessThan(1);
    });
  });

  describe('findNearestRadars', () => {
    const mockRadars: RadarLocation[] = [
      {
        id: '66',
        name: 'Brisbane',
        location: 'Marburg',
        state: 'QLD',
        baseId: '66',
        productId: 'IDR663',
        hasDoppler: true,
        lat: -27.6081,
        lng: 152.5400,
      },
      {
        id: '71',
        name: 'Sydney',
        location: 'Terrey Hills',
        state: 'NSW',
        baseId: '71',
        productId: 'IDR713',
        hasDoppler: true,
        lat: -33.7008,
        lng: 151.2100,
      },
      {
        id: '50',
        name: 'Melbourne',
        location: 'Laverton',
        state: 'VIC',
        baseId: '50',
        productId: 'IDR503',
        hasDoppler: true,
        lat: -37.8569,
        lng: 144.7553,
      },
    ];

    it('should return radars sorted by distance', () => {
      // User in Brisbane
      const result = findNearestRadars(-27.4698, 153.0251, mockRadars);

      expect(result).toHaveLength(3);
      expect(result[0].name).toBe('Brisbane');
      expect(result[1].name).toBe('Sydney');
      expect(result[2].name).toBe('Melbourne');
    });

    it('should include distance in each radar', () => {
      const result = findNearestRadars(-27.4698, 153.0251, mockRadars);

      result.forEach((radar) => {
        expect(radar).toHaveProperty('distance');
        expect(typeof radar.distance).toBe('number');
        expect(radar.distance).toBeGreaterThanOrEqual(0);
      });
    });

    it('should limit results when limit is specified', () => {
      const result = findNearestRadars(-27.4698, 153.0251, mockRadars, 2);

      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('Brisbane');
      expect(result[1].name).toBe('Sydney');
    });

    it('should handle limit greater than array length', () => {
      const result = findNearestRadars(-27.4698, 153.0251, mockRadars, 10);

      expect(result).toHaveLength(3);
    });

    it('should return all radars when limit is not specified', () => {
      const result = findNearestRadars(-27.4698, 153.0251, mockRadars);

      expect(result).toHaveLength(mockRadars.length);
    });

    it('should handle empty radar array', () => {
      const result = findNearestRadars(-27.4698, 153.0251, []);

      expect(result).toEqual([]);
    });

    it('should preserve all radar properties', () => {
      const result = findNearestRadars(-27.4698, 153.0251, mockRadars, 1);

      expect(result[0]).toMatchObject({
        id: '66',
        name: 'Brisbane',
        location: 'Marburg',
        state: 'QLD',
        productId: 'IDR663',
        lat: -27.6081,
        lng: 152.5400,
      });
    });
  });

  describe('getCoordinatesFromPostcode', () => {
    it('should return coordinates for exact postcode match', () => {
      const result = getCoordinatesFromPostcode('4000');
      expect(result).toEqual({ lat: -27.4698, lng: 153.0251 }); // Brisbane CBD
    });

    it('should return coordinates for Sydney CBD', () => {
      const result = getCoordinatesFromPostcode('2000');
      expect(result).toEqual({ lat: -33.8688, lng: 151.2093 });
    });

    it('should return coordinates for Melbourne CBD', () => {
      const result = getCoordinatesFromPostcode('3000');
      expect(result).toEqual({ lat: -37.8136, lng: 144.9631 });
    });

    it('should handle whitespace in postcode', () => {
      const result = getCoordinatesFromPostcode('  4000  ');
      expect(result).toEqual({ lat: -27.4698, lng: 153.0251 });
    });

    it('should return approximate match for unlisted postcode', () => {
      // 4001 should match 4000 (same prefix)
      const result = getCoordinatesFromPostcode('4001');
      expect(result).toEqual({ lat: -27.4698, lng: 153.0251 });
    });


    it('should return null for unknown postcode', () => {
      const result = getCoordinatesFromPostcode('9999');
      expect(result).toBeNull();
    });

    it('should return null for invalid postcode format', () => {
      const result = getCoordinatesFromPostcode('invalid');
      expect(result).toBeNull();
    });

    it('should handle postcodes from different states', () => {
      expect(getCoordinatesFromPostcode('5000')).toBeTruthy(); // SA
      expect(getCoordinatesFromPostcode('6000')).toBeTruthy(); // WA
      expect(getCoordinatesFromPostcode('7000')).toBeTruthy(); // TAS
      expect(getCoordinatesFromPostcode('0800')).toBeTruthy(); // NT
    });
  });

  describe('isValidAustralianPostcode', () => {
    it('should validate correct postcodes', () => {
      expect(isValidAustralianPostcode('2000')).toBe(true);
      expect(isValidAustralianPostcode('4000')).toBe(true);
      expect(isValidAustralianPostcode('3000')).toBe(true);
      expect(isValidAustralianPostcode('0800')).toBe(true);
    });

    it('should reject postcodes with wrong length', () => {
      expect(isValidAustralianPostcode('200')).toBe(false);
      expect(isValidAustralianPostcode('20000')).toBe(false);
      expect(isValidAustralianPostcode('20')).toBe(false);
    });

    it('should reject non-numeric postcodes', () => {
      expect(isValidAustralianPostcode('abcd')).toBe(false);
      expect(isValidAustralianPostcode('20a0')).toBe(false);
      expect(isValidAustralianPostcode('test')).toBe(false);
    });

    it('should reject empty strings', () => {
      expect(isValidAustralianPostcode('')).toBe(false);
      expect(isValidAustralianPostcode('   ')).toBe(false);
    });

    it('should handle whitespace correctly', () => {
      expect(isValidAustralianPostcode('  2000  ')).toBe(true);
      expect(isValidAustralianPostcode(' 4000 ')).toBe(true);
    });

    it('should reject special characters', () => {
      expect(isValidAustralianPostcode('20-00')).toBe(false);
      expect(isValidAustralianPostcode('2000!')).toBe(false);
    });
  });

  describe('saveLocationPreference', () => {
    it('should save location to localStorage', () => {
      const location: UserLocation = { lat: -27.4698, lng: 153.0251 };
      saveLocationPreference(location);

      const stored = localStorage.getItem('userLocation');
      expect(stored).toBeTruthy();
      expect(JSON.parse(stored!)).toEqual(location);
    });

    it('should overwrite existing location', () => {
      const location1: UserLocation = { lat: -27.4698, lng: 153.0251 };
      const location2: UserLocation = { lat: -33.8688, lng: 151.2093 };

      saveLocationPreference(location1);
      saveLocationPreference(location2);

      const stored = localStorage.getItem('userLocation');
      expect(JSON.parse(stored!)).toEqual(location2);
    });

    it('should handle localStorage errors gracefully', () => {
      // Mock localStorage.setItem to throw error
      const originalSetItem = localStorage.setItem;
      localStorage.setItem = vi.fn(() => {
        throw new Error('Storage full');
      });

      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(() => {
        saveLocationPreference({ lat: -27.4698, lng: 153.0251 });
      }).not.toThrow();

      expect(consoleSpy).toHaveBeenCalledWith(
        'Failed to save location preference:',
        expect.any(Error)
      );

      localStorage.setItem = originalSetItem;
      consoleSpy.mockRestore();
    });
  });

  describe('loadLocationPreference', () => {
    it('should load location from localStorage', () => {
      const location: UserLocation = { lat: -27.4698, lng: 153.0251 };
      localStorage.setItem('userLocation', JSON.stringify(location));

      const result = loadLocationPreference();
      expect(result).toEqual(location);
    });

    it('should return null when no location is saved', () => {
      const result = loadLocationPreference();
      expect(result).toBeNull();
    });

    it('should handle invalid JSON gracefully', () => {
      localStorage.setItem('userLocation', 'invalid json');

      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const result = loadLocationPreference();

      expect(result).toBeNull();
      expect(consoleSpy).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it('should handle localStorage errors gracefully', () => {
      const originalGetItem = localStorage.getItem;
      localStorage.getItem = vi.fn(() => {
        throw new Error('Storage error');
      });

      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const result = loadLocationPreference();

      expect(result).toBeNull();
      expect(consoleSpy).toHaveBeenCalledWith(
        'Failed to load location preference:',
        expect.any(Error)
      );

      localStorage.getItem = originalGetItem;
      consoleSpy.mockRestore();
    });
  });

  describe('clearLocationPreference', () => {
    it('should remove location from localStorage', () => {
      const location: UserLocation = { lat: -27.4698, lng: 153.0251 };
      localStorage.setItem('userLocation', JSON.stringify(location));

      clearLocationPreference();

      expect(localStorage.getItem('userLocation')).toBeNull();
    });

    it('should not throw error when nothing to clear', () => {
      expect(() => clearLocationPreference()).not.toThrow();
    });

    it('should handle localStorage errors gracefully', () => {
      const originalRemoveItem = localStorage.removeItem;
      localStorage.removeItem = vi.fn(() => {
        throw new Error('Storage error');
      });

      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(() => clearLocationPreference()).not.toThrow();
      expect(consoleSpy).toHaveBeenCalledWith(
        'Failed to clear location preference:',
        expect.any(Error)
      );

      localStorage.removeItem = originalRemoveItem;
      consoleSpy.mockRestore();
    });
  });

  describe('isValidAustralianCoords', () => {
    it('returns true for major Australian cities and territories', () => {
      expect(isValidAustralianCoords(-27.4698, 153.0251)).toBe(true); // Brisbane
      expect(isValidAustralianCoords(-33.8688, 151.2093)).toBe(true); // Sydney
      expect(isValidAustralianCoords(-31.9505, 115.8605)).toBe(true); // Perth
      expect(isValidAustralianCoords(-12.4634, 130.8456)).toBe(true); // Darwin
      expect(isValidAustralianCoords(-42.8821, 147.3272)).toBe(true); // Hobart
      expect(isValidAustralianCoords(-29.0408, 167.9547)).toBe(true); // Norfolk Island
    });

    it('returns false for coordinates outside Australia', () => {
      expect(isValidAustralianCoords(51.5074, -0.1278)).toBe(false); // London
      expect(isValidAustralianCoords(40.7128, -74.006)).toBe(false); // New York
      expect(isValidAustralianCoords(-36.8485, 174.7633)).toBe(false); // Auckland
      expect(isValidAustralianCoords(-50, 140)).toBe(false);
      expect(isValidAustralianCoords(-5, 140)).toBe(false);
    });

    it('returns false for non-finite coordinates', () => {
      expect(isValidAustralianCoords(NaN, 153)).toBe(false);
      expect(isValidAustralianCoords(-27, Infinity)).toBe(false);
    });
  });

  describe('reverseGeocodeClient', () => {
    it('extracts locality, AU state code, and postcode from BigDataCloud response', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            locality: 'Paddington',
            city: 'Brisbane',
            principalSubdivisionCode: 'AU-QLD',
            principalSubdivision: 'Queensland',
            postcode: '4064',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const result = await reverseGeocodeClient(-27.461, 152.999);
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=-27.461&longitude=152.999&localityLanguage=en',
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
      expect(result).toEqual({
        name: 'Paddington',
        state: 'QLD',
        postcode: '4064',
      });
    });

    it('falls back to city and full state name when locality/code are missing', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            locality: '',
            city: 'Sydney',
            principalSubdivision: 'New South Wales',
            postcode: '2000',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const result = await reverseGeocodeClient(-33.8688, 151.2093);
      expect(result).toEqual({
        name: 'Sydney',
        state: 'NSW',
        postcode: '2000',
      });
    });

    it('returns null when API returns non-OK status', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(null, { status: 500 })
      );

      const result = await reverseGeocodeClient(-27.4698, 153.0251);
      expect(result).toBeNull();
    });

    it('returns null on network failure without throwing', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network error'));

      const result = await reverseGeocodeClient(-27.4698, 153.0251);
      expect(result).toBeNull();
    });

    it('returns null for empty response or invalid coordinates', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({}), { status: 200 })
      );

      expect(await reverseGeocodeClient(-27.4698, 153.0251)).toBeNull();
      expect(await reverseGeocodeClient(NaN, 153.0251)).toBeNull();
    });
  });

  describe('getPreciseUserLocation', () => {
    it('combines GPS position with reverse geocoding metadata', async () => {
      (navigator.geolocation.getCurrentPosition as any) = vi.fn(
        (success: PositionCallback) => {
          success({
            coords: { latitude: -27.4698, longitude: 153.0251 },
          } as GeolocationPosition);
        }
      );

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            locality: 'Brisbane City',
            principalSubdivisionCode: 'AU-QLD',
            postcode: '4000',
          }),
          { status: 200 }
        )
      );

      const result = await getPreciseUserLocation();
      expect(result).toMatchObject({
        lat: -27.4698,
        lng: 153.0251,
        name: 'Brisbane City',
        state: 'QLD',
        postcode: '4000',
        source: 'gps',
      });
      expect(typeof result.updatedAt).toBe('number');
    });

    it('still returns GPS location when reverse geocoding fails', async () => {
      (navigator.geolocation.getCurrentPosition as any) = vi.fn(
        (success: PositionCallback) => {
          success({
            coords: { latitude: -33.8688, longitude: 151.2093 },
          } as GeolocationPosition);
        }
      );

      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Timeout'));

      const result = await getPreciseUserLocation();
      expect(result).toMatchObject({
        lat: -33.8688,
        lng: 151.2093,
        source: 'gps',
      });
      expect(result.name).toBeUndefined();
    });
  });

  describe('fetchEdgeLocation', () => {
    it('returns IP UserLocation when edge reports an Australian location', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            inAustralia: true,
            lat: -27.4698,
            lng: 153.0251,
            name: 'Brisbane',
            state: 'QLD',
            postcode: '4000',
          }),
          { status: 200 }
        )
      );

      const result = await fetchEdgeLocation();
      expect(fetchSpy).toHaveBeenCalledWith(
        'http://localhost:3001/api/location',
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
      expect(result).toMatchObject({
        lat: -27.4698,
        lng: 153.0251,
        name: 'Brisbane',
        state: 'QLD',
        postcode: '4000',
        source: 'ip',
        accuracyKm: 15,
      });
      expect(typeof result?.updatedAt).toBe('number');
    });

    it('returns null when user is outside Australia', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            inAustralia: false,
            lat: 37.7749,
            lng: -122.4194,
            name: 'San Francisco',
          }),
          { status: 200 }
        )
      );

      expect(await fetchEdgeLocation()).toBeNull();
    });

    it('returns null on invalid coordinates, non-OK HTTP, or network error', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ inAustralia: true, lat: null, lng: null }), {
          status: 200,
        })
      );
      expect(await fetchEdgeLocation()).toBeNull();

      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 503 }));
      expect(await fetchEdgeLocation()).toBeNull();

      fetchSpy.mockRejectedValueOnce(new Error('Network down'));
      expect(await fetchEdgeLocation()).toBeNull();
    });
  });

  describe('guessLocationFromTimezone', () => {
    it('maps all Australian IANA timezones and aliases accurately', () => {
      const cases: Array<[string, string, string]> = [
        ['Australia/Sydney', 'Sydney', 'NSW'],
        ['Australia/NSW', 'Sydney', 'NSW'],
        ['Australia/Canberra', 'Sydney', 'NSW'],
        ['Australia/ACT', 'Sydney', 'NSW'],
        ['Australia/Melbourne', 'Melbourne', 'VIC'],
        ['Australia/Victoria', 'Melbourne', 'VIC'],
        ['Australia/Brisbane', 'Brisbane', 'QLD'],
        ['Australia/Queensland', 'Brisbane', 'QLD'],
        ['Australia/Perth', 'Perth', 'WA'],
        ['Australia/West', 'Perth', 'WA'],
        ['Australia/Adelaide', 'Adelaide', 'SA'],
        ['Australia/South', 'Adelaide', 'SA'],
        ['Australia/Hobart', 'Hobart', 'TAS'],
        ['Australia/Tasmania', 'Hobart', 'TAS'],
        ['Australia/Currie', 'Hobart', 'TAS'],
        ['Australia/Darwin', 'Darwin', 'NT'],
        ['Australia/North', 'Darwin', 'NT'],
        ['Australia/Broken_Hill', 'Broken Hill', 'NSW'],
        ['Australia/Yancowinna', 'Broken Hill', 'NSW'],
        ['Australia/Lord_Howe', 'Lord Howe Island', 'NSW'],
        ['Australia/LHI', 'Lord Howe Island', 'NSW'],
        ['Australia/Eucla', 'Eucla', 'WA'],
        ['Australia/Lindeman', 'Airlie Beach', 'QLD'],
        ['Pacific/Norfolk', 'Norfolk Island', 'OTHER'],
      ];

      for (const [tz, expectedName, expectedState] of cases) {
        const result = guessLocationFromTimezone(tz);
        expect(result).not.toBeNull();
        expect(result).toMatchObject({
          name: expectedName,
          state: expectedState,
          source: 'timezone',
          accuracyKm: 50,
        });
        expect(typeof result?.updatedAt).toBe('number');
      }
    });

    it('returns null for non-Australian timezones', () => {
      expect(guessLocationFromTimezone('America/New_York')).toBeNull();
      expect(guessLocationFromTimezone('Europe/London')).toBeNull();
      expect(guessLocationFromTimezone('UTC')).toBeNull();
    });

    it('uses Intl browser timezone when no argument is provided', () => {
      const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
        timeZone: 'Australia/Perth',
      } as Intl.ResolvedDateTimeFormatOptions);

      const result = guessLocationFromTimezone();
      expect(result).toMatchObject({
        name: 'Perth',
        state: 'WA',
        source: 'timezone',
      });

      spy.mockRestore();
    });
  });

  describe('resolveSmartLocation', () => {
    it('prefers edge IP geolocation when available', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            inAustralia: true,
            lat: -37.8136,
            lng: 144.9631,
            name: 'Melbourne',
            state: 'VIC',
          }),
          { status: 200 }
        )
      );

      const result = await resolveSmartLocation();
      expect(result).toMatchObject({
        name: 'Melbourne',
        state: 'VIC',
        source: 'ip',
      });
    });

    it('falls back to Australian timezone when edge location returns null', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ inAustralia: false }), { status: 200 })
      );

      const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
        timeZone: 'Australia/Brisbane',
      } as Intl.ResolvedDateTimeFormatOptions);

      const result = await resolveSmartLocation();
      expect(result).toMatchObject({
        name: 'Brisbane',
        state: 'QLD',
        source: 'timezone',
      });

      spy.mockRestore();
    });

    it('falls back to DEFAULT_AUSTRALIAN_LOCATION when edge and timezone both fail', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Offline'));

      const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
        timeZone: 'America/Los_Angeles',
      } as Intl.ResolvedDateTimeFormatOptions);

      const result = await resolveSmartLocation();
      expect(result).toEqual(DEFAULT_AUSTRALIAN_LOCATION);
      expect(result.source).toBe('default');

      spy.mockRestore();
    });
  });

  describe('getGeolocationPermissionState', () => {
    it('returns the reported permission state when Permissions API is supported', async () => {
      const originalPermissions = navigator.permissions;
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: {
          query: vi.fn().mockResolvedValue({ state: 'granted' }),
        },
      });

      expect(await getGeolocationPermissionState()).toBe('granted');

      (navigator.permissions.query as any).mockResolvedValueOnce({ state: 'denied' });
      expect(await getGeolocationPermissionState()).toBe('denied');

      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: originalPermissions,
      });
    });

    it('falls back to prompt when Permissions API throws or is missing', async () => {
      const originalPermissions = navigator.permissions;
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: {
          query: vi.fn().mockRejectedValue(new Error('Unsupported')),
        },
      });

      expect(await getGeolocationPermissionState()).toBe('prompt');

      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: undefined,
      });
      expect(await getGeolocationPermissionState()).toBe('prompt');

      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: originalPermissions,
      });
    });

    it('returns unsupported when navigator.geolocation is unavailable', async () => {
      const originalGeolocation = navigator.geolocation;
      (navigator as any).geolocation = undefined;

      expect(await getGeolocationPermissionState()).toBe('unsupported');

      (navigator as any).geolocation = originalGeolocation;
    });
  });
});
