import { WeatherData } from '../types/radar';
import { getApiBaseUrl } from './apiConfig';

export interface FetchWeatherOptions {
  name?: string;
  state?: string;
  signal?: AbortSignal;
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * Fetches weather data (observations + 7-day forecast) for given coordinates.
 */
export async function fetchWeatherData(
  lat: number,
  lng: number,
  options?: FetchWeatherOptions
): Promise<WeatherData> {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
  });

  if (options?.name) {
    params.set('name', options.name);
  }
  if (options?.state) {
    params.set('state', options.state);
  }

  const url = `${getApiBaseUrl()}/api/weather?${params.toString()}`;

  try {
    const response = await fetch(
      url,
      options?.signal ? { signal: options.signal } : undefined
    );

    if (!response.ok) {
      const errorData = await response
        .json()
        .catch(() => ({} as { error?: string; message?: string }));
      const message =
        errorData?.error ||
        errorData?.message ||
        `HTTP ${response.status}: ${response.statusText || 'Request failed'}`;
      throw new Error(message);
    }

    const data = await response.json();

    if (!data || typeof data !== 'object' || !data.location) {
      throw new Error('Invalid weather data: missing location');
    }

    return data as WeatherData;
  } catch (error) {
    const isAbort =
      error instanceof Error && error.name === 'AbortError';
    if (!isAbort) {
      console.error('Error fetching weather data:', error);
    }
    throw error;
  }
}

/**
 * Formats temperature with degree symbol
 */
export function formatTemperature(temp: number | undefined): string {
  if (temp === undefined || temp === null || Number.isNaN(temp)) return '--';
  const rounded = Math.round(temp);
  return `${Object.is(rounded, -0) ? 0 : rounded}°`;
}

/**
 * Formats time from ISO string to local time
 */
export function formatTime(isoString: string | undefined): string {
  if (!isoString) return '--';

  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '--';
    return date.toLocaleTimeString('en-AU', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '--';
  }
}

/**
 * Formats a forecast day label: 'Today' (index 0), 'Tomorrow' (index 1),
 * or short Australian weekday ('Mon', 'Tue', ...) for days 2–6.
 * Parses YYYY-MM-DD safely in local time without UTC off-by-one shift.
 */
export function formatDayName(isoDate: string | undefined, index: number): string {
  if (index === 0) return 'Today';
  if (index === 1) return 'Tomorrow';
  if (!isoDate) return `Day ${index + 1}`;

  const dateOnlyMatch = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let date: Date;

  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    date = new Date(year, month - 1, day);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return `Day ${index + 1}`;
    }
  } else {
    date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) {
      return `Day ${index + 1}`;
    }
  }

  return SHORT_WEEKDAYS[date.getDay()];
}

function formatRainNumber(value: number): string {
  if (value >= 10) {
    return String(Math.round(value));
  }
  const rounded = Math.round(value * 10) / 10;
  return String(rounded);
}

/**
 * Formats rain amount (e.g. '0.5 mm', '12 mm', '2-8 mm'), or null if 0 / undefined.
 */
export function formatRainAmount(amount?: {
  min?: number;
  max?: number;
  units?: string;
}): string | null {
  if (!amount) return null;

  const units = amount.units || 'mm';
  const hasMin = typeof amount.min === 'number' && Number.isFinite(amount.min);
  const hasMax = typeof amount.max === 'number' && Number.isFinite(amount.max);

  if (!hasMin && !hasMax) return null;

  const min = hasMin ? amount.min : undefined;
  const max = hasMax ? amount.max : undefined;

  if (min !== undefined && max !== undefined) {
    if (min <= 0 && max <= 0) return null;

    if (min > 0 && max > min) {
      const minStr = formatRainNumber(min);
      const maxStr = formatRainNumber(max);
      if (minStr === '0' && maxStr === '0') return null;
      if (minStr === maxStr) return `${maxStr} ${units}`;
      if (minStr === '0') return `${maxStr} ${units}`;
      return `${minStr}-${maxStr} ${units}`;
    }

    const single = Math.max(min, max);
    if (single <= 0) return null;
    const formatted = formatRainNumber(single);
    return formatted === '0' ? null : `${formatted} ${units}`;
  }

  const single = max !== undefined ? max : min!;
  if (single <= 0) return null;
  const formatted = formatRainNumber(single);
  return formatted === '0' ? null : `${formatted} ${units}`;
}

/**
 * Maps a weather icon descriptor to an emoji icon.
 */
export function getWeatherIcon(iconDescriptor?: string): string {
  if (!iconDescriptor) return '🌤️';

  const descriptor = iconDescriptor.toLowerCase().trim();

  if (
    descriptor.includes('storm') ||
    descriptor.includes('thunder') ||
    descriptor.includes('hail')
  ) {
    return '⛈️';
  }
  if (
    descriptor.includes('snow') ||
    descriptor.includes('sleet') ||
    descriptor.includes('blizzard')
  ) {
    return '🌨️';
  }
  if (descriptor.includes('frost') || descriptor.includes('freezing')) {
    return '❄️';
  }
  if (
    descriptor.includes('light_shower') ||
    descriptor.includes('light_rain') ||
    descriptor.includes('drizzle')
  ) {
    return '🌦️';
  }
  if (descriptor.includes('shower') || descriptor.includes('rain')) {
    return '🌧️';
  }
  if (
    descriptor.includes('fog') ||
    descriptor.includes('mist') ||
    descriptor.includes('haze') ||
    descriptor.includes('dust') ||
    descriptor.includes('smoke')
  ) {
    return '🌫️';
  }
  if (
    descriptor.includes('wind') ||
    descriptor.includes('cyclone') ||
    descriptor.includes('gale')
  ) {
    return '💨';
  }
  if (descriptor.includes('partly_cloudy') || descriptor.includes('partly')) {
    return '⛅';
  }
  if (descriptor.includes('mostly_sunny')) {
    return '🌤️';
  }
  if (descriptor.includes('sunny') || descriptor.includes('clear_day')) {
    return '☀️';
  }
  if (descriptor.includes('clear')) {
    return '🌙';
  }
  if (descriptor.includes('cloud') || descriptor.includes('overcast')) {
    return '☁️';
  }

  return '🌤️';
}

/**
 * Gets UV category color for display
 */
export function getUVCategoryColor(category: string | undefined): string {
  if (!category) return 'text-gray-500';

  const lowerCategory = category.toLowerCase();

  switch (lowerCategory) {
    case 'low':
      return 'text-green-600';
    case 'moderate':
      return 'text-yellow-600';
    case 'high':
      return 'text-orange-600';
    case 'very high':
      return 'text-red-600';
    case 'extreme':
      return 'text-purple-600';
    default:
      return 'text-gray-500';
  }
}

/**
 * Gets fire danger color for display
 */
export function getFireDangerColor(danger: string | undefined): string {
  if (!danger) return 'text-gray-500';

  const lowerDanger = danger.toLowerCase();

  switch (lowerDanger) {
    case 'none':
    case 'low-moderate':
      return 'text-green-600';
    case 'high':
      return 'text-orange-600';
    case 'very high':
      return 'text-red-600';
    case 'severe':
    case 'extreme':
    case 'catastrophic':
      return 'text-purple-600';
    default:
      return 'text-gray-500';
  }
}
