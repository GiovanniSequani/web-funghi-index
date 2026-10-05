import { useEffect, useRef } from 'react';
import { Marker, type Map } from 'maplibre-gl';
import type { MapPoint } from './pointDetails/types';

/** A screen-aligned selection overlay; changing it never issues camera commands. */
export function useMapSelectionMarker(map: Map | null, point: MapPoint | null): void {
  const markerRef = useRef<Marker | null>(null);

  useEffect(() => () => {
    markerRef.current?.remove();
    markerRef.current = null;
  }, [map]);

  useEffect(() => {
    if (!map || !point) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    const coordinates: [number, number] = [point.longitude, point.latitude];
    if (markerRef.current) {
      markerRef.current.setLngLat(coordinates);
      return;
    }
    const element = document.createElement('div');
    element.className = 'selected-coordinate-marker';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', 'Punto selezionato');
    markerRef.current = new Marker({ element, anchor: 'center', pitchAlignment: 'viewport', rotationAlignment: 'viewport' })
      .setLngLat(coordinates)
      .addTo(map);
  }, [map, point]);
}
