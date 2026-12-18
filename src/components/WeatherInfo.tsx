import { useState, useEffect } from 'react';
import { LocationSource, WeatherData } from '../types/radar';
import {
  formatTemperature,
  formatTime,
  formatDayName,
  formatRainAmount,
  getWeatherIcon,
  getUVCategoryColor,
  getFireDangerColor,
} from '../utils/weatherApi';

export interface WeatherInfoProps {
  weatherData: WeatherData | null;
  loading?: boolean;
  error?: string | null;
  isDarkMode?: boolean;
  locationSource?: LocationSource;
  onRetry?: () => void;
  onChangeLocation?: () => void;
  onUseMyLocation?: () => void;
  // Optional toggle when user is viewing a radar far from their own location
  weatherTarget?: 'user' | 'radar';
  onWeatherTargetChange?: (target: 'user' | 'radar') => void;
  userLocationLabel?: string;
  radarLocationLabel?: string;
  showTargetToggle?: boolean;
}

function getTemperatureColor(temp?: number, isDark = false): string {
  if (temp === undefined || temp === null) {
    return isDark ? 'text-gray-200' : 'text-gray-900';
  }

  if (isDark) {
    if (temp >= 35) return 'text-red-400';
    if (temp >= 30) return 'text-orange-400';
    if (temp >= 25) return 'text-amber-400';
    if (temp >= 20) return 'text-emerald-400';
    if (temp >= 15) return 'text-sky-400';
    if (temp >= 10) return 'text-blue-400';
    return 'text-blue-300';
  }

  if (temp >= 35) return 'text-red-600';
  if (temp >= 30) return 'text-orange-500';
  if (temp >= 25) return 'text-yellow-600';
  if (temp >= 20) return 'text-green-600';
  if (temp >= 15) return 'text-blue-500';
  if (temp >= 10) return 'text-blue-600';
  return 'text-blue-700';
}

function getSourceBadgeConfig(source: LocationSource, isDarkMode: boolean) {
  switch (source) {
    case 'gps':
      return {
        label: 'GPS',
        title: 'Using GPS location — click to change',
        className: isDarkMode
          ? 'bg-blue-900/50 text-blue-300 border border-blue-700/60 hover:bg-blue-900/80'
          : 'bg-blue-100 text-blue-700 hover:bg-blue-200',
      };
    case 'manual':
      return {
        label: 'Set',
        title: 'Manually selected location — click to change',
        className: isDarkMode
          ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-700/60 hover:bg-emerald-900/80'
          : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200',
      };
    case 'ip':
    case 'timezone':
    case 'default':
      return {
        label: 'Est.',
        title: 'Estimated location — click to refine',
        className: isDarkMode
          ? 'bg-amber-900/50 text-amber-300 border border-amber-700/60 hover:bg-amber-900/80'
          : 'bg-amber-100 text-amber-800 hover:bg-amber-200',
      };
  }
}

function readStoredBoolean(key: string, defaultValue: boolean): boolean {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? defaultValue : saved === 'true';
  } catch {
    return defaultValue;
  }
}

function writeStoredBoolean(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value.toString());
  } catch {
    // Ignore storage write failures (e.g. private browsing restrictions)
  }
}

