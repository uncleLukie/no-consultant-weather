import { useEffect, useRef, useState } from 'react';
import { GeocodeResult, UserLocation } from '../types/radar';
import { getApiBaseUrl } from '../utils/apiConfig';

export interface LocationSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectLocation: (location: UserLocation) => void;
  onUseGps: () => Promise<void> | void;
  isLoadingGps?: boolean;
  gpsError?: string | null;
  currentLocation?: UserLocation | null;
  isDarkMode: boolean;
}

const POPULAR_CITIES: GeocodeResult[] = [
  { name: 'Sydney', state: 'NSW', postcode: '2000', lat: -33.8688, lng: 151.2093 },
  { name: 'Melbourne', state: 'VIC', postcode: '3000', lat: -37.8136, lng: 144.9631 },
  { name: 'Brisbane', state: 'QLD', postcode: '4000', lat: -27.4698, lng: 153.0251 },
  { name: 'Perth', state: 'WA', postcode: '6000', lat: -31.9505, lng: 115.8605 },
  { name: 'Adelaide', state: 'SA', postcode: '5000', lat: -34.9285, lng: 138.6007 },
  { name: 'Canberra', state: 'ACT', postcode: '2600', lat: -35.2809, lng: 149.13 },
  { name: 'Hobart', state: 'TAS', postcode: '7000', lat: -42.8821, lng: 147.3272 },
  { name: 'Darwin', state: 'NT', postcode: '0800', lat: -12.4634, lng: 130.8456 },
];

