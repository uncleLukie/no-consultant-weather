import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Routes, Route, useParams, useNavigate } from 'react-router-dom';
import { RadarViewer } from './components/RadarViewer';
import RadarControlBar from './components/RadarControlBar';
import WeatherInfo from './components/WeatherInfo';
import RainLegend from './components/RainLegend';
import SettingsModal from './components/SettingsModal';
import LocationSearchModal from './components/LocationSearchModal';
import LocationPromptBanner from './components/LocationPromptBanner';
import { IOSInstallPrompt } from './components/IOSInstallPrompt';
import { radarLocations } from './data/radarLocations';
import {
  RadarLocation,
  WeatherData,
  RadarRange,
  RadarOverlays,
  RadarMode,
  UserLocation,
} from './types/radar';
import {
  getPreciseUserLocation,
  resolveSmartLocation,
  getGeolocationPermissionState,
  findNearestRadars,
  calculateDistance,
  loadLocationPreference,
  saveLocationPreference,
  RadarWithDistance,
} from './utils/geolocation';
import { fetchWeatherData } from './utils/weatherApi';
import { useThemeColor } from './hooks/useThemeColor';

const ESTIMATED_LOCATION_STALE_MS = 30 * 60 * 1000; // 30 minutes
const WEATHER_REFRESH_MS = 10 * 60 * 1000; // 10 minutes
const DISTANT_RADAR_KM = 80;

function formatLocationLabel(loc: UserLocation | null): string | undefined {
  if (!loc?.name) return undefined;
  return loc.state ? `${loc.name}, ${loc.state}` : loc.name;
}

function isPreciseSource(source?: UserLocation['source']): boolean {
  return source === 'gps' || source === 'manual';
}