export default function WeatherInfo({
  weatherData,
  loading,
  error,
  isDarkMode = false,
  locationSource,
  onRetry,
  onChangeLocation,
  onUseMyLocation,
  weatherTarget,
  onWeatherTargetChange,
  userLocationLabel,
  radarLocationLabel,
  showTargetToggle = false,
}: WeatherInfoProps) {
  const [isExpanded, setIsExpanded] = useState(() =>
    readStoredBoolean('weatherExpanded', true)
  );
  const [is7DayExpanded, setIs7DayExpanded] = useState(() =>
    readStoredBoolean('forecast7DayExpanded', false)
  );

  useEffect(() => {
    writeStoredBoolean('weatherExpanded', isExpanded);
  }, [isExpanded]);

  useEffect(() => {
    writeStoredBoolean('forecast7DayExpanded', is7DayExpanded);
  }, [is7DayExpanded]);

  const cardSurfaceClass = isDarkMode
    ? 'bg-gray-800 border-gray-700 text-gray-100'
    : 'bg-white border-gray-200 text-gray-900';

  const mutedTextClass = isDarkMode ? 'text-gray-400' : 'text-gray-500';
  const strongValueClass = isDarkMode ? 'text-gray-100' : 'text-gray-900';

  // Loading state
  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading weather"
        className={`border-b lg:border lg:rounded-lg lg:shadow-sm px-3 py-2.5 ${cardSurfaceClass}`}
      >
        <div className="animate-pulse space-y-2">
          <div className="flex items-center justify-center gap-2.5">
            <div
              className={`h-6 w-6 rounded-full ${isDarkMode ? 'bg-gray-700' : 'bg-gray-200'}`}
            />
            <div
              className={`h-4 rounded w-28 ${isDarkMode ? 'bg-gray-700' : 'bg-gray-200'}`}
            />
            <div
              className={`h-5 rounded w-10 ${isDarkMode ? 'bg-gray-700' : 'bg-gray-200'}`}
            />
          </div>
          <div className="flex items-center justify-center gap-3">
            <div
              className={`h-3 rounded w-16 ${isDarkMode ? 'bg-gray-700' : 'bg-gray-200'}`}
            />
            <div
              className={`h-3 rounded w-14 ${isDarkMode ? 'bg-gray-700' : 'bg-gray-200'}`}
            />
            <div
              className={`h-3 rounded w-16 ${isDarkMode ? 'bg-gray-700' : 'bg-gray-200'}`}
            />
          </div>
        </div>
      </div>
    );
  }

  // Error state with optional Retry action
  if (error) {
    const showDetail =
      error.trim().length > 0 &&
      error.trim().toLowerCase() !== 'weather unavailable';

    return (
      <div
        role="alert"
        className={`border-b lg:border lg:rounded-lg px-3 py-2 ${
          isDarkMode
            ? 'bg-red-900/20 border-red-800/80 text-red-200'
            : 'bg-red-50 border-red-200 text-red-700'
        }`}
      >
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
          <div className="text-center">
            <p className="font-medium">Weather unavailable</p>
            {showDetail && (
              <p
                className={`text-[11px] mt-0.5 line-clamp-2 ${
                  isDarkMode ? 'text-red-300/80' : 'text-red-600/80'
                }`}
              >
                {error}
              </p>
            )}
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className={`px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
                isDarkMode
                  ? 'bg-red-800/70 hover:bg-red-700 text-red-100'
                  : 'bg-red-600 hover:bg-red-700 text-white'
              }`}
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  // No data state
  if (!weatherData) {
    return null;
  }

  const { location, observations, forecast } = weatherData;
  const todayForecast = forecast?.today ?? forecast?.daily?.[0];
  const dailyList = forecast?.daily?.slice(0, 7) ?? [];
  const hasMultiDayForecast = dailyList.length > 1;

  // Current temp: prefer live observation, fallback to today's forecast
  const currentTemp =
    observations?.temp ?? todayForecast?.temp_max ?? todayForecast?.temp_min;
  const weatherIcon = getWeatherIcon(
    observations?.icon_descriptor ?? todayForecast?.icon_descriptor
  );
  const conditionText = observations?.short_text || todayForecast?.short_text;

  // High / Low: explicitly check !== undefined && !== null so 0° is displayed
  const todayHigh = todayForecast?.temp_max ?? observations?.max_temp?.value;
  const todayLow = todayForecast?.temp_min ?? observations?.min_temp?.value;
  const hasHigh = todayHigh !== undefined && todayHigh !== null;
  const hasLow = todayLow !== undefined && todayLow !== null;

  // Feels like: show when meaningfully different (>= 1°)
  const feelsLike = observations?.temp_feels_like;
  const showFeelsLike =
    feelsLike !== undefined &&
    feelsLike !== null &&
    (observations?.temp === undefined ||
      observations?.temp === null ||
      Math.abs(feelsLike - observations.temp) >= 1);

  // Rain chance & amount
  const rainChance = todayForecast?.rain?.chance;
  const hasRainChance = rainChance !== undefined && rainChance !== null;
  const rainAmountText = formatRainAmount(todayForecast?.rain?.amount);

  // Humidity
  const humidity = observations?.humidity;
  const hasHumidity = humidity !== undefined && humidity !== null;

  // Wind & notable gusts
  const windSpeed = observations?.wind?.speed_kilometre;
  const hasWind = windSpeed !== undefined && windSpeed !== null;
  const gustSpeed = observations?.gust?.speed_kilometre;
  const showGust =
    hasWind &&
    gustSpeed !== undefined &&
    gustSpeed !== null &&
    gustSpeed >= windSpeed + 10 &&
    gustSpeed >= 25;

  // UV index
  const uvIndex = todayForecast?.uv?.max_index;
  const hasUV = uvIndex !== undefined && uvIndex !== null;
  const formattedUV = hasUV
    ? Number.isInteger(uvIndex)
      ? String(uvIndex)
      : String(Math.round(uvIndex * 10) / 10)
    : null;

  const locationDisplay = location.state
    ? `${location.name}, ${location.state}`
    : location.name;

  // Source badge (shown when targeting user location or target is unset)
  const badgeConfig =
    locationSource && weatherTarget !== 'radar'
      ? getSourceBadgeConfig(locationSource, isDarkMode)
      : null;

  const canRefineLocation = Boolean(onChangeLocation || onUseMyLocation);
  const handleBadgeClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onChangeLocation) {
      onChangeLocation();
    } else if (onUseMyLocation) {
      onUseMyLocation();
    }
  };

  const renderSourceBadge = (interactive = true) => {
    if (!badgeConfig) return null;
    const baseClasses = `inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none tracking-tight transition ${badgeConfig.className}`;

    if (interactive && canRefineLocation) {
      return (
        <button
          type="button"
          onClick={handleBadgeClick}
          title={badgeConfig.title}
          aria-label={`Location source: ${badgeConfig.label}. ${badgeConfig.title}`}
          className={`${baseClasses} cursor-pointer`}
        >
          {badgeConfig.label}
        </button>
      );
    }

    return (
      <span title={badgeConfig.title} className={baseClasses}>
        {badgeConfig.label}
      </span>
    );
  };

  // Collapsed view - single compact line
  if (!isExpanded) {
    return (
      <div
        className={`border-b lg:border lg:rounded-lg lg:shadow-sm px-3 py-2 ${cardSurfaceClass}`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            aria-label="Expand weather info"
            className="flex-1 min-w-0 flex items-center justify-center gap-2 text-sm hover:opacity-80 transition cursor-pointer"
          >
            <span className="text-xl shrink-0" aria-hidden="true">
              {weatherIcon}
            </span>
            <span
              className={`truncate font-medium ${
                isDarkMode ? 'text-gray-200' : 'text-gray-800'
              }`}
            >
              {locationDisplay}
            </span>
            <span
              className={`font-bold text-base shrink-0 ${getTemperatureColor(
                currentTemp,
                isDarkMode
              )}`}
            >
              {formatTemperature(currentTemp)}
            </span>
            {conditionText && (
              <span className={`hidden sm:inline lg:hidden text-xs truncate ${mutedTextClass}`}>
                {conditionText}
              </span>
            )}
            <svg
              className={`w-4 h-4 ml-auto shrink-0 ${mutedTextClass}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </button>
        </div>
      </div>
    );
  }

  // Compute weekly temperature bounds for the 7-day range bars
  const allMins = dailyList
    .map((d) => d.temp_min)
    .filter((t): t is number => t !== undefined && t !== null);
  const allMaxs = dailyList
    .map((d) => d.temp_max)
    .filter((t): t is number => t !== undefined && t !== null);
  const weekMin = allMins.length > 0 ? Math.min(...allMins) : 0;
  const weekMax = allMaxs.length > 0 ? Math.max(...allMaxs) : 1;
  const weekSpan = Math.max(weekMax - weekMin, 1);

  // Expanded view
  return (
    <div
      className={`border-b lg:border lg:rounded-lg lg:shadow-sm px-3 py-2.5 ${cardSurfaceClass}`}
    >
      <div className="max-w-full mx-auto space-y-2">
        {/* Optional user-location vs radar-area segmented toggle */}
        {showTargetToggle && onWeatherTargetChange && (
          <div className="flex justify-center">
            <div
              className={`inline-flex rounded-md p-0.5 text-[11px] font-medium ${
                isDarkMode
                  ? 'bg-gray-900/70 border border-gray-700'
                  : 'bg-gray-100 border border-gray-200'
              }`}
              role="group"
              aria-label="Weather location target"
            >
              <button
                type="button"
                onClick={() => onWeatherTargetChange('user')}
                title={userLocationLabel || 'Your location'}
                aria-pressed={weatherTarget !== 'radar'}
                className={`px-2 py-0.5 rounded transition cursor-pointer ${
                  weatherTarget !== 'radar'
                    ? isDarkMode
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-gray-900 shadow-xs'
                    : isDarkMode
                      ? 'text-gray-400 hover:text-gray-200'
                      : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Your location
              </button>
              <button
                type="button"
                onClick={() => onWeatherTargetChange('radar')}
                title={radarLocationLabel || 'Radar area'}
                aria-pressed={weatherTarget === 'radar'}
                className={`px-2 py-0.5 rounded transition cursor-pointer ${
                  weatherTarget === 'radar'
                    ? isDarkMode
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-gray-900 shadow-xs'
                    : isDarkMode
                      ? 'text-gray-400 hover:text-gray-200'
                      : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Radar area
              </button>
            </div>
          </div>
        )}

        {/* Header with location, badge, current temp, and collapse toggle */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0 flex-1 justify-center lg:justify-start">
            <span className="text-2xl shrink-0" aria-hidden="true">
              {weatherIcon}
            </span>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5">
                <h2
                  className={`text-sm font-semibold truncate ${
                    isDarkMode ? 'text-white' : 'text-gray-900'
                  }`}
                  title={locationDisplay}
                >
                  {locationDisplay}
                </h2>
                {renderSourceBadge(true)}
                <span
                  className={`text-xl font-bold leading-none ${getTemperatureColor(
                    currentTemp,
                    isDarkMode
                  )}`}
                >
                  {formatTemperature(currentTemp)}
                </span>
              </div>
              {conditionText && (
                <p
                  className={`text-xs truncate ${
                    isDarkMode ? 'text-gray-400' : 'text-gray-600'
                  }`}
                >
                  {conditionText}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsExpanded(false)}
            className={`p-1 rounded transition shrink-0 cursor-pointer ${
              isDarkMode ? 'hover:bg-gray-700' : 'hover:bg-gray-100'
            }`}
            aria-label="Collapse weather info"
          >
            <svg
              className={`w-4 h-4 ${mutedTextClass}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 15l7-7 7 7"
              />
            </svg>
          </button>
        </div>

        {/* Current details grid/row */}
        <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-3 gap-y-1 text-xs">
          {/* High / Low (Issue #9) */}
          {(hasHigh || hasLow) && (
            <div className="flex items-center gap-1" data-testid="weather-high-low">
              {hasHigh && (
                <>
                  <span className={mutedTextClass}>H:</span>
                  <span
                    className={`font-semibold ${getTemperatureColor(
                      todayHigh,
                      isDarkMode
                    )}`}
                  >
                    {formatTemperature(todayHigh)}
                  </span>
                </>
              )}
              {hasHigh && hasLow && <span className={mutedTextClass}>/</span>}
              {hasLow && (
                <>
                  <span className={mutedTextClass}>L:</span>
                  <span
                    className={`font-semibold ${getTemperatureColor(
                      todayLow,
                      isDarkMode
                    )}`}
                  >
                    {formatTemperature(todayLow)}
                  </span>
                </>
              )}
            </div>
          )}

          {/* Feels like */}
          {showFeelsLike && (
            <div className="flex items-center gap-1">
              <span className={mutedTextClass}>Feels</span>
              <span className={`font-semibold ${strongValueClass}`}>
                {formatTemperature(feelsLike)}
              </span>
            </div>
          )}

          {/* Rain chance & amount */}
          {(hasRainChance || rainAmountText) && (
            <div className="flex items-center gap-1">
              <span aria-hidden="true">💧</span>
              {hasRainChance && (
                <span
                  className={`font-semibold ${
                    rainChance > 60
                      ? isDarkMode
                        ? 'text-sky-400'
                        : 'text-blue-600'
                      : strongValueClass
                  }`}
                >
                  {Math.round(rainChance)}%
                </span>
              )}
              {rainAmountText && (
                <span className={mutedTextClass}>
                  {hasRainChance ? `(${rainAmountText})` : rainAmountText}
                </span>
              )}
            </div>
          )}

          {/* Humidity */}
          {hasHumidity && (
            <div className="flex items-center gap-1">
              <span className={mutedTextClass}>Humidity:</span>
              <span className={`font-semibold ${strongValueClass}`}>
                {Math.round(humidity)}%
              </span>
            </div>
          )}

          {/* Wind + notable gusts */}
          {hasWind && (
            <div className="flex items-center gap-1">
              <span aria-hidden="true">💨</span>
              <span className={`font-semibold ${strongValueClass}`}>
                {observations?.wind?.direction
                  ? `${observations.wind.direction} `
                  : ''}
                {Math.round(windSpeed)} km/h
              </span>
              {showGust && (
                <span className={mutedTextClass}>
                  (gusts {Math.round(gustSpeed!)})
                </span>
              )}
            </div>
          )}

          {/* UV */}
          {hasUV && (
            <div className="flex items-center gap-1">
              <span aria-hidden="true">☀️</span>
              <span className={mutedTextClass}>UV</span>
              <span
                className={`font-semibold ${getUVCategoryColor(
                  todayForecast?.uv?.category
                )}`}
              >
                {formattedUV}
                {todayForecast?.uv?.category
                  ? ` ${todayForecast.uv.category}`
                  : ''}
              </span>
            </div>
          )}

          {/* Fire danger */}
          {todayForecast?.fire_danger && (
            <div className="flex items-center gap-1">
              <span aria-hidden="true">🔥</span>
              <span
                className={`font-semibold capitalize ${getFireDangerColor(
                  todayForecast.fire_danger
                )}`}
              >
                {todayForecast.fire_danger}
              </span>
            </div>
          )}

          {/* Sunrise */}
          {todayForecast?.astronomical?.sunrise_time && (
            <div className="flex items-center gap-1">
              <span aria-hidden="true">🌅</span>
              <span className={`font-semibold ${strongValueClass}`}>
                {formatTime(todayForecast.astronomical.sunrise_time)}
              </span>
            </div>
          )}

          {/* Sunset */}
          {todayForecast?.astronomical?.sunset_time && (
            <div className="flex items-center gap-1">
              <span aria-hidden="true">🌇</span>
              <span className={`font-semibold ${strongValueClass}`}>
                {formatTime(todayForecast.astronomical.sunset_time)}
              </span>
            </div>
          )}
        </div>

        {/* Collapsible 7-Day Forecast (Issue #5) */}
        {hasMultiDayForecast && (
          <div
            className={`pt-2 border-t ${
              isDarkMode ? 'border-gray-700/80' : 'border-gray-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setIs7DayExpanded((prev) => !prev)}
              aria-expanded={is7DayExpanded}
              className={`w-full flex items-center justify-between text-xs font-medium py-0.5 rounded transition cursor-pointer ${
                isDarkMode
                  ? 'text-gray-300 hover:text-white'
                  : 'text-gray-700 hover:text-gray-900'
              }`}
            >
              <span>7-Day Forecast</span>
              <span className={`text-[10px] ${mutedTextClass}`} aria-hidden="true">
                {is7DayExpanded ? '▲' : '▼'}
              </span>
            </button>

            {is7DayExpanded && (
              <ul
                className="mt-2 space-y-1.5"
                aria-label="7-day weather forecast"
              >
                {dailyList.map((day, index) => {
                  const dayMin = day.temp_min;
                  const dayMax = day.temp_max;
                  const hasDayMin = dayMin !== undefined && dayMin !== null;
                  const hasDayMax = dayMax !== undefined && dayMax !== null;
                  const dayRainChance = day.rain?.chance;
                  const showDayRain =
                    dayRainChance !== undefined &&
                    dayRainChance !== null &&
                    dayRainChance >= 10;

                  let barLeft = 0;
                  let barWidth = 0;
                  if (hasDayMin && hasDayMax) {
                    const rawLeft = ((dayMin - weekMin) / weekSpan) * 100;
                    const rawRight = ((dayMax - weekMin) / weekSpan) * 100;
                    barWidth = Math.max(rawRight - rawLeft, 10);
                    barLeft = Math.min(Math.max(rawLeft, 0), 100 - barWidth);
                  }

                  return (
                    <li
                      key={day.date || index}
                      data-testid={`forecast-day-${index}`}
                      className="flex items-center gap-1 text-xs"
                    >
                      <span
                        className={`w-14 shrink-0 truncate ${
                          index === 0
                            ? `font-semibold ${strongValueClass}`
                            : isDarkMode
                              ? 'text-gray-300'
                              : 'text-gray-700'
                        }`}
                      >
                        {formatDayName(day.date, index)}
                      </span>

                      <span
                        className="w-5 text-center text-sm shrink-0"
                        title={day.short_text || day.extended_text || ''}
                        aria-label={day.short_text || undefined}
                      >
                        {getWeatherIcon(day.icon_descriptor)}
                      </span>

                      <span
                        className={`w-9 shrink-0 text-right text-[11px] tabular-nums ${
                          showDayRain
                            ? isDarkMode
                              ? 'text-sky-400'
                              : 'text-blue-600'
                            : 'invisible'
                        }`}
                      >
                        {showDayRain ? `💧${Math.round(dayRainChance)}%` : '0%'}
                      </span>

                      <span
                        className={`w-7 shrink-0 text-right tabular-nums ${
                          isDarkMode ? 'text-sky-300' : 'text-sky-700'
                        }`}
                      >
                        {formatTemperature(dayMin)}
                      </span>

                      <div
                        className={`flex-1 min-w-[28px] h-1.5 rounded-full relative overflow-hidden ${
                          isDarkMode ? 'bg-gray-700' : 'bg-gray-200'
                        }`}
                        aria-hidden="true"
                      >
                        {hasDayMin && hasDayMax && (
                          <div
                            className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-sky-400 via-amber-400 to-orange-500"
                            style={{
                              left: `${barLeft}%`,
                              width: `${barWidth}%`,
                            }}
                          />
                        )}
                      </div>

                      <span
                        className={`w-7 shrink-0 text-right font-semibold tabular-nums ${strongValueClass}`}
                      >
                        {formatTemperature(dayMax)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* Station info */}
        {observations?.station?.name && (
          <p
            className={`text-center lg:text-left text-[11px] ${
              isDarkMode ? 'text-gray-500' : 'text-gray-400'
            }`}
          >
            Station: {observations.station.name}
          </p>
        )}
      </div>
    </div>
  );
}
