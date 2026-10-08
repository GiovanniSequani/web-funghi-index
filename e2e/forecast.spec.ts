import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { forecastFixture } from '../src/forecast/fixtures.testData';
import type { ForecastPointer } from '../src/forecast/types';
import { loadEnv } from 'vite';

const now = new Date('2026-10-08T12:00:00Z');
const hash = (body: Buffer | string) => createHash('sha256').update(body).digest('hex');
type Access = 'active' | 'guest' | 'restricted' | 'deletion_pending' | 'unknown';

async function setup(page: Page, access: Access = 'active', forecastStatus: 'ready' | 'missing' | 'error' | 'expired' = 'ready', publishedPointer?: ForecastPointer) {
  let maplibreModuleUrl = '';
  page.on('response', response => { if (/\/maplibre-gl\.mjs(?:\?|$)/.test(response.url())) maplibreModuleUrl = response.url(); });
  await page.clock.install({ time: now });
  const fixture = forecastFixture();
  if (publishedPointer) fixture.pointer = publishedPointer;
  if (forecastStatus === 'expired') fixture.pointer.valid_until = fixture.manifest.valid_until = now.toISOString();
  const raw = Buffer.alloc(50 * 50 * 5 * 4);
  for (let cell = 0; cell < 2500; cell++) for (let day = 0; day < 5; day++) raw.writeFloatLE(day === 2 ? NaN : [62, 70, 0, 66, 59][day], (cell * 5 + day) * 4);
  const chunk = deflateSync(raw);
  for (const item of fixture.manifest.chunks) { item.bytes = chunk.length; item.sha256 = hash(chunk); }
  const manifest = JSON.stringify(fixture.manifest);
  if (!publishedPointer) fixture.pointer.manifest_sha256 = hash(manifest);

  const historyDates = Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 8, 9 + i)).toISOString().slice(0, 10));
  const historyRaw = Buffer.alloc(224);
  for (let i = 0; i < 28; i++) { historyRaw.writeFloatLE(i === 10 ? NaN : 30 + i * 1.1 + 6 * Math.sin(i / 3), i * 4); historyRaw.writeFloatLE(i === 10 ? NaN : 65 - i * .6, 112 + i * 4); }
  const historyChunk = deflateSync(historyRaw);
  const pointRaw = Buffer.alloc(8); pointRaw.writeFloatLE(61.2, 0); pointRaw.writeFloatLE(48.8, 4);
  const pointChunk = deflateSync(pointRaw);
  const grid = { rows: 1, cols: 1, origin_lat: 0, origin_lon: 0, step_deg: .003, bbox: { south: -90, north: 90, west: -180, east: 180 }, chunk_size: { rows: 50, cols: 50 }, compression: { codec: 'zlib' } };
  const historyCurrent = { contract_version: 1, version: 'history', index_date: '2026-10-06', dataset_sha256: 'history', date_from: historyDates[0], date_to: historyDates[27], day_count: 28, manifest_path: 'history/manifest.json' };
  const historyManifest = { ...grid, ...historyCurrent, dates: historyDates, missing_dates: [historyDates[10]], available_dates: historyDates.filter((_, i) => i !== 10),
    chunks: [{ row: 0, col: 0, row_offset: 0, col_offset: 0, rows: 1, cols: 1, path: 'history/chunk.zlib', byte_length: historyChunk.length, raw_byte_length: 224 }],
    binary_layout: { endianness: 'little', layout: 'row-major interleaved cells', bytes_per_cell_uncompressed: 224, fields: [{ name: 'porcini_score', dtype: 'float32', shape: [28], offset_bytes: 0 }, { name: 'finferli_score', dtype: 'float32', shape: [28], offset_bytes: 112 }] },
  };
  const pointCurrent = { contract_version: 1, version: 'point', index_date: '2026-10-06', dataset_sha256: 'point', manifest_path: 'point/manifest.json' };
  const pointManifest = { ...grid, ...pointCurrent, labels: {}, porcini_diagnostics: {}, chunks: [{ row: 0, col: 0, row_offset: 0, col_offset: 0, rows: 1, cols: 1, path: 'point/chunk.zlib', byte_length: pointChunk.length, raw_byte_length: 8 }],
    binary_layout: { endianness: 'little', layout: 'row-major interleaved cells', bytes_per_cell_uncompressed: 8, fields: [{ name: 'porcini_score', dtype: 'float32', offset_bytes: 0 }, { name: 'finferli_score', dtype: 'float32', offset_bytes: 4 }] },
  };
  const requests: string[] = [];
  await page.route('**/*.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (publishedPointer && /\/forecast-data\/|\/forecast-tiles\/|\/index-history\/|\/index-data\//.test(path)) return route.continue();
    let payload: unknown;
    if (path.endsWith('get_account_lifecycle_public_config')) payload = { lifecycle_enabled: true, current_terms_version: '1.0', current_privacy_version: '1.0', reaccept_days: 365 };
    else if (/get_my_account_access|record_my_meaningful_activity/.test(path)) {
      if (access === 'unknown') return route.fulfill({ status: 503, body: '{}' });
      payload = { account_state: access, full_access: access === 'active', needs_terms_action: false, restriction_reason: access === 'restricted' ? 'inactive' : null, terms_version: '1.0', privacy_version: '1.0', current_terms_version: '1.0', current_privacy_version: '1.0' };
    } else if (path.endsWith('current_forecast')) {
      if (forecastStatus === 'error') return route.fulfill({ status: 503, body: '{}' });
      payload = forecastStatus === 'missing' ? null : fixture.pointer;
    } else if (path.includes('/forecast-data/')) {
      if (path.endsWith('manifest.json')) return route.fulfill({ contentType: 'application/json', body: manifest });
      return route.fulfill({ contentType: 'application/zlib', body: chunk });
    } else if (path.includes('/index-history/')) {
      if (path.endsWith('current.json')) payload = historyCurrent;
      else if (path.endsWith('manifest.json')) payload = historyManifest;
      else return route.fulfill({ contentType: 'application/zlib', body: historyChunk });
    } else if (path.includes('/index-data/')) {
      if (path.endsWith('current.json')) payload = pointCurrent;
      else if (path.endsWith('manifest.json')) payload = pointManifest;
      else return route.fulfill({ contentType: 'application/zlib', body: pointChunk });
    } else if (path.endsWith('tile_sets.json')) payload = { tileSets: [{ date: '2026-10-06', version: '1' }, { date: '2026-09-27', version: '1' }] };
    else if (path.endsWith('user_profiles')) payload = { username: 'forecast_test' };
    else return route.fulfill({ status: 404, body: '{}' });
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(payload) });
  });
  await page.goto('/');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#284633'; ctx.fillRect(0, 0, 256, 256);
    return canvas.toDataURL().split(',')[1];
  });
  if (!publishedPointer) {
    await page.route('**/MapServer/tile/**', route => route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') }));
    await page.route('**/object/public/forecast-tiles/**', route => { requests.push(new URL(route.request().url()).pathname); return route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') }); });
  }
  await page.route('**/object/public/tiles/**/*.png', route => route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') }));
  if (access !== 'guest') await page.evaluate(async () => {
    const moduleUrl = '/src/supabaseTiles.ts'; const { SUPABASE_URL } = await import(moduleUrl);
    const ref = new URL(SUPABASE_URL).hostname.split('.')[0];
    const user = { id: '9656ae68-e657-42b0-8f15-c956b6c4d55d', email: 'forecast@example.test', aud: 'authenticated', role: 'authenticated', user_metadata: { username: 'forecast_test' }, app_metadata: {}, created_at: new Date().toISOString() };
    const exp = Math.floor(Date.now() / 1000) + 7 * 86_400; // Keep the fixture session valid across the expiry clock jump.
    const payload = btoa(JSON.stringify({ sub: user.id, role: 'authenticated', exp })).replace(/=/g, '');
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify({ user, access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.fixture`, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer' }));
  });
  await page.goto('/mappa/');
  if (access === 'active') await expect(page.locator('.index-mode-switch')).toBeAttached();
  else await page.getByRole('button', { name: 'Chiudi avviso accesso' }).click();
  // Capture the actual instance through the marker API, not a production test hook.
  await page.evaluate(async (url) => {
    const lib = await import(url); const original = lib.Marker.prototype.addTo;
    lib.Marker.prototype.addTo = function (map: unknown) { (window as unknown as { forecastMap: unknown }).forecastMap = map; return original.call(this, map); };
  }, maplibreModuleUrl);
  await page.locator('.maplibregl-canvas').evaluate(el => el.setAttribute('data-forecast-map', 'original'));
  return { requests, fixture };
}

async function selectPoint(page: Page, mobile: boolean) {
  const canvas = page.locator('.maplibregl-canvas'); const bounds = (await canvas.boundingBox())!;
  const position = { x: Math.round(bounds.width * .54), y: Math.round(bounds.height * .68) };
  if (mobile) {
    await canvas.dispatchEvent('pointerdown', { clientX: position.x, clientY: position.y, isPrimary: true, pointerId: 1, pointerType: 'touch', bubbles: true });
    await page.clock.runFor(650);
    await canvas.dispatchEvent('pointerup', { clientX: position.x, clientY: position.y, isPrimary: true, pointerId: 1, pointerType: 'touch', bubbles: true });
  } else await canvas.click({ button: 'right', position });
  await expect(page.locator('.coordinate-popup-card')).toBeVisible();
}

const mapSnapshot = (page: Page) => page.evaluate(() => {
  const map = (window as unknown as { forecastMap: import('maplibre-gl').Map }).forecastMap;
  return { center: map.getCenter().toArray(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
});

for (const mobile of [false, true]) test(`forecast map and analysis ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
  await page.setViewportSize({ width: mobile ? 390 : 1280, height: 900 });
  const { requests } = await setup(page);
  await selectPoint(page, mobile);
  const camera = await mapSnapshot(page);
  await page.evaluate(() => {
    const map = (window as unknown as { forecastMap: import('maplibre-gl').Map }).forecastMap;
    map.addSource('fixture-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'cloud-gpx-excluded', type: 'line', source: 'fixture-route' }, 'esri-places-layer');
  });
  await page.locator('.coordinate-popup-card').getByTitle('Chiudi', { exact: true }).click();
  if (mobile) await page.getByRole('button', { name: 'Indice', exact: true }).click();
  await page.getByRole('button', { name: 'Previsione', exact: true }).click();
  await expect(page.locator('.forecast-dates button')).toHaveCount(5);
  await expect(page.locator('.forecast-map-label')).toContainText('Previsione porcini');
  await expect(page.getByRole('button', { name: 'Finferli', exact: true })).toBeDisabled();
  await page.locator('.forecast-dates button').last().click();
  await expect.poll(() => requests.some(path => path.includes('/forecast-tiles/') && path.includes('/2026-10-11/'))).toBe(true);
  expect(await page.evaluate(() => {
    const layers = (window as unknown as { forecastMap: import('maplibre-gl').Map }).forecastMap.getStyle().layers!;
    return layers.findIndex(layer => layer.id === 'funghi-index-layer') < layers.findIndex(layer => layer.id === 'cloud-gpx-excluded');
  })).toBe(true);
  await page.screenshot({ path: `artifacts/forecast-map-${mobile ? 'mobile' : 'desktop'}.png` });
  await page.getByText('Emissione e fonti', { exact: true }).click();
  await expect(page.getByText('Elaborazione FunghiTracker. Score del modello, non probabilità di ritrovamento.', { exact: true })).toBeVisible();
  if (mobile) await page.getByRole('button', { name: 'Nascondi pannello indice' }).click();
  await selectPoint(page, mobile);
  await page.locator('.coordinate-popup-card').getByRole('button', { name: 'Analisi indice' }).click();
  const drawer = page.getByRole('dialog', { name: 'Analisi indice' });
  await expect(drawer.locator('.recharts-line-curve')).toHaveCount(3);
  await expect(drawer.getByText('Previsto', { exact: true })).toBeVisible();
  await expect(drawer.locator('.index-species-switch')).toBeVisible();
  await page.screenshot({ path: `artifacts/forecast-analysis-${mobile ? 'mobile' : 'desktop'}.png` });
  await drawer.locator('.index-history-chart').focus(); await drawer.locator('.index-history-chart').press('End');
  await expect(drawer.locator('.index-history-readout')).toContainText('Porcini previsti 59,0/100');
  await expect(drawer.locator('.index-history-readout')).not.toContainText('Finferli');
  expect(await drawer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await mapSnapshot(page)).toEqual(camera);
  await drawer.getByRole('button', { name: 'Chiudi analisi indice' }).click();
  await expect(page.locator('[data-forecast-map="original"]')).toHaveCount(1);
  if (mobile) await page.getByRole('button', { name: 'Indice', exact: true }).click();
  await page.getByRole('button', { name: 'Ufficiale', exact: true }).click();
  await expect(page.locator('.forecast-map-label')).toHaveCount(0);
  await expect(page.locator('.date-button strong')).toHaveText('2026-10-06');
  expect(await mapSnapshot(page)).toEqual(camera);
});

for (const access of ['guest', 'restricted', 'deletion_pending', 'unknown'] as const) test(`forecast hidden without verified active access: ${access}`, async ({ page }) => {
  const { requests } = await setup(page, access);
  await expect(page.getByRole('button', { name: 'Previsione', exact: true })).toHaveCount(0);
  expect(requests.some(path => /current_forecast|forecast-data|forecast-tiles/.test(path))).toBe(false);
});

for (const status of ['missing', 'expired', 'error'] as const) test(`forecast unavailable does not render old tiles: ${status}`, async ({ page }) => {
  const { requests } = await setup(page, 'active', status);
  await page.getByRole('button', { name: 'Previsione', exact: true }).click();
  await expect(page.locator('.forecast-state')).toBeVisible();
  await expect(page.locator('.forecast-state')).not.toContainText('Verifica');
  await expect(page.locator('.forecast-dates')).toHaveCount(0);
  expect(requests.some(path => /forecast-tiles|forecast-data/.test(path))).toBe(false);
});

test('expiry and logout remove forecast tiles and series immediately', async ({ page }) => {
  const { fixture } = await setup(page);
  await page.getByRole('button', { name: 'Previsione', exact: true }).click();
  await expect(page.locator('.forecast-dates button')).toHaveCount(5);
  await selectPoint(page, false);
  await page.locator('.coordinate-popup-card').getByRole('button', { name: 'Analisi indice' }).click();
  await expect(page.locator('.recharts-line-curve')).toHaveCount(3);
  await page.clock.fastForward(Date.parse(fixture.pointer.valid_until) - now.getTime() + 1);
  await expect(page.locator('.forecast-dates')).toHaveCount(0);
  await expect(page.locator('.recharts-line-curve')).toHaveCount(2);
  await page.evaluate(async () => { const url = '/src/account/client.ts'; const { getAccountSupabaseClient } = await import(url); await getAccountSupabaseClient().auth.signOut({ scope: 'local' }); });
  await expect(page.getByRole('button', { name: 'Previsione', exact: true })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Analisi indice' })).toHaveCount(0);
});

for (const mobile of [false, true]) test(`published public forecast visual ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
  test.skip(process.env.FORECAST_LIVE_VISUAL !== '1', 'Opt-in read-only check of public data; account access remains a fixture.');
  const env = loadEnv('development', process.cwd(), '');
  const response = await fetch(env.VITE_SUPABASE_URL + '/rest/v1/rpc/current_forecast', { method: 'POST', headers: { apikey: env.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: '{}' });
  expect(response.ok).toBe(true);
  const pointer = await response.json() as ForecastPointer;
  expect(pointer?.version).toBeTruthy();
  await page.setViewportSize({ width: mobile ? 390 : 1280, height: 900 });
  await setup(page, 'active', 'ready', pointer);
  await selectPoint(page, mobile);
  await page.locator('.coordinate-popup-card').getByTitle('Chiudi', { exact: true }).click();
  if (mobile) await page.getByRole('button', { name: 'Indice', exact: true }).click();
  await page.getByRole('button', { name: 'Previsione', exact: true }).click();
  await expect(page.locator('.forecast-dates button')).toHaveCount(5);
  await page.screenshot({ path: `artifacts/forecast-published-map-${mobile ? 'mobile' : 'desktop'}.png` });
  if (mobile) await page.getByRole('button', { name: 'Nascondi pannello indice' }).click();
  await selectPoint(page, mobile);
  await page.locator('.coordinate-popup-card').getByRole('button', { name: 'Analisi indice' }).click();
  await expect(page.locator('.index-history-chart .recharts-line-curve')).toHaveCount(3);
  await expect(page.locator('.index-history-state')).toHaveCount(0);
  await expect(page.locator('.index-history-readout')).toContainText('ufficiale');
  await expect(page.locator('.index-score-section')).toBeVisible();
  await page.screenshot({ path: `artifacts/forecast-published-analysis-${mobile ? 'mobile' : 'desktop'}.png` });
});
