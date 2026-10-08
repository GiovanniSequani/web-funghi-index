/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useForecast, useForecastPoint } from './useForecast';
import { forecastFixture } from './fixtures.testData';
import type { ForecastPoint } from './types';
import type { MapPoint } from '../pointDetails/types';

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(new Date('2026-10-08T10:00:00Z')); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('never requests forecast without verified access; removes it on expiry and logout', async () => {
  const fixture = forecastFixture();
  fixture.pointer.valid_until = new Date(Date.now() + 2000).toISOString();
  const loader = vi.fn(async () => fixture);
  const { result, rerender } = renderHook(({ enabled }) => useForecast(enabled, loader), { initialProps: { enabled: false } });
  expect(loader).not.toHaveBeenCalled();
  rerender({ enabled: true });
  await act(async () => {});
  expect(result.current.state.status).toBe('success');
  await act(async () => { vi.advanceTimersByTime(2001); });
  expect(result.current.state.status).toBe('unavailable');
  expect(result.current.state.data).toBeNull();
  rerender({ enabled: false });
  expect(result.current.state.status).toBe('idle');
});

it('aborts stale point responses and clears the series when forecast disappears', async () => {
  vi.useRealTimers();
  const f = forecastFixture();
  // Loader intentionally ignores abort to exercise the stale response guard.
  const pending: { resolve: (value: ForecastPoint) => void; signal?: AbortSignal }[] = [];
  const loader = vi.fn((_point: MapPoint, _forecast: typeof f, signal?: AbortSignal) => new Promise<ForecastPoint>(resolve => pending.push({ resolve, signal })));
  const { result, rerender } = renderHook(({ point, forecast }) => useForecastPoint(point, forecast, loader), { initialProps: { point: { latitude: 46, longitude: 11 }, forecast: f as typeof f | null } });
  rerender({ point: { latitude: 46.1, longitude: 11.1 }, forecast: f });
  expect(pending[0].signal?.aborted).toBe(true);
  await act(async () => { pending[1].resolve({ version: f.pointer.version, row: 3, col: 4, days: [] }); });
  await waitFor(() => expect(result.current.state.data?.row).toBe(3));
  await act(async () => { pending[0].resolve({ version: f.pointer.version, row: 1, col: 1, days: [] }); });
  expect(result.current.state.data?.row).toBe(3);
  rerender({ point: { latitude: 46.1, longitude: 11.1 }, forecast: null });
  expect(result.current.state.data).toBeNull();
});
