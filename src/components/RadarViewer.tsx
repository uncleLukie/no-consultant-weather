import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  RadarImage,
  RadarRange,
  RadarOverlays,
  RadarMode,
  UserLocation,
} from '../types/radar';
import { fetchRadarImages, formatTimestamp, buildProductId } from '../utils/radarApi';
import { projectToRadarMap } from '../utils/radarProjection';
import RainLegend from './RainLegend';

export interface RadarViewerProps {
  baseId: string;
  isDarkMode: boolean;
  selectedRange: RadarRange;
  currentMode: RadarMode;
  dopplerProductId?: string;
  overlays: RadarOverlays;
  onError?: (error: string | null) => void;
  radarLat?: number;
  radarLng?: number;
  radarName?: string;
  userLocation?: UserLocation | null;
  onRequestCenterOnUser?: () => void;
}

export function RadarViewer({
  baseId,
  isDarkMode,
  selectedRange,
  currentMode,
  dopplerProductId,
  overlays,
  onError,
  radarLat,
  radarLng,
  radarName,
  userLocation,
  onRequestCenterOnUser,
}: RadarViewerProps) {
  const [images, setImages] = useState<RadarImage[]>([]);
  const [loadedProductId, setLoadedProductId] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [squareSize, setSquareSize] = useState<number | null>(null);

  const slotRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);

  // Generate current product ID based on mode and range
  const currentProductId = buildProductId(
    baseId,
    currentMode,
    selectedRange,
    dopplerProductId
  );

  // For overlays, always use the rain radar product ID (128km default for doppler)
  // Doppler products don't have overlay images, so we use the 128km rain radar overlays
  const overlayProductId =
    currentMode === 'doppler' ? `IDR${baseId}3` : currentProductId;

  const transparencyBaseUrl = `https://reg.bom.gov.au/products/radar_transparencies/${overlayProductId}`;

  // Observe outer flex slot to guarantee an exact 1:1 square matching BoM's 512x512 PNGs
  useEffect(() => {
    const el = slotRef.current;
    if (!el) return;

    const updateSize = (width: number, height: number) => {
      const nextSize = Math.floor(Math.min(width, height));
      if (nextSize > 0) {
        setSquareSize((prev) => (prev === nextSize ? prev : nextSize));
      }
    };

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          updateSize(entry.contentRect.width, entry.contentRect.height);
        }
      });
      observer.observe(el);

      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        updateSize(rect.width, rect.height);
      }

      return () => observer.disconnect();
    }

    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      updateSize(rect.width, rect.height);
    }
  }, []);

  // Reset image error flags when the active product or overlay changes
  useEffect(() => {
    setFailedUrls({});
  }, [currentProductId, overlayProductId]);

  // Fetch radar images with stale-request protection
  const loadImages = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);
    onError?.(null);

    try {
      const radarImages = await fetchRadarImages(currentProductId);
      if (requestId !== requestIdRef.current) return;
      setImages(radarImages);
      setLoadedProductId(currentProductId);
      setCurrentIndex(radarImages.length - 1); // Start with most recent
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      const errorMessage = 'Failed to load radar data. Please try again later.';
      onError?.(errorMessage);
      console.error(err);
    } finally {
      if (requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [currentProductId, onError]);

  // Fetch radar images on mount and when product changes
  useEffect(() => {
    loadImages();

    // Refresh every 5 minutes (radar updates every 5-10 minutes)
    const interval = setInterval(loadImages, 5 * 60 * 1000);

    return () => {
      clearInterval(interval);
    };
  }, [loadImages]);

  // Preload all frames cleanly so animation loops without flickering
  useEffect(() => {
    if (images.length === 0 || typeof Image === 'undefined') return;
    images.forEach((frame) => {
      const preloader = new Image();
      preloader.src = frame.url;
    });
  }, [images]);

  const activeImages = loadedProductId === currentProductId ? images : [];

  // Animation loop
  useEffect(() => {
    if (!isPlaying || activeImages.length === 0) return;

    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % activeImages.length);
    }, 500); // 500ms per frame for smooth animation

    return () => clearInterval(interval);
  }, [isPlaying, activeImages.length]);

  const handlePrevious = useCallback(() => {
    if (activeImages.length === 0) return;
    setCurrentIndex((prev) => (prev - 1 + activeImages.length) % activeImages.length);
  }, [activeImages.length]);

  const handleNext = useCallback(() => {
    if (activeImages.length === 0) return;
    setCurrentIndex((prev) => (prev + 1) % activeImages.length);
  }, [activeImages.length]);

  const handleLatest = useCallback(() => {
    // Refresh radar data to get latest images
    loadImages();
    // Pause playback so user can review latest frame
    setIsPlaying(false);
  }, [loadImages]);

  const handleImageError = useCallback((url: string) => {
    setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const currentImage = activeImages[currentIndex];

  // Project user location onto the 512x512 Azimuthal Equidistant radar frame
  const userProjection = useMemo(() => {
    if (
      !userLocation ||
      radarLat === undefined ||
      radarLng === undefined ||
      overlays.userLocation === false
    ) {
      return null;
    }

    return projectToRadarMap(
      userLocation.lat,
      userLocation.lng,
      radarLat,
      radarLng,
      selectedRange,
      currentMode
    );
  }, [
    userLocation,
    radarLat,
    radarLng,
    overlays.userLocation,
    selectedRange,
    currentMode,
  ]);

  const isPreciseLocation =
    userLocation?.source === 'gps' || userLocation?.source === 'manual';

  const labelVerticalClass =
    userProjection && userProjection.yPercent > 86
      ? 'bottom-full mb-1.5'
      : 'top-full mt-1.5';
  const labelHorizontalClass =
    userProjection && userProjection.xPercent < 15
      ? 'left-0'
      : userProjection && userProjection.xPercent > 85
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  const bgUrl = `${transparencyBaseUrl}.background.png`;
  const topoUrl = `${transparencyBaseUrl}.topography.png`;
  const catchUrl = `${transparencyBaseUrl}.catchments.png`;
  const rangeUrl = `${transparencyBaseUrl}.range.png`;
  const locUrl = `${transparencyBaseUrl}.locations.png`;

  const offmapLabel =
    userLocation && userProjection
      ? `📍 ${userLocation.name || 'You'} · ${userProjection.roundedDistanceKm} km ${userProjection.compass}`
      : '';
  const offmapAriaLabel =
    userLocation && userProjection
      ? radarName
        ? `${userLocation.name || 'Your location'} is ${userProjection.roundedDistanceKm} km ${userProjection.compass} of ${radarName}`
        : `${userLocation.name || 'Your location'} is ${userProjection.roundedDistanceKm} km ${userProjection.compass} off map`
      : '';

  return (
    <div className="h-full flex flex-col items-center">
      {/* Radar Image with Overlays - Exact 1:1 square container for 0-px pin alignment */}
      <div className="flex-1 w-full min-w-0 min-h-0 p-1 md:p-2 lg:p-4">
        <div
          ref={slotRef}
          className="relative w-full h-full min-w-0 min-h-0 flex items-center justify-center"
        >
          <div
            data-testid="radar-square-frame"
            className={`${
              squareSize !== null
                ? 'absolute inset-0 m-auto'
                : 'relative aspect-square w-full max-w-[512px]'
            } rounded shadow-2xl overflow-hidden ${
              isDarkMode ? 'bg-gray-900' : 'bg-gray-50'
            }`}
            style={
              squareSize !== null
                ? { width: `${squareSize}px`, height: `${squareSize}px` }
                : undefined
            }
          >
            {/* Subtle loading indicator overlay */}
            {isLoading && (
              <div className="absolute top-2 right-2 z-50 flex items-center gap-2 px-2 py-1 bg-black/50 backdrop-blur-sm rounded text-[10px] text-white">
                <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                Loading...
              </div>
            )}

            {/* Base layers - UNDER the radar image */}
            {overlays.background && !failedUrls[bgUrl] && (
              <img
                src={bgUrl}
                alt="Background overlay"
                onError={() => handleImageError(bgUrl)}
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                style={{ zIndex: 1, objectPosition: 'center' }}
              />
            )}
            {overlays.topography && !failedUrls[topoUrl] && (
              <img
                src={topoUrl}
                alt="Topography overlay"
                onError={() => handleImageError(topoUrl)}
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                style={{ zIndex: 2, objectPosition: 'center' }}
              />
            )}
            {overlays.catchments && !failedUrls[catchUrl] && (
              <img
                src={catchUrl}
                alt="Catchments overlay"
                onError={() => handleImageError(catchUrl)}
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                style={{ zIndex: 3, objectPosition: 'center' }}
              />
            )}

            {/* Radar image - the rain/doppler data */}
            {activeImages.length > 0 && currentImage && !failedUrls[currentImage.url] && (
              <img
                src={currentImage.url}
                alt={`Radar loop frame ${currentIndex + 1}`}
                onError={() => handleImageError(currentImage.url)}
                className="absolute inset-0 w-full h-full object-contain block"
                style={{ zIndex: 4, objectPosition: 'center' }}
              />
            )}

            {/* Top layers - ON TOP of the radar image */}
            {overlays.range && !failedUrls[rangeUrl] && (
              <img
                src={rangeUrl}
                alt="Range rings overlay"
                onError={() => handleImageError(rangeUrl)}
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                style={{ zIndex: 5, objectPosition: 'center' }}
              />
            )}
            {overlays.locations && !failedUrls[locUrl] && (
              <img
                src={locUrl}
                alt="Locations overlay"
                onError={() => handleImageError(locUrl)}
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                style={{ zIndex: 6, objectPosition: 'center' }}
              />
            )}

            {/* User Location Marker (in-bounds) */}
            {userLocation && userProjection && userProjection.isWithinBounds && (
              isPreciseLocation ? (
                <div
                  data-testid="user-location-marker"
                  data-location-precision="precise"
                  role="img"
                  aria-label={
                    userLocation.name
                      ? `Your location: ${userLocation.name}`
                      : 'Your location'
                  }
                  title={
                    userLocation.name
                      ? `Your location: ${userLocation.name}`
                      : 'Your location'
                  }
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
                  style={{
                    left: `${userProjection.xPercent}%`,
                    top: `${userProjection.yPercent}%`,
                    zIndex: 20,
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="absolute w-6 h-6 rounded-full animate-ping bg-blue-500/50 pointer-events-none"
                  />
                  <span
                    aria-hidden="true"
                    className="relative w-3 h-3 rounded-full bg-blue-600 ring-2 ring-white shadow-lg"
                  />
                  <span
                    className={`absolute ${labelVerticalClass} ${labelHorizontalClass} whitespace-nowrap pointer-events-none bg-gray-900/80 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded shadow`}
                  >
                    {userLocation.name ? `You · ${userLocation.name}` : 'You'}
                  </span>
                </div>
              ) : (
                <div
                  data-testid="user-location-marker"
                  data-location-precision="approximate"
                  role="img"
                  aria-label={`Estimated location: ${userLocation.name || 'Approximate area'}`}
                  title="Estimated location — tap 📍 for exact position"
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
                  style={{
                    left: `${userProjection.xPercent}%`,
                    top: `${userProjection.yPercent}%`,
                    zIndex: 20,
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="w-8 h-8 rounded-full border-2 border-dashed border-amber-400 bg-amber-400/15 flex items-center justify-center"
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white shadow" />
                  </span>
                  <span
                    className={`absolute ${labelVerticalClass} ${labelHorizontalClass} whitespace-nowrap pointer-events-none bg-gray-900/80 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded shadow`}
                  >
                    ~{userLocation.name || 'Est.'}
                  </span>
                </div>
              )
            )}

            {/* Off-map User Location Pill */}
            {userLocation && userProjection && !userProjection.isWithinBounds && (
              onRequestCenterOnUser ? (
                <button
                  type="button"
                  data-testid="user-location-offmap"
                  onClick={onRequestCenterOnUser}
                  title="Switch to your nearest radar or wider range"
                  aria-label={`${offmapAriaLabel}. Switch to your nearest radar or wider range`}
                  className="absolute top-2 left-2 z-30 px-2 py-1 bg-gray-900/75 hover:bg-gray-900/90 backdrop-blur-sm text-white text-[11px] font-medium rounded shadow transition cursor-pointer"
                >
                  {offmapLabel}
                </button>
              ) : (
                <div
                  data-testid="user-location-offmap"
                  aria-label={offmapAriaLabel}
                  className="absolute top-2 left-2 z-30 px-2 py-1 bg-gray-900/75 backdrop-blur-sm text-white text-[11px] font-medium rounded shadow"
                >
                  {offmapLabel}
                </div>
              )
            )}

            {/* Time and Frame Info Overlay */}
            <div className="absolute bottom-2 left-2 z-50 px-2 py-1 bg-black/40 backdrop-blur-sm rounded text-white text-xs md:text-sm">
              {activeImages.length > 0 && currentImage ? (
                <>
                  <div className="font-bold">{formatTimestamp(currentImage.timestamp)}</div>
                  <div className="opacity-80">
                    Frame {currentIndex + 1} / {activeImages.length}
                  </div>
                </>
              ) : (
                <div>Loading...</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Playback Controls - Minimal padding */}
      <div className="w-full lg:max-w-4xl px-2 py-1 flex items-center justify-center gap-1 md:gap-2 flex-wrap">
        <button
          onClick={handlePrevious}
          className="p-2 md:px-4 md:py-2 bg-blue-500 text-white rounded hover:bg-blue-600 transition text-sm font-medium"
          disabled={activeImages.length <= 1}
          title="Previous Frame"
        >
          <span className="md:hidden">◀</span>
          <span className="hidden md:inline">◀ Prev</span>
        </button>

        <button
          onClick={() => setIsPlaying(!isPlaying)}
          className="px-6 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition text-sm font-bold min-w-[100px]"
        >
          {isPlaying ? '⏸ Pause' : '▶ Play'}
        </button>

        <button
          onClick={handleNext}
          className="p-2 md:px-4 md:py-2 bg-blue-500 text-white rounded hover:bg-blue-600 transition text-sm font-medium"
          disabled={activeImages.length <= 1}
          title="Next Frame"
        >
          <span className="md:hidden">▶</span>
          <span className="hidden md:inline">Next ▶</span>
        </button>

        <button
          onClick={handleLatest}
          className="px-3 py-2 bg-green-600 text-white rounded hover:bg-green-700 transition text-sm font-medium"
          disabled={activeImages.length <= 1 || currentIndex === activeImages.length - 1}
        >
          Latest
        </button>
      </div>

      {/* Rain Rate Legend - Mobile/Tablet Only */}
      <div className="lg:hidden w-full px-4">
        <RainLegend isDarkMode={isDarkMode} inline={true} />
      </div>
    </div>
  );
}
