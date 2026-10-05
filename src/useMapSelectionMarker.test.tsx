/** @vitest-environment jsdom */
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Map } from 'maplibre-gl';
import type { MapPoint } from './pointDetails/types';
import { useMapSelectionMarker } from './useMapSelectionMarker';

const calls = vi.hoisted(() => ({ create: vi.fn(), position: vi.fn(), add: vi.fn(), remove: vi.fn() }));
vi.mock('maplibre-gl', () => ({
  Marker: class {
    constructor(options: unknown) { calls.create(options); }
    setLngLat(coordinates: unknown) { calls.position(coordinates); return this; }
    addTo(map: unknown) { calls.add(map); return this; }
    remove() { calls.remove(); }
  },
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const map = { easeTo: vi.fn(), jumpTo: vi.fn() } as unknown as Map;
const first = { longitude: 11.05234, latitude: 46.18234 };

describe('selected map point marker', () => {
  it('updates the same marker at the exact coordinate without moving the camera', () => {
    const { rerender } = renderHook(({ point }) => useMapSelectionMarker(map, point), {
      initialProps: { point: first as MapPoint | null },
    });
    expect(calls.position).toHaveBeenLastCalledWith([first.longitude, first.latitude]);
    rerender({ point: { longitude: 11.2, latitude: 46.3 } });
    expect(calls.position).toHaveBeenLastCalledWith([11.2, 46.3]);
    expect(calls.create).toHaveBeenCalledTimes(1);
    expect(calls.add).toHaveBeenCalledWith(map);
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(map.jumpTo).not.toHaveBeenCalled();
  });

  it('removes the marker on cancellation and leaves none on unmount', () => {
    const { rerender, unmount } = renderHook(({ point }) => useMapSelectionMarker(map, point), {
      initialProps: { point: first as MapPoint | null },
    });
    rerender({ point: null });
    expect(calls.remove).toHaveBeenCalledTimes(1);
    rerender({ point: first });
    expect(calls.create).toHaveBeenCalledTimes(2);
    unmount();
    expect(calls.remove).toHaveBeenCalledTimes(2);
  });

  it('waits for the map and cleans up the overlay when its map is removed', () => {
    const { rerender } = renderHook(({ currentMap }) => useMapSelectionMarker(currentMap, first), {
      initialProps: { currentMap: null as Map | null },
    });
    expect(calls.create).not.toHaveBeenCalled();
    rerender({ currentMap: map });
    expect(calls.create).toHaveBeenCalledTimes(1);
    rerender({ currentMap: null });
    expect(calls.remove).toHaveBeenCalledTimes(1);
  });
});
