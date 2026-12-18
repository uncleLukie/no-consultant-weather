import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WeatherInfo from './WeatherInfo';
import { WeatherData } from '../types/radar';

function createMockWeatherData(overrides?: Partial<WeatherData>): WeatherData {
  return {
    location: {
      name: 'Brisbane',
      state: 'QLD',
      geohash: 'r7hgdp',
      lat: -27.4698,
      lng: 153.0251,
    },
    observations: {
      temp: 29,
      temp_feels_like: 32,
      humidity: 58,
      wind: {
        direction: 'NNW',
        speed_kilometre: 12,
      },
      gust: {
        speed_kilometre: 28,
      },
      icon_descriptor: 'partly_cloudy',
      short_text: 'Partly cloudy',
      station: {
        name: 'Brisbane Aero',
      },
    },
    forecast: {
      today: {
        date: '2026-12-18',
        temp_max: 34,
        temp_min: 22,
        short_text: 'Afternoon storm possible',
        icon_descriptor: 'storm',
        rain: {
          chance: 80,
          amount: { min: 0, max: 1.3, units: 'mm' },
        },
        uv: {
          max_index: 7.7,
          category: 'High',
        },
        fire_danger: 'high',
        astronomical: {
          sunrise_time: '2026-12-18T04:48:00+10:00',
          sunset_time: '2026-12-18T18:42:00+10:00',
        },
      },
      daily: [
        {
          date: '2026-12-18',
          temp_max: 34,
          temp_min: 22,
          short_text: 'Afternoon storm',
          icon_descriptor: 'storm',
          rain: { chance: 80, amount: { min: 0, max: 1.3, units: 'mm' } },
        },
        {
          date: '2026-12-19',
          temp_max: 31,
          temp_min: 20,
          short_text: 'Light showers',
          icon_descriptor: 'light_shower',
          rain: { chance: 45 },
        },
        {
          date: '2026-12-20',
          temp_max: 29,
          temp_min: 19,
          short_text: 'Mostly sunny',
          icon_descriptor: 'mostly_sunny',
          rain: { chance: 5 },
        },
        {
          date: '2026-12-21',
          temp_max: 30,
          temp_min: 18,
          short_text: 'Sunny',
          icon_descriptor: 'sunny',
          rain: { chance: 0 },
        },
        {
          date: '2026-12-22',
          temp_max: 32,
          temp_min: 21,
          short_text: 'Partly cloudy',
          icon_descriptor: 'partly_cloudy',
          rain: { chance: 20 },
        },
        {
          date: '2026-12-23',
          temp_max: 28,
          temp_min: 19,
          short_text: 'Rain',
          icon_descriptor: 'rain',
          rain: { chance: 90 },
        },
        {
          date: '2026-12-24',
          temp_max: 27,
          temp_min: 17,
          short_text: 'Cloudy',
          icon_descriptor: 'cloudy',
          rain: { chance: 30 },
        },
      ],
    },
    ...overrides,
  };
}

