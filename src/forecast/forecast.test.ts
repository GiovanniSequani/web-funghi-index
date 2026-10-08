import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { zlibSync } from 'fflate';
import { createHash, webcrypto } from 'node:crypto';
import { canAccessForecast, isForecastFresh } from './types';
import { forecastFixture } from './fixtures.testData';
import { clearForecastCaches, forecastTileUrl, loadCurrentForecast, loadForecastPoint, validateForecastManifest, validateForecastPointer } from './client';
import { decodeForecastCell, decompressForecastChunk } from './decoder';
import { buildIndexTimeline } from './chartData';
import { coordinateToTerrainCell } from '../pointDetails/geo';
import type { IndexHistoryPointData } from '../indexData/historyTypes';

const rpcResult = vi.hoisted(() => ({ data: null as unknown, error: null as unknown }));
vi.mock('../account/client', () => ({ getAccountSupabaseClient: () => ({ rpc: vi.fn(() => ({ abortSignal: async () => rpcResult })) }) }));
vi.mock('../pointDetails/supabaseConfig', () => ({ getSupabasePublicConfig: () => ({ url: 'https://fixture.supabase.co', anonKey: 'fixture' }) }));

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-08T10:00:00Z')); clearForecastCaches(); rpcResult.error = null; vi.stubGlobal('crypto', webcrypto); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('forecast contract and product gate', () => {
  it('requires authenticated, verified active/full_access, never the legacy fallback', () => {
    expect(canAccessForecast(true, false, { account_state: 'active', full_access: true })).toBe(true);
    for (const state of ['restricted', 'deletion_pending']) expect(canAccessForecast(true, false, { account_state: state, full_access: true })).toBe(false);
    expect(canAccessForecast(false, false, { account_state: 'active', full_access: true })).toBe(false);
    expect(canAccessForecast(true, true, { account_state: 'active', full_access: true })).toBe(false);
    expect(canAccessForecast(true, false, null)).toBe(false);
    expect(canAccessForecast(true, false, { account_state: 'active', full_access: false })).toBe(false);
  });
  it('rejects expired/future pointers, incompatible layouts and external paths', () => {
    const f = forecastFixture();
    expect(() => validateForecastManifest(f.manifest, f.pointer)).not.toThrow();
    expect(() => validateForecastPointer({ ...f.pointer, manifest_path: 'https://example.com/manifest' })).toThrow();
    expect(() => validateForecastPointer({ ...f.pointer, valid_until: new Date().toISOString() })).toThrow();
    expect(() => validateForecastPointer({ ...f.pointer, issued_at: '2027-01-01T00:00:00Z' })).toThrow();
    expect(() => validateForecastManifest({ ...f.manifest, dtype: '>f4' }, f.pointer)).toThrow();
    expect(() => validateForecastManifest({ ...f.manifest, chunks: [{ ...f.manifest.chunks[0], path: '../private' }] }, f.pointer)).toThrow();
    expect(isForecastFresh(f, Date.parse(f.pointer.valid_until))).toBe(false);
    expect(forecastTileUrl(f, '2026-10-09')).toContain('/forecast-tiles/20261007T152901Z/2026-10-09/porcini/{z}/{x}/{y}.png');
    expect(() => forecastTileUrl(f, '2027-01-01')).toThrow();
  });
  it('checks bbox before clamping and handles edge cell/chunk', () => {
    const { manifest } = forecastFixture();
    expect(coordinateToTerrainCell({ latitude: 47.1, longitude: 12.5 }, manifest)).toMatchObject({ row: 499, col: 699, chunkRow: 9, chunkCol: 13, localRow: 49, localCol: 49 });
    expect(coordinateToTerrainCell({ latitude: 47.10001, longitude: 12.5 }, manifest)).toBeNull();
  });
});

