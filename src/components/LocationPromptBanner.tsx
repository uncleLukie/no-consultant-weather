export interface LocationPromptBannerProps {
  estimatedLocationName?: string;
  isDarkMode: boolean;
  isLoadingGps?: boolean;
  gpsError?: string | null;
  onAllowLocation: () => void;
  onOpenSearch: () => void;
  onDismiss: () => void;
}

export default function LocationPromptBanner({
  estimatedLocationName,
  isDarkMode,
  isLoadingGps = false,
  gpsError = null,
  onAllowLocation,
  onOpenSearch,
  onDismiss,
}: LocationPromptBannerProps) {
  const locationText = estimatedLocationName
    ? `Using estimated location (${estimatedLocationName})`
    : 'Using estimated location';

  return (
    <div
      role="region"
      aria-label="Location precision prompt"
      className={`border-b px-3 py-1.5 text-xs ${
        isDarkMode
          ? 'bg-blue-950/50 border-blue-900/70 text-blue-100'
          : 'bg-blue-50 border-blue-200 text-blue-950'
      }`}
    >
      <div className="max-w-full mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex-1 min-w-[200px]">
          <p className="leading-snug">
            <span className="font-medium">{locationText}</span>
            {' — share your location for exact local weather & radar pin.'}
          </p>
          {gpsError && (
            <p
              role="alert"
              className={`mt-1 text-[11px] leading-snug ${
                isDarkMode ? 'text-amber-300' : 'text-amber-800'
              }`}
            >
              {gpsError} Try{' '}
              <button
                type="button"
                onClick={onOpenSearch}
                className="underline font-medium hover:opacity-80 cursor-pointer"
              >
                Search Suburb
              </button>{' '}
              instead.
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onAllowLocation}
            disabled={isLoadingGps}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded font-medium bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {isLoadingGps ? 'Locating...' : '📍 Share Location'}
          </button>

          <button
            type="button"
            onClick={onOpenSearch}
            className={`px-2.5 py-1 rounded font-medium border transition cursor-pointer whitespace-nowrap ${
              isDarkMode
                ? 'bg-gray-800/80 border-gray-600 text-gray-200 hover:bg-gray-700'
                : 'bg-white border-blue-200 text-blue-800 hover:bg-blue-100/60'
            }`}
          >
            Search Suburb
          </button>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss location banner"
            title="Dismiss"
            className={`p-1 rounded leading-none transition cursor-pointer ${
              isDarkMode
                ? 'text-blue-300 hover:bg-blue-900/60 hover:text-white'
                : 'text-blue-700 hover:bg-blue-100 hover:text-blue-950'
            }`}
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}
