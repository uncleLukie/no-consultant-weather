import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { RadarViewer } from './RadarViewer';
import { RadarOverlays, UserLocation } from '../types/radar';
import { projectToRadarMap } from '../utils/radarProjection';

const MT_STAPYLTON = { lat: -27.7183, lng: 153.2403 };
const BRISBANE_CBD: UserLocation = {
  lat: -27.4698,
  lng: 153.0251,
  name: 'Brisbane',
  state: 'QLD',
  source: 'gps',
};
const SYDNEY_CBD: UserLocation = {
  lat: -33.8688,
  lng: 151.2093,
  name: 'Sydney',
  state: 'NSW',
  source: 'manual',
};

const defaultOverlays: RadarOverlays = {
  background: true,
  topography: true,
  catchments: true,
  range: true,
  locations: true,
  legend: true,
  userLocation: true,
};

describe('RadarViewer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const match = url.match(/\/api\/radar\/([^/?]+)/);
      const productId = match?.[1] ?? 'IDR663';
      return new Response(
        JSON.stringify({
          productId,
          images: [
            {
              url: `https://reg.bom.gov.au/radar/${productId}.T.202512040100.png`,
              timestamp: '202512040100',
            },
            {
              url: `https://reg.bom.gov.au/radar/${productId}.T.202512040106.png`,
              timestamp: '202512040106',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads and displays radar frames and transparency overlays', async () => {
    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
      />
    );

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });

    expect(screen.getByAltText('Background overlay')).toHaveAttribute(
      'src',
      'https://reg.bom.gov.au/products/radar_transparencies/IDR663.background.png'
    );
    expect(screen.getByAltText('Locations overlay')).toHaveAttribute(
      'src',
      'https://reg.bom.gov.au/products/radar_transparencies/IDR663.locations.png'
    );
    expect(screen.queryByTestId('user-location-marker')).not.toBeInTheDocument();
    expect(screen.queryByTestId('user-location-offmap')).not.toBeInTheDocument();
  });

  it('renders precise GPS location pin at exact Azimuthal Equidistant coordinates', async () => {
    const expected = projectToRadarMap(
      BRISBANE_CBD.lat,
      BRISBANE_CBD.lng,
      MT_STAPYLTON.lat,
      MT_STAPYLTON.lng,
      '128',
      'rain'
    );

    render(
      <RadarViewer
        baseId="66"
        isDarkMode={true}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
        radarLat={MT_STAPYLTON.lat}
        radarLng={MT_STAPYLTON.lng}
        radarName="Brisbane (Mt Stapylton)"
        userLocation={BRISBANE_CBD}
      />
    );

    const marker = screen.getByTestId('user-location-marker');
    expect(marker).toBeInTheDocument();
    expect(marker).toHaveAttribute('data-location-precision', 'precise');
    expect(marker).toHaveAttribute('aria-label', 'Your location: Brisbane');
    expect(marker.style.left).toBe(`${expected.xPercent}%`);
    expect(marker.style.top).toBe(`${expected.yPercent}%`);
    expect(marker.style.zIndex).toBe('20');
    expect(marker).toHaveTextContent('You · Brisbane');

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });
  });

  it('renders unnamed precise manual location pin with "You" label', async () => {
    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
        radarLat={MT_STAPYLTON.lat}
        radarLng={MT_STAPYLTON.lng}
        userLocation={{ lat: -27.4698, lng: 153.0251, source: 'manual' }}
      />
    );

    const marker = screen.getByTestId('user-location-marker');
    expect(marker).toHaveAttribute('data-location-precision', 'precise');
    expect(marker).toHaveAttribute('aria-label', 'Your location');
    expect(marker).toHaveTextContent('You');

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });
  });

  it('renders approximate IP/timezone location pin with dashed ring and tooltip', async () => {
    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
        radarLat={MT_STAPYLTON.lat}
        radarLng={MT_STAPYLTON.lng}
        userLocation={{
          lat: -27.4698,
          lng: 153.0251,
          name: 'Brisbane',
          source: 'ip',
        }}
      />
    );

    const marker = screen.getByTestId('user-location-marker');
    expect(marker).toHaveAttribute('data-location-precision', 'approximate');
    expect(marker).toHaveAttribute(
      'title',
      'Estimated location — tap 📍 for exact position'
    );
    expect(marker).toHaveAttribute('aria-label', 'Estimated location: Brisbane');
    expect(marker).toHaveTextContent('~Brisbane');

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });
  });

  it('uses ~Est. fallback label for unnamed approximate locations', async () => {
    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
        radarLat={MT_STAPYLTON.lat}
        radarLng={MT_STAPYLTON.lng}
        userLocation={{ lat: -27.4698, lng: 153.0251 }}
      />
    );

    const marker = screen.getByTestId('user-location-marker');
    expect(marker).toHaveAttribute('data-location-precision', 'approximate');
    expect(marker).toHaveTextContent('~Est.');

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });
  });

  it('uses 128km projection scale in doppler mode even when selectedRange is 64', async () => {
    const expectedDoppler = projectToRadarMap(
      BRISBANE_CBD.lat,
      BRISBANE_CBD.lng,
      MT_STAPYLTON.lat,
      MT_STAPYLTON.lng,
      '128',
      'doppler'
    );

    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="64"
        currentMode="doppler"
        dopplerProductId="IDR66I"
        overlays={defaultOverlays}
        radarLat={MT_STAPYLTON.lat}
        radarLng={MT_STAPYLTON.lng}
        userLocation={BRISBANE_CBD}
      />
    );

    const marker = screen.getByTestId('user-location-marker');
    expect(marker.style.left).toBe(`${expectedDoppler.xPercent}%`);
    expect(marker.style.top).toBe(`${expectedDoppler.yPercent}%`);

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });
  });

  it('hides user location pin and off-map pill when overlays.userLocation is false', async () => {
    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="128"
        currentMode="rain"
        overlays={{ ...defaultOverlays, userLocation: false }}
        radarLat={MT_STAPYLTON.lat}
        radarLng={MT_STAPYLTON.lng}
        userLocation={BRISBANE_CBD}
      />
    );

    expect(screen.queryByTestId('user-location-marker')).not.toBeInTheDocument();
    expect(screen.queryByTestId('user-location-offmap')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });
  });

  it('renders clickable off-map pill when user is outside radar bounds', async () => {
    const onCenter = vi.fn();
    const expected = projectToRadarMap(
      SYDNEY_CBD.lat,
      SYDNEY_CBD.lng,
      MT_STAPYLTON.lat,
      MT_STAPYLTON.lng,
      '128',
      'rain'
    );

    render(
      <RadarViewer
        baseId="66"
        isDarkMode={true}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
        radarLat={MT_STAPYLTON.lat}
        radarLng={MT_STAPYLTON.lng}
        radarName="Brisbane"
        userLocation={SYDNEY_CBD}
        onRequestCenterOnUser={onCenter}
      />
    );

    expect(screen.queryByTestId('user-location-marker')).not.toBeInTheDocument();

    const pill = screen.getByTestId('user-location-offmap');
    expect(pill.tagName).toBe('BUTTON');
    expect(pill).toHaveAttribute(
      'title',
      'Switch to your nearest radar or wider range'
    );
    expect(pill).toHaveTextContent(
      `📍 Sydney · ${expected.roundedDistanceKm} km ${expected.compass}`
    );

    fireEvent.click(pill);
    expect(onCenter).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });
  });

  it('renders static off-map pill when onRequestCenterOnUser is not provided', async () => {
    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
        radarLat={MT_STAPYLTON.lat}
        radarLng={MT_STAPYLTON.lng}
        userLocation={SYDNEY_CBD}
      />
    );

    const pill = screen.getByTestId('user-location-offmap');
    expect(pill.tagName).toBe('DIV');
    expect(pill).toHaveTextContent(/📍 Sydney · \d+ km S/);

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });
  });

  it('enforces exact 1:1 square dimensions via ResizeObserver', async () => {
    let observerCallback: ResizeObserverCallback | null = null;
    const disconnect = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCallback = cb;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = disconnect;
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
        radarLat={MT_STAPYLTON.lat}
        radarLng={MT_STAPYLTON.lng}
        userLocation={BRISBANE_CBD}
      />
    );

    act(() => {
      observerCallback?.(
        [
          {
            contentRect: { width: 900, height: 612.8 } as DOMRectReadOnly,
          } as ResizeObserverEntry,
        ],
        {} as ResizeObserver
      );
    });

    const frame = screen.getByTestId('radar-square-frame');
    expect(frame.style.width).toBe('612px');
    expect(frame.style.height).toBe('612px');

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });

    vi.unstubAllGlobals();
  });

  it('hides an overlay cleanly if its image fails to load', async () => {
    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
      />
    );

    const catchmentsImg = screen.getByAltText('Catchments overlay');
    fireEvent.error(catchmentsImg);

    expect(screen.queryByAltText('Catchments overlay')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByAltText(/Radar loop frame/i)).toBeInTheDocument();
    });
  });

  it('notifies onError when radar image fetch fails', async () => {
    const onError = vi.fn();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'BoM unavailable' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    render(
      <RadarViewer
        baseId="66"
        isDarkMode={false}
        selectedRange="128"
        currentMode="rain"
        overlays={defaultOverlays}
        onError={onError}
      />
    );

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith(
        'Failed to load radar data. Please try again later.'
      );
    });

    consoleSpy.mockRestore();
  });
});
