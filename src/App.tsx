import React from 'react';
import { createRoot } from 'react-dom/client';
import * as maplibregl from 'maplibre-gl';
import { type GeoJSONSource, type Map, type MapMouseEvent } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { CalendarDays, ChevronLeft, ChevronRight, CircleUserRound, Compass, Crosshair, Eye, EyeOff, Layers, LocateFixed, Minus, PanelLeftClose, Palette, Plus, RefreshCw, X } from 'lucide-react';
import { AccountArchiveDrawer } from './account/AccountArchiveDrawer';
import { GpxTrackEditor } from './account/GpxTrackEditor';
import { formatTrackDate, getTrackDateIso } from './account/trackDate';
import { buildTrackFeatures, getActiveDraft, getTrackVisibleBbox } from './account/trackEditing';
import { clusterMushroomFeatures } from './account/mushroomClusters';
import type { CloudMapTrack } from './account/types';
import { useAccountSession } from './account/useAccountSession';
import { useAccountLifecycle } from './account/useAccountLifecycle';
import { IndexAccessNotice } from './IndexAccessNotice';
import { IndexAnalysisDrawer } from './indexData/IndexAnalysisDrawer';
import { IndexPopupContent } from './indexData/IndexPopupContent';
import { INDEX_LEGEND_STOPS } from './indexLegend';
import { filterTileSetsForIndexAccess } from './indexAccess';
import { DEFAULT_TILE_SET, getAvailableTileSets, tileUrl } from './supabaseTiles';
import { BASE_MAP_MAX_ZOOM, PLACE_LABEL_LAYER_ID, SATELLITE_STYLE } from './mapStyle';
import { installTouchLongPress } from './mapLongPress';
import { useMapSelectionMarker } from './useMapSelectionMarker';
import { forecastTileUrl } from './forecast/client';
import { canAccessForecast } from './forecast/types';
import { useForecast } from './forecast/useForecast';
import { ForecastInfo } from './forecast/ForecastInfo';
import { formatShortDate } from './pointDetails/formatters';
import './forecast/forecast.css';
import { PointDetailsDrawer } from './pointDetails/PointDetailsDrawer';
import type { MapPoint } from './pointDetails/types';
import type { ActiveLayer, LocationStatus, Species, TileSet } from './types';

const DEFAULT_CENTER: [number, number] = [11.05, 46.18];
const TILE_SOURCE_ID = 'funghi-index-source';
const TILE_LAYER_ID = 'funghi-index-layer';
const USER_SOURCE_ID = 'user-location-source';
const USER_LAYER_ID = 'user-location-layer';
const GPX_SOURCE_ID = 'cloud-gpx-source';
const GPX_EXCLUDED_LAYER_ID = 'cloud-gpx-excluded';
const GPX_OUTLINE_LAYER_ID = 'cloud-gpx-outline';
const GPX_LAYER_ID = 'cloud-gpx-line';
const GPX_CLOUD_MARKERS_LAYER_ID = 'cloud-gpx-cloud-markers';
const GPX_MIXED_MARKER_LAYER_ID = 'cloud-gpx-mixed-markers';
const GPX_CLOUD_MARKER_LABELS_LAYER_ID = 'cloud-gpx-cloud-marker-labels';
const GPX_MIXED_PORCINI_LABELS_LAYER_ID = 'cloud-gpx-mixed-porcini-labels';
const GPX_MIXED_FINFELLI_LABELS_LAYER_ID = 'cloud-gpx-mixed-finferli-labels';
const GPX_SELECTED_POINT_LAYER_ID = 'cloud-gpx-selected-point';
const GPX_ENDPOINTS_LAYER_ID = 'cloud-gpx-endpoints';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

function ensureMixedMushroomMarkerImage(map: Map) {
  const imageId = 'cloud-gpx-mixed-mushroom-marker';
  const canvas = document.createElement('canvas');
  canvas.width = 104;
  canvas.height = 56;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const drawCapsule = () => {
    context.beginPath();
    context.roundRect(4, 4, 96, 48, 24);
  };
  context.save();
  drawCapsule();
  context.clip();
  context.fillStyle = '#8b5e3c';
  context.fillRect(0, 0, 52, 56);
  context.fillStyle = '#ffd21f';
  context.fillRect(52, 0, 52, 56);
  context.restore();
  drawCapsule();
  context.lineWidth = 3;
  context.strokeStyle = '#fff';
  context.stroke();
  const image = context.getImageData(0, 0, 104, 56);
  if (map.hasImage(imageId)) map.updateImage(imageId, image);
  else map.addImage(imageId, image, { pixelRatio: 2 });
  return imageId;
}

const OPACITY_STEPS = [25, 50, 75, 100] as const;
function uniqueDates(tileSets: TileSet[]): string[] {
  return [...new Set(tileSets.map((tileSet) => tileSet.date))];
}

function versionsForDate(tileSets: TileSet[], date: string): string[] {
  return tileSets.filter((tileSet) => tileSet.date === date).map((tileSet) => tileSet.version);
}