export default function LocationSearchModal({
  isOpen,
  onClose,
  onSelectLocation,
  onUseGps,
  isLoadingGps = false,
  gpsError = null,
  currentLocation = null,
  isDarkMode,
}: LocationSearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Reset search state and auto-focus input when modal opens
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setResults([]);
      setIsSearching(false);
      setHasSearched(false);
      setSearchError(null);
      setActiveIndex(-1);
      // Focus input after mount/paint
      const frameId = requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => cancelAnimationFrame(frameId);
    }
  }, [isOpen]);

  // Handle ESC key and prevent background scroll while open
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose]);

  // Debounced geocode search with AbortController cancellation
  useEffect(() => {
    if (!isOpen) return;

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setIsSearching(false);
      setHasSearched(false);
      setSearchError(null);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    setSearchError(null);

    const timerId = window.setTimeout(async () => {
      try {
        const url = `${getApiBaseUrl()}/api/geocode?q=${encodeURIComponent(trimmed)}`;
        const response = await fetch(url, { signal: controller.signal });

        if (!response.ok) {
          const errData = await response
            .json()
            .catch(() => ({} as { error?: string }));
          throw new Error(
            errData?.error || `Search failed (HTTP ${response.status})`
          );
        }

        const payload = await response.json();
        const list: GeocodeResult[] = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.results)
            ? payload.results
            : [];

        setResults(list);
        setHasSearched(true);
        setActiveIndex(-1);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        setResults([]);
        setHasSearched(true);
        setSearchError(
          err instanceof Error
            ? err.message
            : 'Unable to search locations right now'
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [query, isOpen]);

  if (!isOpen) return null;

  const handleSelectResult = (result: GeocodeResult) => {
    onSelectLocation({
      lat: result.lat,
      lng: result.lng,
      name: result.name,
      state: result.state,
      postcode: result.postcode,
      source: 'manual',
      accuracyKm: 1,
      updatedAt: Date.now(),
    });
    onClose();
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[activeIndex >= 0 ? activeIndex : 0];
      if (target) {
        handleSelectResult(target);
      }
    }
  };

  const trimmedQuery = query.trim();
  const currentLocationLabel = currentLocation?.name
    ? currentLocation.state
      ? `${currentLocation.name}, ${currentLocation.state}`
      : currentLocation.name
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-search-title"
    >
      <div
        className={`relative w-full max-w-md rounded-lg shadow-2xl animate-fadeIn ${
          isDarkMode ? 'bg-gray-800 text-gray-100' : 'bg-white text-gray-900'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between px-5 py-4 border-b ${
            isDarkMode ? 'border-gray-700' : 'border-gray-200'
          }`}
        >
          <div>
            <h2 id="location-search-title" className="text-lg font-semibold">
              Set Your Location
            </h2>
            {currentLocationLabel && (
              <p
                className={`text-xs mt-0.5 ${
                  isDarkMode ? 'text-gray-400' : 'text-gray-500'
                }`}
              >
                Current: {currentLocationLabel}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`text-xl leading-none p-1 rounded hover:opacity-70 transition cursor-pointer ${
              isDarkMode ? 'text-gray-300' : 'text-gray-600'
            }`}
            aria-label="Close location search"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          {/* Quick-pick GPS button */}
          <div>
            <button
              type="button"
              onClick={() => void onUseGps()}
              disabled={isLoadingGps}
              className={`w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-medium transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                isDarkMode
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-blue-600 hover:bg-blue-700 text-white'
              }`}
            >
              {isLoadingGps ? (
                <>
                  <svg
                    className="w-4 h-4 animate-spin"
                    fill="none"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                    />
                  </svg>
                  <span>Detecting GPS location...</span>
                </>
              ) : (
                <span>📍 Use My Current Location (GPS)</span>
              )}
            </button>

            {gpsError && (
              <p
                role="alert"
                className={`mt-2 text-xs px-3 py-2 rounded-md border ${
                  isDarkMode
                    ? 'bg-red-900/25 border-red-800 text-red-300'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {gpsError}
              </p>
            )}
          </div>

          {/* Search input */}
          <div className="relative">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="Search Australian suburb, town, or postcode..."
              aria-label="Search Australian suburb, town, or postcode"
              autoComplete="off"
              maxLength={60}
              className={`w-full pl-3 pr-9 py-2.5 text-sm rounded-lg border focus:outline-none focus:ring-2 focus:ring-blue-500 transition ${
                isDarkMode
                  ? 'bg-gray-700 border-gray-600 text-white placeholder-gray-400'
                  : 'bg-gray-50 border-gray-300 text-gray-900 placeholder-gray-500'
              }`}
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className={`absolute right-2.5 top-1/2 -translate-y-1/2 text-sm px-1 rounded cursor-pointer ${
                  isDarkMode
                    ? 'text-gray-400 hover:text-gray-200'
                    : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                ✕
              </button>
            )}
          </div>

          {/* Results / Popular cities area */}
          <div className="max-h-64 overflow-y-auto">
            {trimmedQuery.length === 0 ? (
              <div>
                <p
                  className={`text-xs font-semibold uppercase tracking-wide mb-2.5 ${
                    isDarkMode ? 'text-gray-400' : 'text-gray-500'
                  }`}
                >
                  Popular Australian Cities
                </p>
                <div className="flex flex-wrap gap-2">
                  {POPULAR_CITIES.map((city) => (
                    <button
                      key={`${city.name}-${city.state}`}
                      type="button"
                      onClick={() => handleSelectResult(city)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition cursor-pointer ${
                        isDarkMode
                          ? 'bg-gray-700/70 border-gray-600 text-gray-200 hover:bg-gray-700 hover:border-blue-500'
                          : 'bg-gray-100 border-gray-200 text-gray-800 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700'
                      }`}
                    >
                      {city.name}, {city.state}
                    </button>
                  ))}
                </div>
              </div>
            ) : trimmedQuery.length < 2 ? (
              <p
                className={`text-xs text-center py-4 ${
                  isDarkMode ? 'text-gray-400' : 'text-gray-500'
                }`}
              >
                Type at least 2 characters to search...
              </p>
            ) : isSearching ? (
              <div
                className={`flex items-center justify-center gap-2 py-6 text-xs ${
                  isDarkMode ? 'text-gray-400' : 'text-gray-500'
                }`}
              >
                <svg
                  className="w-4 h-4 animate-spin"
                  fill="none"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                  />
                </svg>
                <span>Searching Australian locations...</span>
              </div>
            ) : searchError ? (
              <p
                role="alert"
                className={`text-xs text-center py-4 ${
                  isDarkMode ? 'text-red-300' : 'text-red-600'
                }`}
              >
                {searchError}
              </p>
            ) : results.length > 0 ? (
              <ul
                role="listbox"
                aria-label="Search results"
                className={`divide-y rounded-lg border overflow-hidden ${
                  isDarkMode
                    ? 'divide-gray-700 border-gray-700'
                    : 'divide-gray-200 border-gray-200'
                }`}
              >
                {results.map((result, index) => {
                  const showAdmin2 =
                    Boolean(result.admin2) &&
                    result.admin2!.toLowerCase() !== result.name.toLowerCase();
                  const subParts = [
                    showAdmin2 ? result.admin2 : null,
                    result.state,
                    result.postcode,
                  ].filter(Boolean);
                  const isActive = index === activeIndex;

                  return (
                    <li key={`${result.name}-${result.state}-${result.postcode || ''}-${index}`}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onClick={() => handleSelectResult(result)}
                        className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition cursor-pointer ${
                          isActive
                            ? isDarkMode
                              ? 'bg-blue-900/50 text-white'
                              : 'bg-blue-50 text-blue-900'
                            : isDarkMode
                              ? 'hover:bg-gray-700/80 text-gray-100'
                              : 'hover:bg-gray-50 text-gray-900'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">
                            {result.name}
                          </div>
                          {subParts.length > 0 && (
                            <div
                              className={`text-xs truncate ${
                                isDarkMode ? 'text-gray-400' : 'text-gray-500'
                              }`}
                            >
                              {subParts.join(', ')}
                            </div>
                          )}
                        </div>
                        {result.state && (
                          <span
                            className={`text-xs font-medium px-2 py-0.5 rounded shrink-0 ${
                              isDarkMode
                                ? 'bg-gray-700 text-gray-300'
                                : 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {result.state}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : hasSearched ? (
              <p
                className={`text-xs text-center py-6 ${
                  isDarkMode ? 'text-gray-400' : 'text-gray-500'
                }`}
              >
                No matching Australian locations found for &ldquo;{trimmedQuery}&rdquo;.
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