function RadarApp() {
  const params = useParams<{ radarId?: string; range?: string; mode?: string }>();
  const navigate = useNavigate();

  const [selectedRadar, setSelectedRadar] = useState<RadarLocation | null>(() => {
    // First check URL params
    if (params.radarId) {
      const radar = radarLocations.find((r) => r.productId === params.radarId);
      if (radar) return radar;
    }
    // Then check localStorage
    const savedRadarId = localStorage.getItem('selectedRadar');
    if (savedRadarId) {
      const radar = radarLocations.find((r) => r.productId === savedRadarId);
      if (radar) return radar;
    }
    return null;
  });

  const [userLocation, setUserLocation] = useState<UserLocation | null>(() =>
    loadLocationPreference()
  );
  const [isLoadingLocation, setIsLoadingLocation] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isLocationSearchOpen, setIsLocationSearchOpen] = useState(false);
  const [isLocationPromptDismissed, setIsLocationPromptDismissed] = useState(() => {
    return localStorage.getItem('locationPromptDismissed') === 'true';
  });
  const [weatherTarget, setWeatherTarget] = useState<'user' | 'radar'>('user');
  const [weatherRetryToken, setWeatherRetryToken] = useState(0);

  // Track if user explicitly chose a location during this session so async smart fallback doesn't overwrite it
  const userChoseLocationRef = useRef(false);

  const [radarError, setRadarError] = useState<string | null>(null);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedDarkMode = localStorage.getItem('darkMode');
    if (savedDarkMode !== null) {
      return savedDarkMode === 'true';
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isInstallPromptOpen, setIsInstallPromptOpen] = useState(false);

  // Listen for custom event to open install prompt
  useEffect(() => {
    const handleOpenPrompt = () => setIsInstallPromptOpen(true);
    window.addEventListener('openInstallPrompt', handleOpenPrompt);
    return () => window.removeEventListener('openInstallPrompt', handleOpenPrompt);
  }, []);

  // Update browser theme color to match dark mode
  useThemeColor(isDarkMode);

  // Radar settings state
  const [selectedRange, setSelectedRange] = useState<RadarRange>(() => {
    if (params.range && ['64', '128', '256', '512'].includes(params.range)) {
      return params.range as RadarRange;
    }
    const savedRange = localStorage.getItem('radarRange');
    if (savedRange && ['64', '128', '256', '512'].includes(savedRange)) {
      return savedRange as RadarRange;
    }
    return '128';
  });

  const [overlays, setOverlays] = useState<RadarOverlays>(() => {
    const defaultOverlays: RadarOverlays = {
      background: true,
      topography: true,
      catchments: true,
      range: true,
      locations: true,
      legend: true,
      userLocation: true,
    };
    const savedOverlays = localStorage.getItem('radarOverlays');
    if (savedOverlays) {
      try {
        return { ...defaultOverlays, ...JSON.parse(savedOverlays) };
      } catch (e) {
        console.error('Failed to parse saved overlays:', e);
      }
    }
    return defaultOverlays;
  });

  // Radar mode state (rain vs doppler)
  const [radarMode, setRadarMode] = useState<RadarMode>(() => {
    if (params.mode && (params.mode === 'doppler' || params.mode === 'rain')) {
      return params.mode as RadarMode;
    }
    const savedMode = localStorage.getItem('radarMode');
    return (savedMode === 'doppler' ? 'doppler' : 'rain') as RadarMode;
  });

  // Weather data state
  const [weatherData, setWeatherData] = useState<WeatherData | null>(null);
  const [isLoadingWeather, setIsLoadingWeather] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  // Save selected radar when it changes AND update URL
  useEffect(() => {
    if (selectedRadar) {
      localStorage.setItem('selectedRadar', selectedRadar.productId);
      const newPath = `/radar/${selectedRadar.productId}/${selectedRange}/${radarMode}`;
      navigate(newPath, { replace: true });
    }
  }, [selectedRadar, selectedRange, radarMode, navigate]);

  // Save dark mode preference
  useEffect(() => {
    localStorage.setItem('darkMode', isDarkMode.toString());
  }, [isDarkMode]);

  // Save radar settings
  useEffect(() => {
    localStorage.setItem('radarRange', selectedRange);
  }, [selectedRange]);

  useEffect(() => {
    localStorage.setItem('radarOverlays', JSON.stringify(overlays));
  }, [overlays]);

  useEffect(() => {
    localStorage.setItem('radarMode', radarMode);
  }, [radarMode]);

  // Auto-switch to rain mode if selected radar doesn't support doppler
  useEffect(() => {
    if (selectedRadar && radarMode === 'doppler' && !selectedRadar.hasDoppler) {
      setRadarMode('rain');
    }
  }, [selectedRadar, radarMode]);

  // Smart location initialization waterfall:
  // 1. If GPS permission is already granted (and user didn't pick a manual suburb), silently refresh GPS
  // 2. Otherwise if no saved location or saved estimated location is stale, use Cloudflare Edge IP geo -> Timezone -> AU default
  // 3. Auto-select nearest radar when no URL radarId and no saved radar exists
  useEffect(() => {
    let cancelled = false;

    const initializeLocation = async () => {
      const saved = loadLocationPreference();
      const hasExplicitRadar = Boolean(params.radarId || localStorage.getItem('selectedRadar'));

      const selectNearestIfNeeded = (loc: UserLocation) => {
        if (hasExplicitRadar) return;
        const nearest = findNearestRadars(loc.lat, loc.lng, radarLocations, 1);
        setSelectedRadar((prev) => prev ?? nearest[0] ?? radarLocations[0]);
      };

      // If we already have a saved location, select nearest radar immediately while refreshing in background
      if (saved) {
        selectNearestIfNeeded(saved);
      }

      // 1. Silent GPS refresh if permission was already granted and user isn't pinned to a manual suburb
      if (saved?.source !== 'manual') {
        const permState = await getGeolocationPermissionState();
        if (cancelled || userChoseLocationRef.current) return;

        if (permState === 'granted') {
          try {
            const gpsLoc = await getPreciseUserLocation();
            if (cancelled || userChoseLocationRef.current) return;
            setUserLocation(gpsLoc);
            saveLocationPreference(gpsLoc);
            selectNearestIfNeeded(gpsLoc);
            return;
          } catch {
            // Fall through to smart fallback below
          }
        }
      }

      // 2. If we already have a precise location (manual or fresh gps), we're done
      if (saved && isPreciseSource(saved.source)) {
        return;
      }

      // 3. Refresh estimated location if missing or stale (or legacy saved object missing name/source)
      const isStale =
        !saved ||
        !saved.source ||
        !saved.name ||
        !saved.updatedAt ||
        Date.now() - saved.updatedAt > ESTIMATED_LOCATION_STALE_MS;

      if (!isStale) {
        return;
      }

      try {
        const smartLoc = await resolveSmartLocation();
        if (cancelled || userChoseLocationRef.current) return;
        setUserLocation(smartLoc);
        saveLocationPreference(smartLoc);
        selectNearestIfNeeded(smartLoc);
      } catch {
        if (cancelled) return;
        if (!hasExplicitRadar) {
          setSelectedRadar((prev) => prev ?? radarLocations[0]);
        }
      }
    };

    initializeLocation();

    return () => {
      cancelled = true;
    };
  }, [params.radarId]);

  // Calculate nearest radars to user location
  const nearestRadars: RadarWithDistance[] = useMemo(() => {
    if (!userLocation) return [];
    return findNearestRadars(userLocation.lat, userLocation.lng, radarLocations, 5);
  }, [userLocation]);

  // Calculate radars nearest to current radar location
  const nearestToRadar: RadarWithDistance[] = useMemo(() => {
    if (!selectedRadar) return [];
    return findNearestRadars(selectedRadar.lat, selectedRadar.lng, radarLocations, 5).filter(
      (radar) => radar.productId !== selectedRadar.productId
    );
  }, [selectedRadar]);

  // Distance between user and selected radar (used to decide whether to show weather target toggle)
  const distanceToSelectedRadar = useMemo(() => {
    if (!userLocation || !selectedRadar) return null;
    return calculateDistance(
      userLocation.lat,
      userLocation.lng,
      selectedRadar.lat,
      selectedRadar.lng
    );
  }, [userLocation, selectedRadar]);

  const isFarFromRadar =
    distanceToSelectedRadar !== null && distanceToSelectedRadar > DISTANT_RADAR_KM;

  // Reset weather target to user's location when they return to a nearby radar
  useEffect(() => {
    if (!isFarFromRadar && weatherTarget === 'radar' && userLocation) {
      setWeatherTarget('user');
    }
  }, [isFarFromRadar, weatherTarget, userLocation]);

  // Resolve active coordinates for localized weather (decoupled from radar tower!)
  const activeWeatherCoords = useMemo(() => {
    if (weatherTarget === 'user' && userLocation) {
      return {
        lat: userLocation.lat,
        lng: userLocation.lng,
        name: userLocation.name,
        state: userLocation.state,
        source: userLocation.source,
      };
    }
    if (selectedRadar) {
      return {
        lat: selectedRadar.lat,
        lng: selectedRadar.lng,
        name: selectedRadar.name,
        state: selectedRadar.state,
        source: undefined,
      };
    }
    return null;
  }, [weatherTarget, userLocation, selectedRadar]);

  // Fetch localized weather data + auto-refresh every 10 minutes
  useEffect(() => {
    if (!activeWeatherCoords) return;

    const controller = new AbortController();

    const loadWeatherData = async (isBackgroundRefresh = false) => {
      if (!isBackgroundRefresh) {
        setIsLoadingWeather(true);
      }
      setWeatherError(null);

      try {
        const data = await fetchWeatherData(activeWeatherCoords.lat, activeWeatherCoords.lng, {
          name: activeWeatherCoords.name,
          state: activeWeatherCoords.state,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setWeatherData(data);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error('Failed to fetch weather data:', error);
        setWeatherError(error instanceof Error ? error.message : 'Failed to load weather data');
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingWeather(false);
        }
      }
    };

    loadWeatherData(false);

    const interval = setInterval(() => {
      loadWeatherData(true);
    }, WEATHER_REFRESH_MS);

    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [
    activeWeatherCoords?.lat,
    activeWeatherCoords?.lng,
    activeWeatherCoords?.name,
    activeWeatherCoords?.state,
    weatherRetryToken,
  ]);

  // Organize radars by state for dropdown
  const radarsByState = useMemo(() => {
    const states = ['NSW', 'ACT', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'NT', 'OTHER'];
    return states
      .map((state) => ({
        state,
        radars: radarLocations.filter((r) => r.state === state),
      }))
      .filter((group) => group.radars.length > 0);
  }, []);

  // Handle radar error
  const handleRadarError = useCallback((error: string | null) => {
    setRadarError(error);
  }, []);

  // Handle browser GPS geolocation request
  const handleUseLocation = useCallback(async () => {
    setIsLoadingLocation(true);
    setGpsError(null);

    try {
      const position = await getPreciseUserLocation();
      userChoseLocationRef.current = true;
      setUserLocation(position);
      saveLocationPreference(position);
      setWeatherTarget('user');
      setIsLocationSearchOpen(false);

      // Auto-select nearest radar
      const nearest = findNearestRadars(position.lat, position.lng, radarLocations, 1);
      if (nearest.length > 0) {
        setSelectedRadar(nearest[0]);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to determine your precise location.';
      setGpsError(message);
      console.error('Geolocation error:', error);
    } finally {
      setIsLoadingLocation(false);
    }
  }, []);

  // Handle manual suburb/postcode selection
  const handleSelectManualLocation = useCallback((location: UserLocation) => {
    userChoseLocationRef.current = true;
    setUserLocation(location);
    saveLocationPreference(location);
    setGpsError(null);
    setWeatherTarget('user');
    setIsLocationSearchOpen(false);

    const nearest = findNearestRadars(location.lat, location.lng, radarLocations, 1);
    if (nearest.length > 0) {
      setSelectedRadar(nearest[0]);
    }
  }, []);

  const handleDismissLocationPrompt = useCallback(() => {
    setIsLocationPromptDismissed(true);
    localStorage.setItem('locationPromptDismissed', 'true');
  }, []);

  const handleRetryWeather = useCallback(() => {
    setWeatherRetryToken((n) => n + 1);
  }, []);

  // When user clicks off-map location pill on the radar: snap to nearest radar or widen range
  const handleCenterOnUser = useCallback(() => {
    if (!userLocation) return;
    const nearest = findNearestRadars(userLocation.lat, userLocation.lng, radarLocations, 1)[0];
    if (!nearest) return;

    if (!selectedRadar || selectedRadar.productId !== nearest.productId) {
      setSelectedRadar(nearest);
      setWeatherTarget('user');
      // Pick a range that comfortably includes the user
      if (nearest.distance <= 55) setSelectedRange('64');
      else if (nearest.distance <= 115) setSelectedRange('128');
      else if (nearest.distance <= 235) setSelectedRange('256');
      else setSelectedRange('512');
      return;
    }

    // Already on nearest radar — widen range to bring pin into view
    if (radarMode === 'doppler') {
      setRadarMode('rain');
    }
    const dist = nearest.distance;
    if (dist <= 115 && selectedRange === '64') setSelectedRange('128');
    else if (dist <= 235 && (selectedRange === '64' || selectedRange === '128'))
      setSelectedRange('256');
    else setSelectedRange('512');
  }, [userLocation, selectedRadar, selectedRange, radarMode]);

  // Manual fallback to next nearest radar
  const handleTryNextNearest = () => {
    if (!userLocation || !selectedRadar) return;

    const closest = findNearestRadars(userLocation.lat, userLocation.lng, radarLocations, 10);
    const nextRadar = closest.find((radar) => radar.productId !== selectedRadar.productId);

    if (nextRadar) {
      setSelectedRadar(nextRadar);
      setRadarError(null);
    }
  };

  const showLocationPrompt =
    Boolean(userLocation) &&
    !isPreciseSource(userLocation?.source) &&
    !isLocationPromptDismissed;

  const estimatedLocationLabel = formatLocationLabel(userLocation);

  const weatherProps = {
    weatherData,
    loading: isLoadingWeather,
    error: weatherError,
    isDarkMode,
    locationSource: activeWeatherCoords?.source,
    onRetry: handleRetryWeather,
    onChangeLocation: () => setIsLocationSearchOpen(true),
    onUseMyLocation: handleUseLocation,
    weatherTarget,
    onWeatherTargetChange: setWeatherTarget,
    userLocationLabel: userLocation?.name || 'Your location',
    radarLocationLabel: selectedRadar?.name || 'Radar area',
    showTargetToggle: Boolean(userLocation && selectedRadar && isFarFromRadar),
  };

  return (
    <div className={`h-screen flex flex-col ${isDarkMode ? 'bg-gray-900' : 'bg-gray-50'}`}>
      {/* Center-Aligned Header */}
      <header
        className={`shadow-sm border-b ${
          isDarkMode ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-200'
        }`}
      >
        <div className="w-full px-2 py-1.5 sm:px-4 sm:py-2">
          <div className="flex items-center justify-between gap-2 sm:gap-4 max-w-[100vw] overflow-hidden">
            {/* Left: Title */}
            <h1
              className={`flex items-center gap-2 text-base md:text-lg font-bold whitespace-nowrap ${
                isDarkMode ? 'text-white' : 'text-gray-900'
              }`}
            >
              <img src="/thunder.png" alt="Thunder icon" className="w-5 h-5 md:w-6 md:h-6" />
              <span className="font-sans min-[450px]:hidden text-sm">NCW</span>
              <span className="font-sans hidden min-[450px]:inline text-base">
                No-Consultant Weather
              </span>
            </h1>

            {/* Center: Radar Selector + Location Controls */}
            <div className="flex-1 flex items-center justify-center gap-1.5 sm:gap-2 max-w-xl min-w-0">
              <select
                id="radar-select"
                aria-label="Select radar site"
                value={selectedRadar?.productId || ''}
                onChange={(e) => {
                  const radar = radarLocations.find((r) => r.productId === e.target.value);
                  if (radar) setSelectedRadar(radar);
                }}
                className={`flex-1 min-w-0 px-2 py-1 text-xs md:text-sm border focus:outline-none focus:ring-2 focus:ring-blue-500 rounded-md ${
                  isDarkMode
                    ? 'bg-gray-700 border-gray-600 text-white'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              >
                <option value="" disabled>
                  Select radar...
                </option>
                {nearestRadars.length > 0 && (
                  <optgroup label="📍 Nearest">
                    {nearestRadars.map((radar) => (
                      <option key={`nearest-${radar.productId}`} value={radar.productId}>
                        {radar.name} ({radar.location}) - {radar.distance} km
                      </option>
                    ))}
                  </optgroup>
                )}
                {radarsByState.map(({ state, radars }) => (
                  <optgroup key={state} label={state}>
                    {radars.map((radar) => (
                      <option key={radar.productId} value={radar.productId}>
                        {radar.name} ({radar.location})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setIsLocationSearchOpen(true)}
                className={`px-2 py-1 text-xs md:text-sm rounded border transition whitespace-nowrap flex items-center gap-1 ${
                  isDarkMode
                    ? 'bg-gray-700 border-gray-600 text-gray-200 hover:bg-gray-600'
                    : 'bg-gray-100 border-gray-300 text-gray-800 hover:bg-gray-200'
                }`}
                aria-label="Search Australian suburb or postcode"
                title={
                  userLocation?.name
                    ? `Your location: ${formatLocationLabel(userLocation)} — click to change`
                    : 'Set your suburb or postcode'
                }
              >
                <span aria-hidden="true">🔍</span>
                <span className="hidden md:inline max-w-[110px] truncate">
                  {userLocation?.name || 'Suburb'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleUseLocation}
                disabled={isLoadingLocation}
                className="px-2 py-1 text-xs md:text-sm bg-blue-600 text-white rounded hover:bg-blue-700 transition disabled:bg-gray-400 disabled:cursor-not-allowed whitespace-nowrap flex items-center gap-1"
                aria-label="Use my exact GPS location"
                title="Use my exact GPS location"
              >
                {isLoadingLocation ? '...' : '📍'}
              </button>
            </div>

            {/* Right: Social & Settings */}
            <div className="flex items-center gap-1 md:gap-3 shrink-0">
              <a
                href="https://github.com/uncleLukie/no-consultant-weather"
                target="_blank"
                rel="noopener noreferrer"
                className={`p-1 rounded hover:bg-opacity-80 transition ${
                  isDarkMode
                    ? 'text-gray-300 hover:bg-gray-700'
                    : 'text-gray-600 hover:bg-gray-200'
                }`}
                aria-label="GitHub Repository"
                title="GitHub"
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                  <path
                    fillRule="evenodd"
                    d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                    clipRule="evenodd"
                  />
                </svg>
              </a>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className={`p-1.5 rounded-lg transition hover:bg-opacity-10 ${
                  isDarkMode ? 'hover:bg-white text-gray-300' : 'hover:bg-gray-900 text-gray-700'
                }`}
                aria-label="Open settings"
                title="Settings"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-4 h-4 md:w-5 md:h-5"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M12 1v6m0 6v6m9-9h-6M7 12H1m15.36 7.36l-4.24-4.24m0-6.36l4.24-4.24M8.64 16.36l-4.24 4.24m0-16.72l4.24 4.24" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Non-intrusive Location Precision Prompt (only shown for estimated IP/timezone locations) */}
      {showLocationPrompt && (
        <LocationPromptBanner
          estimatedLocationName={estimatedLocationLabel}
          isDarkMode={isDarkMode}
          isLoadingGps={isLoadingLocation}
          gpsError={gpsError}
          onAllowLocation={handleUseLocation}
          onOpenSearch={() => setIsLocationSearchOpen(true)}
          onDismiss={handleDismissLocationPrompt}
        />
      )}

      {/* Compact GPS error toast if user clicked header 📍 while prompt is hidden */}
      {gpsError && !showLocationPrompt && !isLocationSearchOpen && (
        <div
          role="alert"
          className={`border-b px-3 py-1.5 text-xs flex items-center justify-between gap-2 ${
            isDarkMode
              ? 'bg-amber-950/60 border-amber-800 text-amber-200'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span className="truncate">{gpsError}</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setGpsError(null);
                setIsLocationSearchOpen(true);
              }}
              className="underline font-medium"
            >
              Search Suburb
            </button>
            <button
              type="button"
              onClick={() => setGpsError(null)}
              aria-label="Dismiss location error"
              className="px-1"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Main Content - Responsive Layout */}
      <main className="flex-1 overflow-hidden flex flex-col">
        <div className="flex-1 overflow-hidden flex flex-col w-full px-1 md:px-2">
          {/* Weather Banner - Mobile/Tablet Only */}
          <div className="lg:hidden">
            <WeatherInfo {...weatherProps} />
          </div>

          {/* 3-Column Layout for Desktop, Single Column for Mobile/Tablet */}
          <div className="flex-1 min-h-0 flex flex-row gap-2">
            {/* Left Sidebar - Weather + Legend (Desktop Only) */}
            <aside className="hidden lg:flex flex-col gap-2 w-64 xl:w-72 overflow-y-auto shrink-0 py-2">
              <WeatherInfo {...weatherProps} />
              <div className="mt-auto">
                <RainLegend isDarkMode={isDarkMode} inline={false} />
              </div>
            </aside>

            {/* Center - Radar Viewer */}
            <div className="flex-1 min-w-0 flex flex-col py-1">
              {/* Error Banner */}
              {radarError && selectedRadar && (
                <div
                  className={`mb-2 p-2 rounded-lg border text-sm ${
                    isDarkMode
                      ? 'bg-red-900/20 border-red-800 text-red-200'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  <div className="flex flex-col gap-2">
                    <p className="font-medium">{radarError}</p>
                    <div className="flex flex-wrap gap-2">
                      {userLocation && (
                        <button
                          onClick={handleTryNextNearest}
                          className="px-2 py-1 bg-orange-600 text-white rounded text-xs"
                        >
                          🔄 Next Nearest to You
                        </button>
                      )}
                      {nearestToRadar[0] && (
                        <button
                          onClick={() => {
                            setSelectedRadar(nearestToRadar[0]);
                            setRadarError(null);
                          }}
                          className="px-2 py-1 bg-purple-600 text-white rounded text-xs"
                        >
                          🎯 Next Nearest to {selectedRadar.name}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Range Buttons (Above radar on smaller screens) */}
              <div className="xl:hidden w-full mb-1">
                {selectedRadar && (
                  <RadarControlBar
                    currentRange={selectedRange}
                    onRangeChange={setSelectedRange}
                    currentMode={radarMode}
                    onModeChange={setRadarMode}
                    hasDoppler={selectedRadar.hasDoppler}
                    isDarkMode={isDarkMode}
                    orientation="horizontal"
                  />
                )}
              </div>

              <div className="flex-1 min-h-0">
                {selectedRadar ? (
                  <RadarViewer
                    key={selectedRadar.baseId}
                    baseId={selectedRadar.baseId}
                    radarLat={selectedRadar.lat}
                    radarLng={selectedRadar.lng}
                    radarName={selectedRadar.name}
                    userLocation={userLocation}
                    onRequestCenterOnUser={handleCenterOnUser}
                    isDarkMode={isDarkMode}
                    selectedRange={selectedRange}
                    currentMode={radarMode}
                    dopplerProductId={selectedRadar.dopplerProductId}
                    overlays={overlays}
                    onError={handleRadarError}
                  />
                ) : (
                  <div className="flex items-center justify-center h-full">
                    <div
                      className={`text-xl ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}
                    >
                      Detecting your location...
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right Sidebar - Controls (Extra Large Screens Only) */}
            {selectedRadar && (
              <aside className="hidden xl:flex flex-col gap-2 w-32 shrink-0 py-2">
                <RadarControlBar
                  currentRange={selectedRange}
                  onRangeChange={setSelectedRange}
                  currentMode={radarMode}
                  onModeChange={setRadarMode}
                  hasDoppler={selectedRadar.hasDoppler}
                  isDarkMode={isDarkMode}
                  orientation="vertical"
                />
              </aside>
            )}
          </div>
        </div>
      </main>

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        overlays={overlays}
        onOverlaysChange={setOverlays}
        isDarkMode={isDarkMode}
        onDarkModeChange={setIsDarkMode}
      />

      {/* Suburb / Postcode Location Search Modal */}
      <LocationSearchModal
        isOpen={isLocationSearchOpen}
        onClose={() => setIsLocationSearchOpen(false)}
        onSelectLocation={handleSelectManualLocation}
        onUseGps={handleUseLocation}
        isLoadingGps={isLoadingLocation}
        gpsError={gpsError}
        currentLocation={userLocation}
        isDarkMode={isDarkMode}
      />

      <IOSInstallPrompt
        isDarkMode={isDarkMode}
        isOpen={isInstallPromptOpen}
        onClose={() => setIsInstallPromptOpen(false)}
      />
    </div>
  );
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<RadarApp />} />
      <Route path="/radar/:radarId" element={<RadarApp />} />
      <Route path="/radar/:radarId/:range" element={<RadarApp />} />
      <Route path="/radar/:radarId/:range/:mode" element={<RadarApp />} />
    </Routes>
  );
}

export default App;