function parseTileDate(date: string): Date | null {
  const match = date.match(/^(\d{4})[-_](\d{2})[-_](\d{2})$/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function calendarKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function normalizeDateKey(date: string): string {
  return date.replace(/_/g, '-');
}

function monthLabel(date: Date): string {
  return new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(date);
}

function buildCalendarDays(monthDate: Date) {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const daysBefore = (first.getDay() + 6) % 7;
  const daysAfter = 6 - ((last.getDay() + 6) % 7);
  const start = new Date(year, month, 1 - daysBefore);
  const total = daysBefore + last.getDate() + daysAfter;

  return Array.from({ length: total }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return {
      date: day,
      key: calendarKey(day),
      inCurrentMonth: day.getMonth() === month,
    };
  });
}

function locationMessage(status: LocationStatus): string {
  switch (status) {
    case 'loading':
      return 'Ricerca posizione';
    case 'ready':
      return 'Posizione centrata';
    case 'denied':
      return 'Permesso posizione negato';
    case 'error':
      return 'Posizione non disponibile';
    case 'unsupported':
      return 'Geolocalizzazione non supportata';
    default:
      return 'Posizione non richiesta';
  }
}

function App() {
  const mapContainerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<Map | null>(null);
  const [mapReady, setMapReady] = React.useState(false);
  const [clusterZoom, setClusterZoom] = React.useState(9);
  const [selectedMapPoint, setSelectedMapPoint] = React.useState<MapPoint | null>(null);
  const [detailsPoint, setDetailsPoint] = React.useState<MapPoint | null>(null);
  const [analysisPoint, setAnalysisPoint] = React.useState<MapPoint | null>(null);
  useMapSelectionMarker(mapReady ? mapRef.current : null, selectedMapPoint);
  const [accountArchiveOpen, setAccountArchiveOpen] = React.useState(
    () => new URLSearchParams(window.location.search).get('account') === '1',
  );
  const accountSession = useAccountSession();
  const accountLifecycle = useAccountLifecycle(accountSession.session, accountSession.loading);
  const indexAccessReady = !accountSession.loading && !accountLifecycle.loading;
  const fullIndexAccess = Boolean(accountSession.session && accountLifecycle.fullAccess);
  const forecastAllowed = canAccessForecast(Boolean(accountSession.session), accountSession.loading || accountLifecycle.loading || Boolean(accountLifecycle.error), accountLifecycle.access);
  const { state: forecastState, retry: refreshForecast } = useForecast(forecastAllowed);
  const forecast = forecastState.status === 'success' ? forecastState.data : null;
  const [indexMode, setIndexMode] = React.useState<'official' | 'forecast'>('official');
  const [forecastDate, setForecastDate] = React.useState('');
  const showingForecast = forecastAllowed && indexMode === 'forecast';
  const todayInItaly = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
  const selectedForecastDate = forecast?.manifest.dates.includes(forecastDate) ? forecastDate : forecast?.manifest.dates.find(date => date >= todayInItaly) ?? forecast?.manifest.dates.at(-1) ?? '';
  React.useEffect(() => { if (!forecastAllowed) setIndexMode('official'); }, [forecastAllowed]);
  const [accessNoticeOpen, setAccessNoticeOpen] = React.useState(false);
  const accessNoticeKeyRef = React.useRef<string | null>(null);
  const [cloudTracks, setCloudTracks] = React.useState<CloudMapTrack[]>([]);
  const [hiddenCloudTrackIds, setHiddenCloudTrackIds] = React.useState<Set<string>>(() => new Set());
  const [editingTrackId, setEditingTrackId] = React.useState<string | null>(null);
  const [selectedEditPointIndex, setSelectedEditPointIndex] = React.useState<number | null>(null);
  const cloudTracksRef = React.useRef<CloudMapTrack[]>([]);
  const editingTrackIdRef = React.useRef<string | null>(null);

  const [activeLayer, setActiveLayer] = React.useState<ActiveLayer>('off');
  const [allTileSets, setAllTileSets] = React.useState<TileSet[]>([]);
  const [tileSets, setTileSets] = React.useState<TileSet[]>([]);
  const [selectedDate, setSelectedDate] = React.useState(DEFAULT_TILE_SET.date);
  const [selectedVersion, setSelectedVersion] = React.useState(DEFAULT_TILE_SET.version);
  const [opacityPercent, setOpacityPercent] = React.useState<(typeof OPACITY_STEPS)[number]>(75);
  const [tilesLoading, setTilesLoading] = React.useState(true);
  const [tilesError, setTilesError] = React.useState<string | null>(null);
  const [locationStatus, setLocationStatus] = React.useState<LocationStatus>('idle');
  const [calendarOpen, setCalendarOpen] = React.useState(false);
  const [panelOpen, setPanelOpen] = React.useState(() => !window.matchMedia('(max-width: 640px)').matches);
  const [legendOpen, setLegendOpen] = React.useState(false);
  const [calendarMonth, setCalendarMonth] = React.useState(() => parseTileDate(DEFAULT_TILE_SET.date) ?? new Date());

  const selectedTileSet = React.useMemo<TileSet>(
    () => ({ date: selectedDate, version: selectedVersion }),
    [selectedDate, selectedVersion],
  );
  const availableDates = React.useMemo(() => uniqueDates(tileSets), [tileSets]);
  const availableVersions = React.useMemo(
    () => versionsForDate(tileSets, selectedDate),
    [selectedDate, tileSets],
  );
  const selectedTileIndex = React.useMemo(
    () => tileSets.findIndex((tileSet) => tileSet.date === selectedDate && tileSet.version === selectedVersion),
    [selectedDate, selectedVersion, tileSets],
  );
  const availableDateKeys = React.useMemo(
    () => new Set(tileSets.map((tileSet) => normalizeDateKey(tileSet.date))),
    [tileSets],
  );
  const restrictedDateKeys = React.useMemo(
    () => new Set(
      !fullIndexAccess
        ? allTileSets
          .map((tileSet) => normalizeDateKey(tileSet.date))
          .filter((date) => !availableDateKeys.has(date))
        : [],
    ),
    [allTileSets, availableDateKeys, fullIndexAccess],
  );
  const calendarDays = React.useMemo(() => buildCalendarDays(calendarMonth), [calendarMonth]);
  const opacity = opacityPercent / 100;

  React.useEffect(() => {
    const mobileViewport = window.matchMedia('(max-width: 640px)');
    const handleViewportChange = (event: MediaQueryListEvent) => {
      if (!event.matches) return;
      setPanelOpen(false);
      setLegendOpen(false);
    };
    mobileViewport.addEventListener('change', handleViewportChange);
    return () => mobileViewport.removeEventListener('change', handleViewportChange);
  }, []);
  React.useEffect(() => { cloudTracksRef.current = cloudTracks; }, [cloudTracks]);
  React.useEffect(() => { editingTrackIdRef.current = editingTrackId; }, [editingTrackId]);
  React.useEffect(() => {
    const canvas = mapRef.current?.getCanvas();
    if (canvas) canvas.style.cursor = editingTrackId ? 'crosshair' : '';
  }, [editingTrackId]);

  const loadTileSets = React.useCallback(async (signal?: AbortSignal) => {
    if (!indexAccessReady) return;
    setTilesLoading(true);
    setTilesError(null);

    try {
      const available = await getAvailableTileSets(signal);
      if (available.length === 0) {
        throw new Error('Nessun tileset valido trovato in tiles/');
      }

      const allowed = filterTileSetsForIndexAccess(available, fullIndexAccess);
      if (allowed.length === 0) {
        throw new Error('Nessuna data indice disponibile per il livello di accesso corrente.');
      }

      const latest = allowed[0];
      setAllTileSets(available);
      setTileSets(allowed);
      setSelectedDate(latest.date);
      setSelectedVersion(latest.version);
      setCalendarMonth(parseTileDate(latest.date) ?? new Date());
    } catch (error) {
      if (signal?.aborted) return;
      setAllTileSets([]);
      setTileSets([]);
      setSelectedDate(DEFAULT_TILE_SET.date);
      setSelectedVersion(DEFAULT_TILE_SET.version);
      setTilesError(error instanceof Error ? error.message : 'Errore caricamento tiles');
    } finally {
      if (!signal?.aborted) setTilesLoading(false);
    }
  }, [fullIndexAccess, indexAccessReady]);

  React.useEffect(() => {
    const controller = new AbortController();
    if (indexAccessReady) void loadTileSets(controller.signal);
    return () => controller.abort();
  }, [indexAccessReady, loadTileSets]);

  React.useEffect(() => {
    if (!indexAccessReady) return;
    if (fullIndexAccess) {
      accessNoticeKeyRef.current = null;
      setAccessNoticeOpen(false);
      return;
    }

    const access = accountLifecycle.access;
    const key = accountSession.session
      ? `${accountSession.session.user.id}:${access?.account_state ?? 'unknown'}:${access?.restriction_reason ?? 'unknown'}`
      : 'guest';
    if (accessNoticeKeyRef.current === key) return;
    accessNoticeKeyRef.current = key;
    setAccessNoticeOpen(true);
  }, [accountLifecycle.access, accountSession.session, fullIndexAccess, indexAccessReady]);

  React.useEffect(() => {
    if (!fullIndexAccess) setAnalysisPoint(null);
  }, [fullIndexAccess]);

  React.useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: SATELLITE_STYLE,
      center: DEFAULT_CENTER,
      zoom: 9,
      minZoom: 6,
      maxZoom: BASE_MAP_MAX_ZOOM,
      attributionControl: { compact: true },
    });
    // Keep wheel behavior conservative, while making precision-trackpad zoom
    // feel closer to the map interaction users expect on desktop.
    map.scrollZoom.setZoomRate(1 / 50);

    const updateClusterZoom = () => {
      const nextZoom = Math.floor(map.getZoom());
      setClusterZoom((current) => current === nextZoom ? current : nextZoom);
    };
    map.on('load', () => {
      updateClusterZoom();
      setMapReady(true);
    });
    map.on('zoomend', updateClusterZoom);
    let suppressMapClickUntil = 0;
    const selectNearestEditingPoint = (screenPoint: { x: number; y: number }, threshold: number): boolean => {
      const trackId = editingTrackIdRef.current;
      const track = trackId ? cloudTracksRef.current.find((candidate) => candidate.id === trackId) : null;
      if (!track) return false;
      const draft = getActiveDraft(track);
      let nearestIndex: number | null = null;
      let nearestDistance = Number.POSITIVE_INFINITY;
      for (const point of track.data.trackPoints) {
        if (point.pointIndex < draft.trimStart || point.pointIndex > draft.trimEnd) continue;
        const projected = map.project(point.coordinate);
        const distance = Math.hypot(projected.x - screenPoint.x, projected.y - screenPoint.y);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = point.pointIndex;
        }
      }
      if (nearestIndex === null || nearestDistance > threshold) return false;
      setSelectedEditPointIndex(nearestIndex);
      setSelectedMapPoint(null);
      return true;
    };
    map.on('click', (event: MapMouseEvent) => {
      if (Date.now() < suppressMapClickUntil) return;
      if (editingTrackIdRef.current) {
        selectNearestEditingPoint(event.point, 30);
        return;
      }
      setSelectedMapPoint(null);
    });
    map.on('contextmenu', (event: MapMouseEvent) => {
      event.originalEvent.preventDefault();
      setSelectedMapPoint({ longitude: event.lngLat.lng, latitude: event.lngLat.lat });
    });

    const canvas = map.getCanvas();
    const removeLongPress = installTouchLongPress(canvas, ({ clientX, clientY }) => {
      suppressMapClickUntil = Date.now() + 1_000;
      const bounds = canvas.getBoundingClientRect();
      const screenPoint = { x: clientX - bounds.left, y: clientY - bounds.top };
      if (editingTrackIdRef.current) {
        selectNearestEditingPoint(screenPoint, 38);
        return;
      }
      const lngLat = map.unproject([screenPoint.x, screenPoint.y]);
      setSelectedMapPoint({ longitude: lngLat.lng, latitude: lngLat.lat });
    });
    mapRef.current = map;

    return () => {
      removeLongPress();
      map.off('zoomend', updateClusterZoom);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedMapPoint) return;

    const container = document.createElement('div');
    const popup = new maplibregl.Popup({
      className: 'coordinate-map-popup',
      closeButton: false,
      closeOnClick: false,
      maxWidth: 'none',
      offset: 14,
    })
      .setLngLat([selectedMapPoint.longitude, selectedMapPoint.latitude])
      .setDOMContent(container)
      .addTo(map);
    const root = createRoot(container);
    root.render(
      <IndexPopupContent
        point={selectedMapPoint}
        onClose={() => popup.remove()}
        onShowData={() => {
          setAccountArchiveOpen(false);
          setAnalysisPoint(null);
          setDetailsPoint(selectedMapPoint);
        }}
        onShowAnalysis={() => {
          if (!fullIndexAccess) {
            setAccessNoticeOpen(true);
            return;
          }
          setAccountArchiveOpen(false);
          setDetailsPoint(null);
          setAnalysisPoint(selectedMapPoint);
        }}
        onShowAccessNotice={() => setAccessNoticeOpen(true)}
        fullIndexAccess={fullIndexAccess}
      />,
    );

    let cleaningUp = false;
    popup.on('close', () => {
      if (!cleaningUp) setSelectedMapPoint(null);
    });

    return () => {
      cleaningUp = true;
      root.unmount();
      popup.remove();
    };
  }, [fullIndexAccess, mapReady, selectedMapPoint]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (map.getLayer(TILE_LAYER_ID)) map.removeLayer(TILE_LAYER_ID);
    if (map.getSource(TILE_SOURCE_ID)) map.removeSource(TILE_SOURCE_ID);

    if (activeLayer === 'off' || !selectedDate || !selectedVersion) return;

    if (showingForecast && (!forecast || !selectedForecastDate || activeLayer !== 'porcini')) return;
    const species = activeLayer as Species;
    map.addSource(TILE_SOURCE_ID, {
      type: 'raster',
      tiles: [showingForecast ? forecastTileUrl(forecast!, selectedForecastDate) : tileUrl(species, selectedTileSet)],
      tileSize: 256,
      minzoom: showingForecast ? forecast!.manifest.tile_zooms[0] : 3,
      maxzoom: showingForecast ? forecast!.manifest.tile_zooms[1] : 13,
      bounds: showingForecast ? [forecast!.manifest.bbox.west, forecast!.manifest.bbox.south, forecast!.manifest.bbox.east, forecast!.manifest.bbox.north] : undefined,
    });
    map.addLayer({
      id: TILE_LAYER_ID,
      type: 'raster',
      source: TILE_SOURCE_ID,
      paint: {
        'raster-opacity': opacity,
      },
    }, map.getLayer(GPX_EXCLUDED_LAYER_ID) ? GPX_EXCLUDED_LAYER_ID : PLACE_LABEL_LAYER_ID);
  }, [activeLayer, mapReady, selectedDate, selectedTileSet, selectedVersion, showingForecast, forecast, selectedForecastDate]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer(TILE_LAYER_ID)) return;
    map.setPaintProperty(TILE_LAYER_ID, 'raster-opacity', opacity);
  }, [mapReady, opacity]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const visibleCloudTracks = cloudTracks.filter((track) => !hiddenCloudTrackIds.has(track.id));
    const selectedEditingTrack = editingTrackId ? cloudTracks.find((track) => track.id === editingTrackId) : null;
    const selectedEditingCoordinate = selectedEditingTrack && selectedEditPointIndex !== null
      ? selectedEditingTrack.data.trackPoints.find((point) => point.pointIndex === selectedEditPointIndex)?.coordinate
      : undefined;
    // Keep each route's palette position stable while another route is hidden.
    const trackFeatures = cloudTracks.flatMap((track, index) => (
      hiddenCloudTrackIds.has(track.id) ? [] : buildTrackFeatures(track, index)
    ));
    const mushroomMarkers = clusterMushroomFeatures(trackFeatures as Parameters<typeof clusterMushroomFeatures>[0], clusterZoom);
    const collection: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        ...trackFeatures.filter((feature) => feature.properties?.kind !== 'finding' && feature.properties?.kind !== 'cloud-marker'),
        ...mushroomMarkers,
        ...(selectedEditingCoordinate ? [{
          type: 'Feature' as const,
          properties: { kind: 'selected-edit-point', pointIndex: selectedEditPointIndex },
          geometry: { type: 'Point' as const, coordinates: selectedEditingCoordinate },
        }] : []),
      ],
    };
    const layerIds = [GPX_SELECTED_POINT_LAYER_ID, GPX_MIXED_FINFELLI_LABELS_LAYER_ID, GPX_MIXED_PORCINI_LABELS_LAYER_ID, GPX_CLOUD_MARKER_LABELS_LAYER_ID, GPX_MIXED_MARKER_LAYER_ID, GPX_CLOUD_MARKERS_LAYER_ID, GPX_ENDPOINTS_LAYER_ID, GPX_LAYER_ID, GPX_OUTLINE_LAYER_ID, GPX_EXCLUDED_LAYER_ID];
    if (visibleCloudTracks.length === 0) {
      layerIds.forEach((id) => { if (map.getLayer(id)) map.removeLayer(id); });
      if (map.getSource(GPX_SOURCE_ID)) map.removeSource(GPX_SOURCE_ID);
      return;
    }
    const source = map.getSource(GPX_SOURCE_ID) as GeoJSONSource | undefined;
    if (source) { source.setData(collection); return; }
    map.addSource(GPX_SOURCE_ID, { type: 'geojson', data: collection });
    const keptFilter: maplibregl.FilterSpecification = ['==', ['get', 'kind'], 'kept-line'];
    map.addLayer({ id: GPX_EXCLUDED_LAYER_ID, type: 'line', source: GPX_SOURCE_ID, filter: ['==', ['get', 'kind'], 'excluded-line'], paint: { 'line-color': '#c9cfca', 'line-width': 3, 'line-opacity': 0.65, 'line-dasharray': [1.4, 1.4] } }, PLACE_LABEL_LAYER_ID);
    map.addLayer({ id: GPX_OUTLINE_LAYER_ID, type: 'line', source: GPX_SOURCE_ID, filter: keptFilter, paint: { 'line-color': '#102016', 'line-width': 5, 'line-opacity': 0.85 } }, PLACE_LABEL_LAYER_ID);
    map.addLayer({ id: GPX_LAYER_ID, type: 'line', source: GPX_SOURCE_ID, filter: keptFilter, paint: { 'line-color': ['match', ['%', ['get', 'colorIndex'], 4], 0, '#79e06e', 1, '#56b4ff', 2, '#d99cff', '#ffd166'], 'line-width': 3, 'line-opacity': 0.95 } }, PLACE_LABEL_LAYER_ID);
    const mushroomFilter: maplibregl.FilterSpecification = ['==', ['get', 'kind'], 'mushroom-marker'];
    map.addLayer({ id: GPX_CLOUD_MARKERS_LAYER_ID, type: 'circle', source: GPX_SOURCE_ID, filter: ['all', mushroomFilter, ['!=', ['get', 'markerSpecies'], 'mixed']], paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'count'], 1, 9, 2, 11, 8, 14, 20, 17], 'circle-color': ['match', ['get', 'markerSpecies'], 'porcini', '#8b5e3c', '#ffd21f'], 'circle-stroke-width': 2, 'circle-stroke-color': '#fff', 'circle-opacity': 0.98 } });
    const mixedMarkerImage = ensureMixedMushroomMarkerImage(map);
    if (mixedMarkerImage) map.addLayer({ id: GPX_MIXED_MARKER_LAYER_ID, type: 'symbol', source: GPX_SOURCE_ID, filter: ['all', mushroomFilter, ['==', ['get', 'markerSpecies'], 'mixed']], layout: { 'icon-image': mixedMarkerImage, 'icon-size': ['interpolate', ['linear'], ['get', 'count'], 2, 0.94, 8, 1.08, 20, 1.24], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    map.addLayer({ id: GPX_CLOUD_MARKER_LABELS_LAYER_ID, type: 'symbol', source: GPX_SOURCE_ID, filter: ['all', mushroomFilter, ['!=', ['get', 'markerSpecies'], 'mixed']], layout: { 'text-field': ['get', 'countLabel'], 'text-size': 10, 'text-allow-overlap': true, 'text-ignore-placement': true, 'text-justify': 'center' }, paint: { 'text-color': ['match', ['get', 'markerSpecies'], 'finferli', '#2b1d00', '#fff'], 'text-halo-width': 0.6, 'text-halo-color': ['match', ['get', 'markerSpecies'], 'finferli', '#fff3a7', '#35213b'] } });
    const mixedFilter: maplibregl.FilterSpecification = ['all', mushroomFilter, ['==', ['get', 'markerSpecies'], 'mixed']];
    map.addLayer({ id: GPX_MIXED_PORCINI_LABELS_LAYER_ID, type: 'symbol', source: GPX_SOURCE_ID, filter: mixedFilter, layout: { 'text-field': ['get', 'porciniLabel'], 'text-size': 9, 'text-offset': [-1.35, 0], 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': '#fff', 'text-halo-width': 0.6, 'text-halo-color': '#553421' } });
    map.addLayer({ id: GPX_MIXED_FINFELLI_LABELS_LAYER_ID, type: 'symbol', source: GPX_SOURCE_ID, filter: mixedFilter, layout: { 'text-field': ['get', 'finferliLabel'], 'text-size': 9, 'text-offset': [1.35, 0], 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': '#2b1d00', 'text-halo-width': 0.6, 'text-halo-color': '#fff3a7' } });
    map.addLayer({ id: GPX_SELECTED_POINT_LAYER_ID, type: 'circle', source: GPX_SOURCE_ID, filter: ['==', ['get', 'kind'], 'selected-edit-point'], paint: { 'circle-radius': 6, 'circle-color': '#ffffff', 'circle-opacity': 0.92, 'circle-stroke-width': 3, 'circle-stroke-color': '#1677ff' } });
    map.addLayer({ id: GPX_ENDPOINTS_LAYER_ID, type: 'symbol', source: GPX_SOURCE_ID, filter: ['in', ['get', 'kind'], ['literal', ['start', 'end']]], layout: { 'text-field': '■', 'text-size': 14, 'text-allow-overlap': true }, paint: { 'text-color': ['match', ['get', 'kind'], 'start', '#00d94f', '#ff2f3d'], 'text-halo-width': 1.5, 'text-halo-color': '#ffffff' } });
  }, [cloudTracks, clusterZoom, editingTrackId, hiddenCloudTrackIds, mapReady, selectedEditPointIndex]);

  React.useEffect(() => {
    if (!accountSession.session || !accountLifecycle.fullAccess) {
      setCloudTracks([]);
      setHiddenCloudTrackIds(new Set());
      setEditingTrackId(null);
      setSelectedEditPointIndex(null);
    }
  }, [accountLifecycle.fullAccess, accountSession.session]);

  const showCloudTrack = React.useCallback((track: CloudMapTrack) => {
    setCloudTracks((current) => [...current.filter((item) => item.id !== track.id), track]);
    setHiddenCloudTrackIds((current) => {
      const next = new Set(current);
      next.delete(track.id);
      return next;
    });
  }, []);

  const beginEditingTrack = React.useCallback((track: CloudMapTrack) => {
    setCloudTracks((current) => [...current.filter((item) => item.id !== track.id), track]);
    setHiddenCloudTrackIds((current) => {
      const next = new Set(current);
      next.delete(track.id);
      return next;
    });
    setSelectedEditPointIndex(null);
    setEditingTrackId(track.id);
  }, []);

  const focusCloudTrack = React.useCallback((track: CloudMapTrack) => {
    const map = mapRef.current; if (!map) return;
    const [west, south, east, north] = getTrackVisibleBbox(track);
    if (west === east && south === north) map.easeTo({ center: [west, south], zoom: Math.max(map.getZoom(), 14), duration: 700 });
    else map.fitBounds([[west, south], [east, north]], { padding: 70, maxZoom: 15, duration: 700 });
  }, []);
  const selectDate = (date: string) => {
    setSelectedDate(date);
    const nextVersion = versionsForDate(tileSets, date)[0] ?? DEFAULT_TILE_SET.version;
    setSelectedVersion(nextVersion);
    setCalendarMonth(parseTileDate(date) ?? calendarMonth);
  };

  const selectTileSet = (tileSet: TileSet) => {
    setSelectedDate(tileSet.date);
    setSelectedVersion(tileSet.version);
    setCalendarMonth(parseTileDate(tileSet.date) ?? calendarMonth);
  };

  const moveDataset = (direction: -1 | 1) => {
    if (tileSets.length === 0) return;
    const currentIndex = selectedTileIndex >= 0 ? selectedTileIndex : 0;
    const nextIndex = currentIndex + direction;
    if (nextIndex < 0 || nextIndex >= tileSets.length) return;
    selectTileSet(tileSets[nextIndex]);
  };

  const moveCalendarMonth = (direction: -1 | 1) => {
    setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + direction, 1));
  };

  const selectCalendarDay = (key: string) => {
    const tileSet = tileSets.find((candidate) => normalizeDateKey(candidate.date) === key);
    if (!tileSet) return;
    selectTileSet(tileSet);
    setCalendarOpen(false);
  };

  const locateUser = () => {
    const map = mapRef.current;

    if (!navigator.geolocation) {
      setLocationStatus('unsupported');
      return;
    }

    setLocationStatus('loading');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lngLat: [number, number] = [position.coords.longitude, position.coords.latitude];
        setLocationStatus('ready');

        if (!map || !mapReady) return;

        const feature = {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: lngLat },
          properties: {},
        };

        if (map.getSource(USER_SOURCE_ID)) {
          (map.getSource(USER_SOURCE_ID) as GeoJSONSource).setData(feature);
        } else {
          map.addSource(USER_SOURCE_ID, { type: 'geojson', data: feature });
          map.addLayer({
            id: USER_LAYER_ID,
            type: 'circle',
            source: USER_SOURCE_ID,
            paint: {
              'circle-radius': 7,
              'circle-color': '#5fc7ff',
              'circle-stroke-width': 3,
              'circle-stroke-color': '#ffffff',
            },
          });
        }

        map.easeTo({ center: lngLat, zoom: Math.max(map.getZoom(), 12), duration: 900 });
      },
      (error) => {
        setLocationStatus(error.code === error.PERMISSION_DENIED ? 'denied' : 'error');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };

  const zoomMap = (direction: 1 | -1) => {
    const map = mapRef.current;
    if (!map) return;
    if (direction > 0) map.zoomIn({ duration: 180 });
    else map.zoomOut({ duration: 180 });
  };

  const orientMapNorth = () => {
    mapRef.current?.resetNorth({ duration: 180 });
  };
  const editingTrack = cloudTracks.find((track) => track.id === editingTrackId) ?? null;

  return (
    <main className="app-shell">
      <div ref={mapContainerRef} className="map-canvas" />
      <nav className="map-legal-links" aria-label="Documenti legali">
        <a href="/termini/">Termini</a>
        <a href="/privacy/">Privacy</a>
        <a href="/account-e-dati/">Account e dati</a>
        <a href="/elimina-account/">Elimina account</a>
      </nav>
      <a className="app-banner" href="/" aria-label="Torna alla home di FunghiTracker">
        <span>FunghiTracker</span>
        <small>Mappa</small>
      </a>
      <nav className="map-camera-controls" aria-label="Controlli mappa">
        <div className="map-camera-cluster">
          <button type="button" onClick={() => zoomMap(1)} title="Aumenta zoom" aria-label="Aumenta zoom">
            <Plus size={18} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => zoomMap(-1)} title="Riduci zoom" aria-label="Riduci zoom">
            <Minus size={18} aria-hidden="true" />
          </button>
          <button type="button" onClick={orientMapNorth} title="Orienta la mappa a nord" aria-label="Orienta la mappa a nord">
            <Compass size={18} aria-hidden="true" />
          </button>
        </div>
        <button className="map-locate-control" type="button" onClick={locateUser} title={locationMessage(locationStatus)} aria-label="Centra la posizione">
          <LocateFixed size={18} aria-hidden="true" />
        </button>
      </nav>      {cloudTracks.length > 0 && (
        <aside className="cloud-tracks-panel" aria-label="Percorsi sulla mappa">
          <header><span><small>Sulla mappa</small><strong>{cloudTracks.length} {cloudTracks.length === 1 ? 'percorso' : 'percorsi'}{hiddenCloudTrackIds.size > 0 ? ` · ${hiddenCloudTrackIds.size} nascosto` : ''}</strong></span><button type="button" onClick={() => { setCloudTracks([]); setHiddenCloudTrackIds(new Set()); setEditingTrackId(null); }}>Rimuovi tutti</button></header>
          <ul>{cloudTracks.map((track) => {
            const hidden = hiddenCloudTrackIds.has(track.id);
            return <li key={track.id} className={hidden ? 'is-hidden' : ''}>
              <button type="button" onClick={() => {
                if (hidden) setHiddenCloudTrackIds((current) => { const next = new Set(current); next.delete(track.id); return next; });
                focusCloudTrack(track);
              }}><span className="cloud-track-dot" aria-hidden="true" /><span className="cloud-track-map-label"><strong>{track.name}</strong><time dateTime={getTrackDateIso(track.track)}>{formatTrackDate(track.track)}</time></span></button>
              <div className="cloud-track-counts"><span>Porcini {track.data.porciniCount}</span><span>Finferli {track.data.finferliCount}</span></div>
              <button className={`cloud-track-visibility${hidden ? ' is-hidden' : ''}`} type="button" disabled={editingTrackId === track.id} title={hidden ? 'Mostra sulla mappa' : 'Nascondi dalla mappa'} aria-label={`${hidden ? 'Mostra' : 'Nascondi'} ${track.name} sulla mappa`} onClick={() => setHiddenCloudTrackIds((current) => { const next = new Set(current); if (hidden) next.delete(track.id); else next.add(track.id); return next; })}>{hidden ? <Eye size={15} /> : <EyeOff size={15} />}</button>
              <button type="button" aria-label={'Rimuovi ' + track.name + ' dalla mappa'} onClick={() => { setCloudTracks((current) => current.filter((item) => item.id !== track.id)); setHiddenCloudTrackIds((current) => { const next = new Set(current); next.delete(track.id); return next; }); if (editingTrackId === track.id) setEditingTrackId(null); }}>×</button>
            </li>;
          })}</ul>
        </aside>
      )}
      {editingTrack && <GpxTrackEditor
        track={editingTrack}
        selectedPointIndex={selectedEditPointIndex}
        onSelectedPointChange={setSelectedEditPointIndex}
        onPreview={(preview) => setCloudTracks((current) => current.map((track) => track.id === editingTrack.id ? { ...track, preview } : track))}
        onCancel={() => {
          setCloudTracks((current) => current.map((track) => { if (track.id !== editingTrack.id) return track; const { preview: _preview, ...rest } = track; return rest; }));
          setEditingTrackId(null);
          setSelectedEditPointIndex(null);
        }}
        onSaved={(updatedTrack, markers) => {
          setCloudTracks((current) => current.map((track) => track.id === editingTrack.id ? { ...track, track: updatedTrack, markers, preview: undefined } : track));
          setEditingTrackId(null);
          setSelectedEditPointIndex(null);
        }}
      />}
      <nav className="mobile-map-toolbar" aria-label="Strumenti mappa">
        <button type="button" className={panelOpen ? 'is-active' : ''} onClick={() => { setLegendOpen(false); setPanelOpen((open) => !open); }} aria-expanded={panelOpen} aria-controls="index-control-panel">
          <Layers size={18} aria-hidden="true" /><span>Indice</span>
        </button>
        <button type="button" className={legendOpen ? 'is-active' : ''} onClick={() => { setPanelOpen(false); setLegendOpen((open) => !open); }} aria-expanded={legendOpen} aria-controls="index-legend-panel">
          <Palette size={18} aria-hidden="true" /><span>Legenda</span>
        </button>
        <button type="button" data-status={locationStatus} onClick={locateUser} title={locationMessage(locationStatus)}>
          <LocateFixed size={18} aria-hidden="true" /><span>Posizione</span>
        </button>
        <button type="button" className={accountSession.session ? 'is-active' : ''} onClick={() => { setPanelOpen(false); setLegendOpen(false); if (accountSession.session) void accountLifecycle.refresh('account_action'); setAccountArchiveOpen(true); }}>
          <CircleUserRound size={18} aria-hidden="true" /><span>{accountSession.session ? 'Profilo' : 'Accedi'}</span>
        </button>
      </nav>

      <button
        className={`account-launcher${accountSession.session ? ' is-authenticated' : ''}`}
        type="button"
        onClick={() => {
          if (accountSession.session) void accountLifecycle.refresh('account_action');
          setAccountArchiveOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={accountArchiveOpen}
        aria-label={accountSession.session
          ? `Apri il profilo di ${accountSession.username ?? 'utente'}`
          : 'Accedi o registrati'}
      >
        <span className="account-launcher-icon" aria-hidden="true">
          <CircleUserRound size={22} />
        </span>
        <span className="account-launcher-copy">
          <small>{accountSession.session ? 'Profilo' : 'FunghiTracker'}</small>
          <strong>{accountSession.session ? accountSession.username ?? 'ACCOUNT' : 'ACCEDI'}</strong>
        </span>
      </button>

      <button
        className="panel-toggle"
        type="button"
        onClick={() => setPanelOpen((open) => !open)}
        aria-expanded={panelOpen}
        aria-controls="index-control-panel"
        title={panelOpen ? 'Nascondi pannello' : 'Mostra pannello'}
      >
        <PanelLeftClose size={18} aria-hidden="true" />
        <span>{panelOpen ? 'Nascondi' : 'Indice'}</span>
      </button>

      <button
        className="legend-toggle"
        type="button"
        onClick={() => setLegendOpen((open) => !open)}
        aria-expanded={legendOpen}
        aria-controls="index-legend-panel"
        title={legendOpen ? 'Nascondi legenda' : 'Mostra legenda'}
      >
        <Palette size={17} aria-hidden="true" />
        <span>Legenda</span>
      </button>

      {showingForecast && activeLayer !== 'off' && <div className="forecast-map-label" role="status"><strong>Previsione porcini</strong><span>{forecast ? formatShortDate(selectedForecastDate) : 'Non disponibile'}</span></div>}

      <aside
        id="index-legend-panel"
        className={`legend-panel${legendOpen ? '' : ' collapsed'}`}
        aria-label="Legenda colori indice"
        aria-hidden={!legendOpen}
      >
        <div className="legend-head">
          <strong>Indice</strong>
          <button className="legend-close" type="button" onClick={() => setLegendOpen(false)} title="Nascondi legenda">
            ×
          </button>
        </div>
        <div className="legend-scale" aria-hidden="true">
          {INDEX_LEGEND_STOPS.map((stop) => (
            <span key={stop.value} style={{ background: stop.color }} />
          ))}
        </div>
        <div className="legend-labels">
          {INDEX_LEGEND_STOPS.map((stop) => (
            <div key={stop.value}>
              <span>{stop.value}</span>
              <strong>{stop.label}</strong>
            </div>
          ))}
        </div>
      </aside>

      <section
        id="index-control-panel"
        className={`control-panel${panelOpen ? '' : ' collapsed'}`}
        aria-label="Controlli indice funghi"
        aria-hidden={!panelOpen}
      >
        <header className="panel-header">
          <div>
            <p className="eyebrow">Indice sulla mappa</p>
          </div>
          <div className="panel-header-actions">
            <button className="icon-button" type="button" onClick={() => { void loadTileSets(); if (forecastAllowed) refreshForecast(); }} title="Aggiorna tileset">
              <RefreshCw size={18} aria-hidden="true" />
            </button>
            <button className="icon-button mobile-index-close" type="button" onClick={() => setPanelOpen(false)} title="Nascondi pannello indice" aria-label="Nascondi pannello indice">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        {forecastAllowed && <div className="segmented index-mode-switch" aria-label="Tipo di indice">
          <button type="button" className={indexMode === 'official' ? 'active' : ''} aria-pressed={indexMode === 'official'} onClick={() => setIndexMode('official')}>Ufficiale</button>
          <button type="button" className={showingForecast ? 'active forecast' : ''} aria-pressed={showingForecast} onClick={() => { setIndexMode('forecast'); setActiveLayer('porcini'); setCalendarOpen(false); }}>Previsione</button>
        </div>}

        <div className="field-group">
          <span className="label-row">
            <Layers size={15} aria-hidden="true" />
            Specie mostrata
          </span>
          <div className="segmented three">
            <button type="button" className={activeLayer === 'off' ? 'active' : ''} onClick={() => setActiveLayer('off')}>
              Nessuna
            </button>
            <button
              type="button"
              className={activeLayer === 'porcini' ? 'active porcini' : ''}
              onClick={() => setActiveLayer('porcini')}
            >
              Porcini
            </button>
            <button
              type="button"
              className={activeLayer === 'finferli' ? 'active finferli' : ''}
              disabled={showingForecast}
              title={showingForecast ? 'Previsione disponibile solo per porcini' : undefined}
              onClick={() => setActiveLayer('finferli')}
            >
              Finferli
            </button>
          </div>
        </div>

        {showingForecast ? <div className="dataset-picker">
          <span className="label-row"><CalendarDays size={15} aria-hidden="true" /> Data prevista · porcini</span>
          {forecast ? <>
            <div className="forecast-dates" aria-label="Date previsionali">{forecast.manifest.dates.map(date => <button type="button" key={date} aria-pressed={date === selectedForecastDate} className={date === selectedForecastDate ? 'active' : ''} onClick={() => setForecastDate(date)}>{formatShortDate(date)}</button>)}</div>
            <ForecastInfo forecast={forecast} />
          </> : <div className="forecast-state" role="status"><span>{forecastState.status === 'loading' ? 'Verifica previsione…' : forecastState.message ?? 'Previsione non disponibile.'}</span>{forecastState.status !== 'loading' && <button type="button" onClick={refreshForecast}>Riprova</button>}</div>}
        </div> : <>
        <div className="dataset-picker">
          <span className="label-row">
            <CalendarDays size={15} aria-hidden="true" />
            Data indice
          </span>
          <div className="dataset-stepper">
            <button
              className="icon-button"
              type="button"
              onClick={() => moveDataset(1)}
              disabled={tileSets.length === 0 || selectedTileIndex === tileSets.length - 1}
              title="Data precedente"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              className="date-button"
              type="button"
              onClick={() => setCalendarOpen((open) => !open)}
              disabled={availableDates.length === 0}
            >
              <strong>{selectedDate.replace(/_/g, '-')}</strong>
              <span>v{selectedVersion}</span>
            </button>
            <button
              className="icon-button"
              type="button"
              onClick={() => moveDataset(-1)}
              disabled={tileSets.length === 0 || selectedTileIndex <= 0}
              title="Data successiva"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>

          {availableVersions.length > 1 && (
            <div className="version-row" aria-label="Versioni disponibili per la data selezionata">
              {availableVersions.map((version) => (
                <button
                  key={version}
                  type="button"
                  className={selectedVersion === version ? 'active' : ''}
                  onClick={() => setSelectedVersion(version)}
                >
                  v{version}
                </button>
              ))}
            </div>
          )}

          {calendarOpen && (
            <div className="calendar-popover">
              <div className="calendar-header">
                <button className="icon-button compact" type="button" onClick={() => moveCalendarMonth(-1)} title="Mese precedente">
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
                <strong>{monthLabel(calendarMonth)}</strong>
                <button className="icon-button compact" type="button" onClick={() => moveCalendarMonth(1)} title="Mese successivo">
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="calendar-weekdays" aria-hidden="true">
                {['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((day, index) => (
                  <span key={`${day}-${index}`}>{day}</span>
                ))}
              </div>
              <div className="calendar-grid">
                {calendarDays.map((day) => {
                  const available = availableDateKeys.has(day.key);
                  const restricted = restrictedDateKeys.has(day.key);
                  const selected = normalizeDateKey(selectedDate) === day.key;
                  return (
                    <button
                      key={day.key}
                      type="button"
                      className={[
                        'calendar-day',
                        day.inCurrentMonth ? '' : 'muted',
                        available ? 'available' : restricted ? 'restricted' : 'unavailable',
                        selected ? 'selected' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => {
                        if (available) selectCalendarDay(day.key);
                        else if (restricted) setAccessNoticeOpen(true);
                      }}
                      disabled={!available && !restricted}
                      title={available ? 'Indice disponibile' : restricted ? 'Disponibile con accesso completo' : 'Indice non disponibile'}
                    >
                      {day.date.getDate()}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="status-strip" data-tone={tilesError ? 'error' : tilesLoading ? 'loading' : 'ready'}>
          {tilesLoading
            ? 'Caricamento archivio date'
            : tilesError
              ? 'Errore lettura archivio date'
              : `${availableDates.length} date in archivio`}
        </div>
        {!fullIndexAccess && !tilesLoading && !tilesError && (
          <p className="index-access-note">Indice pubblico disponibile da D-28 a D-7.</p>
        )}
        {tilesError && <p className="error-text">{tilesError}</p>}
        </>}

        <div className="field-group">
          <span className="label-row">
            <Crosshair size={15} aria-hidden="true" />
            Opacità layer
          </span>
          <div className="segmented four">
            {OPACITY_STEPS.map((step) => (
              <button
                key={step}
                type="button"
                className={opacityPercent === step ? 'active' : ''}
                onClick={() => setOpacityPercent(step)}
              >
                {step}%
              </button>
            ))}
          </div>
        </div>

      </section>
      {detailsPoint && (
        <PointDetailsDrawer point={detailsPoint} onClose={() => { setDetailsPoint(null); setSelectedMapPoint(null); }} />
      )}
      {analysisPoint && fullIndexAccess && (
        <IndexAnalysisDrawer
          point={analysisPoint}
          initialSpecies={activeLayer === 'finferli' ? 'finferli' : 'porcini'}
          forecastState={forecastAllowed ? forecastState : undefined}
          onRetryForecast={refreshForecast}
          onClose={() => { setAnalysisPoint(null); setSelectedMapPoint(null); }}
        />
      )}
      {accessNoticeOpen && indexAccessReady && !fullIndexAccess && (
        <IndexAccessNotice
          authenticated={Boolean(accountSession.session)}
          access={accountLifecycle.access}
          onClose={() => setAccessNoticeOpen(false)}
          onAction={() => {
            setAccessNoticeOpen(false);
            setPanelOpen(false);
            setCalendarOpen(false);
            setAccountArchiveOpen(true);
          }}
        />
      )}
      {accountArchiveOpen && (
        <AccountArchiveDrawer sessionState={accountSession} lifecycle={accountLifecycle} onClose={() => setAccountArchiveOpen(false)} onShowTrack={showCloudTrack} onEditTrack={beginEditingTrack} visibleTrackIds={new Set(cloudTracks.filter((track) => !hiddenCloudTrackIds.has(track.id)).map((track) => track.id))} onHideTrack={(id) => { setCloudTracks((current) => current.filter((item) => item.id !== id)); setHiddenCloudTrackIds((current) => { const next = new Set(current); next.delete(id); return next; }); }} onTrackRenamed={(id, name) => setCloudTracks((current) => current.map((item) => item.id === id ? { ...item, name } : item))} onTrackDeleted={(id) => { setCloudTracks((current) => current.filter((item) => item.id !== id)); setHiddenCloudTrackIds((current) => { const next = new Set(current); next.delete(id); return next; }); }} />
      )}
    </main>
  );
}

export default App;