describe('WeatherInfo', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders loading skeleton when loading is true', () => {
    render(<WeatherInfo weatherData={null} loading={true} />);
    expect(screen.getByRole('status', { name: /loading weather/i })).toBeInTheDocument();
  });

  it('renders error message and triggers onRetry when Retry is clicked', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    render(
      <WeatherInfo
        weatherData={null}
        error="Network timeout"
        onRetry={onRetry}
      />
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Weather unavailable')).toBeInTheDocument();
    expect(screen.getByText('Network timeout')).toBeInTheDocument();

    const retryButton = screen.getByRole('button', { name: /retry/i });
    await user.click(retryButton);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('returns empty when weatherData is null and not loading or errored', () => {
    const { container } = render(<WeatherInfo weatherData={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders current weather details including location, feels like, rain, humidity, wind, gusts, UV, fire danger, and station', () => {
    render(<WeatherInfo weatherData={createMockWeatherData()} />);

    expect(screen.getByText('Brisbane, QLD')).toBeInTheDocument();
    expect(screen.getByText('29°')).toBeInTheDocument();
    expect(screen.getByText('Partly cloudy')).toBeInTheDocument();
    expect(screen.getByText('32°')).toBeInTheDocument();
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('(1.3 mm)')).toBeInTheDocument();
    expect(screen.getByText('58%')).toBeInTheDocument();
    expect(screen.getByText('NNW 12 km/h')).toBeInTheDocument();
    expect(screen.getByText('(gusts 28)')).toBeInTheDocument();
    expect(screen.getByText('7.7 High')).toBeInTheDocument();
    expect(screen.getByText('high')).toBeInTheDocument();
    expect(screen.getByText('Station: Brisbane Aero')).toBeInTheDocument();
  });

  describe('High & Low temperature display (Issue #9)', () => {
    it('displays both High and Low temperatures explicitly', () => {
      render(<WeatherInfo weatherData={createMockWeatherData()} />);

      const highLow = screen.getByTestId('weather-high-low');
      expect(highLow).toHaveTextContent('H:');
      expect(highLow).toHaveTextContent('34°');
      expect(highLow).toHaveTextContent('L:');
      expect(highLow).toHaveTextContent('22°');
    });

    it('displays 0° low and 0° high properly without truthiness bugs', () => {
      const freezingData = createMockWeatherData({
        location: {
          name: 'Canberra',
          state: 'ACT',
          geohash: 'r3dp5',
          lat: -35.2809,
          lng: 149.13,
        },
        observations: {
          temp: 0,
          short_text: 'Frosty morning',
          icon_descriptor: 'frost',
        },
        forecast: {
          today: {
            date: '2026-07-15',
            temp_max: 0,
            temp_min: 0,
            short_text: 'Freezing',
            icon_descriptor: 'frost',
          },
          daily: [],
        },
      });

      render(<WeatherInfo weatherData={freezingData} />);

      const highLow = screen.getByTestId('weather-high-low');
      expect(highLow).toHaveTextContent('H:0°/L:0°');
    });

    it('displays negative low temperature and falls back to observations min_temp if forecast temp_min is missing', () => {
      const alpineData = createMockWeatherData({
        observations: {
          temp: 4,
          min_temp: { value: -3 },
        },
        forecast: {
          today: {
            date: '2026-07-15',
            temp_max: 9,
            temp_min: undefined,
          },
          daily: [],
        },
      });

      render(<WeatherInfo weatherData={alpineData} />);

      const highLow = screen.getByTestId('weather-high-low');
      expect(highLow).toHaveTextContent('H:9°/L:-3°');
    });
  });

  describe('Collapsible 7-Day Forecast (Issue #5)', () => {
    it('is collapsed by default and expands to show all 7 days when toggled', async () => {
      const user = userEvent.setup();
      render(<WeatherInfo weatherData={createMockWeatherData()} />);

      const toggleButton = screen.getByRole('button', { name: /7-day forecast/i });
      expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('list', { name: /7-day weather forecast/i })).not.toBeInTheDocument();

      await user.click(toggleButton);

      expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
      expect(localStorage.getItem('forecast7DayExpanded')).toBe('true');

      const list = screen.getByRole('list', { name: /7-day weather forecast/i });
      const items = within(list).getAllByRole('listitem');
      expect(items).toHaveLength(7);

      // Verify day labels: Today, Tomorrow, Sun, Mon, Tue, Wed, Thu
      expect(screen.getByTestId('forecast-day-0')).toHaveTextContent('Today');
      expect(screen.getByTestId('forecast-day-0')).toHaveTextContent('22°');
      expect(screen.getByTestId('forecast-day-0')).toHaveTextContent('34°');
      expect(screen.getByTestId('forecast-day-0')).toHaveTextContent('💧80%');

      expect(screen.getByTestId('forecast-day-1')).toHaveTextContent('Tomorrow');
      expect(screen.getByTestId('forecast-day-1')).toHaveTextContent('💧45%');

      expect(screen.getByTestId('forecast-day-2')).toHaveTextContent('Sun');
      expect(screen.getByTestId('forecast-day-3')).toHaveTextContent('Mon');
      expect(screen.getByTestId('forecast-day-4')).toHaveTextContent('Tue');
      expect(screen.getByTestId('forecast-day-5')).toHaveTextContent('Wed');
      expect(screen.getByTestId('forecast-day-6')).toHaveTextContent('Thu');

      // Rain chance < 10% should not render a droplet percentage
      expect(screen.getByTestId('forecast-day-2')).not.toHaveTextContent('💧');
      expect(screen.getByTestId('forecast-day-3')).not.toHaveTextContent('💧');
    });

    it('restores expanded 7-day forecast state from localStorage', () => {
      localStorage.setItem('forecast7DayExpanded', 'true');
      render(<WeatherInfo weatherData={createMockWeatherData()} />);

      const toggleButton = screen.getByRole('button', { name: /7-day forecast/i });
      expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('list', { name: /7-day weather forecast/i })).toBeInTheDocument();
    });

    it('hides 7-day forecast toggle when daily array has fewer than 2 items', () => {
      const singleDay = createMockWeatherData({
        forecast: {
          today: { date: '2026-12-18', temp_max: 30, temp_min: 20 },
          daily: [{ date: '2026-12-18', temp_max: 30, temp_min: 20 }],
        },
      });
      render(<WeatherInfo weatherData={singleDay} />);
      expect(screen.queryByRole('button', { name: /7-day forecast/i })).not.toBeInTheDocument();
    });
  });

  describe('Whole-card collapse / expand persistence', () => {
    it('collapses and expands the weather card and persists to localStorage', async () => {
      const user = userEvent.setup();
      render(<WeatherInfo weatherData={createMockWeatherData()} />);

      const collapseBtn = screen.getByRole('button', { name: /collapse weather info/i });
      await user.click(collapseBtn);

      expect(localStorage.getItem('weatherExpanded')).toBe('false');
      expect(screen.queryByTestId('weather-high-low')).not.toBeInTheDocument();

      const expandBtn = screen.getByRole('button', { name: /expand weather info/i });
      await user.click(expandBtn);

      expect(localStorage.getItem('weatherExpanded')).toBe('true');
      expect(screen.getByTestId('weather-high-low')).toBeInTheDocument();
    });
  });

  describe('Location source badges and target toggle (Issue #6)', () => {
    it('renders GPS badge for gps source and triggers onChangeLocation on click', async () => {
      const user = userEvent.setup();
      const onChangeLocation = vi.fn();

      render(
        <WeatherInfo
          weatherData={createMockWeatherData()}
          locationSource="gps"
          onChangeLocation={onChangeLocation}
        />
      );

      const badge = screen.getByRole('button', { name: /location source: gps/i });
      expect(badge).toHaveTextContent('GPS');

      await user.click(badge);
      expect(onChangeLocation).toHaveBeenCalledTimes(1);
    });

    it('renders Set badge for manual source', () => {
      render(
        <WeatherInfo
          weatherData={createMockWeatherData()}
          locationSource="manual"
        />
      );

      expect(screen.getByText('Set')).toBeInTheDocument();
    });

    it('renders Est. badge for ip/timezone/default and falls back to onUseMyLocation on click', async () => {
      const user = userEvent.setup();
      const onUseMyLocation = vi.fn();

      const { rerender } = render(
        <WeatherInfo
          weatherData={createMockWeatherData()}
          locationSource="ip"
          onUseMyLocation={onUseMyLocation}
        />
      );

      const badge = screen.getByRole('button', { name: /location source: est\./i });
      expect(badge).toHaveTextContent('Est.');
      await user.click(badge);
      expect(onUseMyLocation).toHaveBeenCalledTimes(1);

      rerender(
        <WeatherInfo
          weatherData={createMockWeatherData()}
          locationSource="timezone"
        />
      );
      expect(screen.getByText('Est.')).toBeInTheDocument();

      rerender(
        <WeatherInfo
          weatherData={createMockWeatherData()}
          locationSource="default"
        />
      );
      expect(screen.getByText('Est.')).toBeInTheDocument();
    });

    it('renders Your location / Radar area toggle when showTargetToggle is true', async () => {
      const user = userEvent.setup();
      const onWeatherTargetChange = vi.fn();

      render(
        <WeatherInfo
          weatherData={createMockWeatherData()}
          isDarkMode={true}
          locationSource="gps"
          showTargetToggle={true}
          weatherTarget="user"
          userLocationLabel="Brisbane, QLD"
          radarLocationLabel="Sydney Radar"
          onWeatherTargetChange={onWeatherTargetChange}
        />
      );

      const yourLocBtn = screen.getByRole('button', { name: 'Your location' });
      const radarAreaBtn = screen.getByRole('button', { name: 'Radar area' });

      expect(yourLocBtn).toHaveAttribute('aria-pressed', 'true');
      expect(radarAreaBtn).toHaveAttribute('aria-pressed', 'false');

      await user.click(radarAreaBtn);
      expect(onWeatherTargetChange).toHaveBeenCalledWith('radar');

      await user.click(yourLocBtn);
      expect(onWeatherTargetChange).toHaveBeenCalledWith('user');
    });
  });
});