describe('binary forecast and history merge', () => {
  it('decodes [row,col,date] little-endian, NaN and validates bounds/length', () => {
    const raw = new ArrayBuffer(2 * 2 * 2 * 4);
    const view = new DataView(raw);
    view.setFloat32(24, 77.25, true); view.setFloat32(28, NaN, true);
    const chunk = { ...forecastFixture().manifest.chunks[0], rows: 2, cols: 2 };
    expect(decodeForecastCell(raw, chunk, ['2026-10-09', '2026-10-10'], 1, 1).map(d => d.score)).toEqual([77.25, null]);
    expect(() => decodeForecastCell(raw, chunk, ['2026-10-09'], 1, 1)).toThrow();
    expect(() => decodeForecastCell(raw, chunk, ['2026-10-09', '2026-10-10'], 2, 1)).toThrow();
    view.setFloat32(24, Infinity, true);
    expect(() => decodeForecastCell(raw, chunk, ['2026-10-09', '2026-10-10'], 1, 1)).toThrow();
    const compressed = zlibSync(new Uint8Array(raw));
    expect(decompressForecastChunk(compressed.buffer as ArrayBuffer, raw.byteLength)).toEqual(raw);
    expect(() => decompressForecastChunk(compressed.buffer as ArrayBuffer, 4)).toThrow();
    expect(() => decompressForecastChunk(new ArrayBuffer(10), 4)).toThrow();
  });
  it('never replaces official porcini/finferli or interpolates gaps', () => {
    const history: IndexHistoryPointData = { version: 'official', row: 0, col: 0, indexDate: '2026-10-08', missingDates: [], days: [{ date: '2026-10-07', porciniScore: 30, finferliScore: 40 }, { date: '2026-10-08', porciniScore: 35, finferliScore: null }] };
    const days = buildIndexTimeline(history, { version: 'forecast', row: 0, col: 0, days: [{ date: '2026-10-08', score: 99 }, { date: '2026-10-10', score: null }, { date: '2026-10-11', score: 42 }] });
    expect(days[1]).toMatchObject({ porciniScore: 35, porciniForecast: null, finferliScore: null, predicted: false });
    expect(days[2]).toMatchObject({ date: '2026-10-09', porciniForecast: null, finferliScore: null });
    expect(days.at(-1)).toMatchObject({ porciniForecast: 42, finferliScore: null, predicted: true });
    const adjacent = buildIndexTimeline(history, { version: 'forecast', row: 0, col: 0, days: [{ date: '2026-10-09', score: 42 }] });
    expect(adjacent[1].porciniForecast).toBe(35);
    const newerOfficial = buildIndexTimeline(history, { version: 'forecast', row: 0, col: 0, days: [{ date: '2026-10-09', score: 99 }, { date: '2026-10-10', score: 42 }] }, { indexDate: '2026-10-09', porciniScore: 38 });
    expect(newerOfficial[2]).toMatchObject({ porciniScore: 38, porciniForecast: 38, finferliScore: null, predicted: false });
    expect(newerOfficial[3]).toMatchObject({ porciniForecast: 42, predicted: true });
    expect(newerOfficial.slice(0, 2).map(day => day.finferliScore)).toEqual(history.days.map(day => day.finferliScore));
  });
});

describe('public forecast transport', () => {
  it('reads only RPC, immutable manifest and selected chunk; validates checksums and caches', async () => {
    const f = forecastFixture();
    const raw = new Uint8Array(50 * 50 * 5 * 4);
    new DataView(raw.buffer).setFloat32(0, 65.5, true);
    const compressed = zlibSync(raw);
    f.manifest.chunks[0].bytes = compressed.byteLength;
    f.manifest.chunks[0].sha256 = digest(compressed);
    const manifestBytes = new TextEncoder().encode(JSON.stringify(f.manifest));
    f.pointer.manifest_sha256 = digest(manifestBytes);
    rpcResult.data = f.pointer;
    const fetcher = vi.fn(async (url: string) => new Response(url.endsWith('manifest.json') ? manifestBytes : compressed));
    vi.stubGlobal('fetch', fetcher);
    const current = await loadCurrentForecast();
    const point = { latitude: f.manifest.origin_lat, longitude: f.manifest.origin_lon };
    expect((await loadForecastPoint(point, current)).days[0].score).toBe(65.5);
    await loadForecastPoint(point, current);
    await loadCurrentForecast();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['https://fixture.supabase.co/storage/v1/object/public/forecast-data/20261007T152901Z/manifest.json', 'https://fixture.supabase.co/storage/v1/object/public/forecast-data/20261007T152901Z/chunks/r00_c00.bin.zlib']);
    await expect(loadForecastPoint({ latitude: 90, longitude: 0 }, current)).rejects.toThrow('fuori');
    expect(fetcher).toHaveBeenCalledTimes(2);
    rpcResult.data = null;
    await expect(loadCurrentForecast()).rejects.toThrow('Nessuna previsione');
    vi.setSystemTime(new Date(f.pointer.valid_until));
    await expect(loadForecastPoint(point, current)).rejects.toThrow('scaduta');
  });
  it('does not reuse previous data when RPC fails, and honors abort', async () => {
    rpcResult.error = { message: 'network' };
    await expect(loadCurrentForecast()).rejects.toThrow('verificare');
    const controller = new AbortController(); controller.abort();
    await expect(loadCurrentForecast(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('rejects a corrupt manifest before downloading chunks', async () => {
    const f = forecastFixture();
    rpcResult.data = f.pointer;
    const fetcher = vi.fn(async () => new Response(JSON.stringify(f.manifest)));
    vi.stubGlobal('fetch', fetcher);
    await expect(loadCurrentForecast()).rejects.toThrow('SHA-256');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('rejects wrong compressed lengths and checksums before decompression', async () => {
    const f = forecastFixture();
    const point = { latitude: f.manifest.origin_lat, longitude: f.manifest.origin_lon };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(4))));
    await expect(loadForecastPoint(point, f)).rejects.toThrow('Lunghezza');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(1000))));
    await expect(loadForecastPoint(point, f)).rejects.toThrow('SHA-256');
  });
});
