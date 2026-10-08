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
  if (access === 'active') await expect(page.locator('.date-button strong')).toHaveText('06 ott 2026');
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
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(5);
  await expect(page.locator('.calendar-day.available')).toHaveCount(1);
  await expect(page.locator('.calendar-day.unavailable')).not.toHaveCount(0);
  await page.screenshot({ path: `artifacts/index-calendar-${mobile ? 'mobile' : 'desktop'}.png` });
  await page.getByRole('button', { name: '11 ottobre 2026: Previsione', exact: true }).click();
  await expect(page.locator('.forecast-map-label')).toContainText('Previsione porcini');
  await expect(page.getByRole('button', { name: 'Finferli', exact: true })).toBeEnabled();
  await expect.poll(() => requests.some(path => path.includes('/forecast-tiles/') && path.includes('/2026-10-11/'))).toBe(true);
  expect(await page.evaluate(() => {
    const layers = (window as unknown as { forecastMap: import('maplibre-gl').Map }).forecastMap.getStyle().layers!;
    return layers.findIndex(layer => layer.id === 'funghi-index-layer') < layers.findIndex(layer => layer.id === 'cloud-gpx-excluded');
  })).toBe(true);
  await page.screenshot({ path: `artifacts/forecast-map-${mobile ? 'mobile' : 'desktop'}.png` });
  await expect(page.locator('.forecast-info')).toContainText('Emissione previsione:');
  await expect(page.getByText('Emissione e fonti', { exact: true })).toHaveCount(0);
  await expect(page.locator('.maplibregl-ctrl-attrib-inner')).toContainText('ItaliaMeteo');
  if (mobile) await page.getByRole('button', { name: 'Nascondi pannello indice' }).click();
  await selectPoint(page, mobile);
  await page.locator('.coordinate-popup-card').getByRole('button', { name: 'Analisi indice' }).click();
  const drawer = page.getByRole('dialog', { name: 'Analisi indice' });
  await expect(drawer.locator('.recharts-line-curve')).toHaveCount(3);
  await expect(drawer.getByText('Previsione', { exact: true })).toBeVisible();
  const strokes = await drawer.locator('.recharts-line-curve').evaluateAll(lines => lines.map(line => ({ color: line.getAttribute('stroke'), dashed: line.getAttribute('stroke-dasharray') })));
  const prediction = strokes.find(line => line.dashed === '5 4');
  expect(prediction?.color).toBe('#d69b52');
  expect(strokes.filter(line => line.color === prediction?.color)).toHaveLength(2);
  await expect(drawer.locator('.recharts-reference-line-line[stroke-dasharray]')).toHaveCount(0);
  await expect(drawer.getByText(/ufficiale/i)).toHaveCount(0);
  await expect(drawer.locator('.index-species-switch')).toBeVisible();
  await expect(drawer.locator('.index-history-readout')).toContainText('11 ottobre 2026 · previsione');
  await expect(drawer.locator('.index-current-heading')).toContainText('6 ottobre 2026');
  await page.screenshot({ path: `artifacts/forecast-analysis-${mobile ? 'mobile' : 'desktop'}.png` });
  await drawer.locator('.index-history-chart').focus(); await drawer.locator('.index-history-chart').press('End');
  await expect(drawer.locator('.index-history-readout')).toContainText('Porcini previsti 59,0/100');
  await expect(drawer.locator('.index-history-readout')).not.toContainText('Finferli');
  expect(await drawer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await mapSnapshot(page)).toEqual(camera);
  await drawer.getByRole('button', { name: 'Chiudi analisi indice' }).click();
  await expect(page.locator('[data-forecast-map="original"]')).toHaveCount(1);
  if (mobile) await page.getByRole('button', { name: 'Indice', exact: true }).click();
  await page.getByRole('button', { name: 'Finferli', exact: true }).click();
  await expect(page.locator('.forecast-map-label')).toHaveCount(0);
  await expect(page.locator('.date-button strong')).toHaveText('06 ott 2026');
  expect(await mapSnapshot(page)).toEqual(camera);
});

test('restricted calendar dates remain distinct from absent dates and open access help', async ({ page }) => {
  await setup(page, 'guest');
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await page.getByTitle('Mese successivo', { exact: true }).click();
  await expect(page.getByRole('button', { name: '6 ottobre 2026: Disponibile con accesso completo', exact: true })).toHaveClass(/restricted/);
  await expect(page.getByRole('button', { name: '7 ottobre 2026: Dati assenti', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '6 ottobre 2026: Disponibile con accesso completo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Chiudi avviso accesso' })).toBeVisible();
});

for (const mobile of [false, true]) test(`foreground revalidation keeps calendar, tiles and camera stable ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
  await page.setViewportSize({ width: mobile ? 390 : 1280, height: 900 });
  await setup(page);
  await selectPoint(page, mobile);
  const camera = await mapSnapshot(page);
  await page.locator('.coordinate-popup-card').getByTitle('Chiudi', { exact: true }).click();
  if (mobile) await page.getByRole('button', { name: 'Indice', exact: true }).click();
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(5);
  await page.getByRole('button', { name: '11 ottobre 2026: Previsione', exact: true }).click();
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await page.evaluate(() => {
    const state = window as unknown as { forecastMap: import('maplibre-gl').Map; refreshSource: unknown; removedSources: number };
    state.refreshSource = state.forecastMap.getSource('funghi-index-source');
    state.removedSources = 0;
    const original = state.forecastMap.removeSource;
    state.forecastMap.removeSource = function (id) { if (id === 'funghi-index-source') state.removedSources++; return original.call(this, id); };
  });
  const pending: (() => void)[] = [];
  await page.route('**/rest/v1/rpc/*', async route => {
    if (/current_forecast|record_my_meaningful_activity/.test(new URL(route.request().url()).pathname)) await new Promise<void>(resolve => pending.push(resolve));
    return route.fallback();
  });
  // Exercise the actual browser visibility listeners with both requests held pending.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => pending.length).toBe(2);
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(5);
  await expect(page.locator('.forecast-map-label')).toContainText('11 ott');
  const sameSource = () => page.evaluate(() => {
    const state = window as unknown as { forecastMap: import('maplibre-gl').Map; refreshSource: unknown; removedSources: number };
    return { same: state.forecastMap.getSource('funghi-index-source') === state.refreshSource, removed: state.removedSources };
  });
  expect(await sameSource()).toEqual({ same: true, removed: 0 });
  const replies = Promise.all(['current_forecast', 'record_my_meaningful_activity'].map(rpc => page.waitForResponse(response => response.url().endsWith('/' + rpc))));
  pending.forEach(resolve => resolve());
  await replies;
  await page.clock.runFor(150);
  expect(await sameSource()).toEqual({ same: true, removed: 0 });
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(5);
  expect(await mapSnapshot(page)).toEqual(camera);
  await expect(page.locator('[data-forecast-map="original"]')).toHaveCount(1);
});

test('foreground account restriction still removes forecasts and blocks analysis', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(5);
  await page.getByRole('button', { name: '11 ottobre 2026: Previsione', exact: true }).click();
  await page.route('**/rest/v1/rpc/record_my_meaningful_activity', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ account_state: 'restricted', full_access: false, needs_terms_action: true, restriction_reason: 'terms_outdated' }) }));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.forecast-map-label')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Chiudi avviso accesso' })).toBeVisible();
});

for (const width of [320, 820]) test(`index calendar fits a ${width}px viewport`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 320 ? 700 : 760 });
  await setup(page);
  if (width === 320) await page.getByRole('button', { name: 'Indice', exact: true }).click();
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(5);
  const layout = await page.locator('#index-control-panel').evaluate(el => {
    const box = el.getBoundingClientRect();
    const legend = el.querySelector('.calendar-legend')!.getBoundingClientRect();
    return { fitsWidth: el.scrollWidth <= el.clientWidth, fitsHeight: el.scrollHeight <= el.clientHeight + 1, legendVisible: legend.bottom <= box.bottom, top: box.top };
  });
  expect(layout).toMatchObject({ fitsWidth: true, fitsHeight: true, legendVisible: true });
  expect(layout.top).toBeGreaterThan(0);
  await page.screenshot({ path: `artifacts/index-calendar-${width}.png` });
});

for (const access of ['guest', 'restricted', 'deletion_pending', 'unknown'] as const) test(`forecast hidden without verified active access: ${access}`, async ({ page }) => {
  const { requests } = await setup(page, access);
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(0);
  expect(requests.some(path => /current_forecast|forecast-data|forecast-tiles/.test(path))).toBe(false);
});

for (const status of ['missing', 'expired', 'error'] as const) test(`forecast unavailable does not render old tiles: ${status}`, async ({ page }) => {
  const { requests } = await setup(page, 'active', status);
  await expect(page.locator('.forecast-state')).toBeVisible();
  await expect(page.locator('.forecast-state')).not.toContainText('Verifica');
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(0);
  expect(requests.some(path => /forecast-tiles|forecast-data/.test(path))).toBe(false);
});

test('expiry and logout remove forecast tiles and series immediately', async ({ page }) => {
  const { fixture } = await setup(page);
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(5);
  await page.getByRole('button', { name: '11 ottobre 2026: Previsione', exact: true }).click();
  await selectPoint(page, false);
  await page.locator('.coordinate-popup-card').getByRole('button', { name: 'Analisi indice' }).click();
  await expect(page.locator('.recharts-line-curve')).toHaveCount(3);
  await page.clock.fastForward(Date.parse(fixture.pointer.valid_until) - now.getTime() + 1);
  await expect(page.locator('.forecast-map-label')).toContainText('Non disponibile');
  await expect(page.locator('.recharts-line-curve')).toHaveCount(2);
  await page.evaluate(async () => { const url = '/src/account/client.ts'; const { getAccountSupabaseClient } = await import(url); await getAccountSupabaseClient().auth.signOut({ scope: 'local' }); });
  await expect(page.locator('.forecast-map-label')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Analisi indice' })).toHaveCount(0);
});

test('a shorter new forecast does not substitute another day for the selected date', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(5);
  await page.getByRole('button', { name: '11 ottobre 2026: Previsione', exact: true }).click();
  const next = forecastFixture();
  next.pointer.version = next.manifest.version = '20261008T090000Z';
  next.pointer.issued_at = next.manifest.issued_at = '2026-10-08T09:00:00Z';
  next.pointer.valid_until = next.manifest.valid_until = '2026-10-09T22:00:00Z';
  next.manifest.dates = ['2026-10-08', '2026-10-09'];
  next.pointer.manifest_path = next.pointer.version + '/manifest.json';
  next.manifest.tile_url_template = `forecast-tiles/${next.pointer.version}/{date}/porcini/{z}/{x}/{y}.png`;
  const chunk = deflateSync(Buffer.alloc(50 * 50 * 2 * 4));
  next.manifest.chunks = next.manifest.chunks.map(c => ({ ...c, path: c.path.replace('20261007T152901Z', next.pointer.version), bytes: chunk.length, sha256: hash(chunk) }));
  next.manifest.quality = next.manifest.quality.filter(q => next.manifest.dates.includes(q.date));
  const manifest = JSON.stringify(next.manifest);
  next.pointer.manifest_sha256 = hash(manifest);
  await page.route('**/rest/v1/rpc/current_forecast', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(next.pointer) }));
  await page.route('**/forecast-data/**/manifest.json', route => route.fulfill({ contentType: 'application/json', body: manifest }));
  await page.getByTitle('Aggiorna indice', { exact: true }).click();
  await expect(page.locator('.forecast-info')).toContainText('08/10/2026');
  await expect(page.locator('.date-button strong')).toHaveText('11 ott 2026');
  await expect(page.locator('.forecast-map-label')).toContainText('Non disponibile');
  await expect(page.locator('.forecast-state')).toContainText('Scegli un’altra data');
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted')).toHaveCount(2);
  await page.getByRole('button', { name: '9 ottobre 2026: Previsione', exact: true }).click();
  await expect(page.locator('.forecast-map-label')).toContainText('09 ott');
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
  await page.getByRole('button', { name: /Apri calendario indice/ }).click();
  await expect(page.locator('.calendar-day.predicted').first()).toBeVisible();
  await page.locator('.calendar-day.predicted').last().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { forecastMap: import('maplibre-gl').Map }).forecastMap.isSourceLoaded('funghi-index-source'))).toBe(true);
  await page.screenshot({ path: `artifacts/forecast-published-map-${mobile ? 'mobile' : 'desktop'}.png` });
  if (mobile) await page.getByRole('button', { name: 'Nascondi pannello indice' }).click();
  await selectPoint(page, mobile);
  await page.locator('.coordinate-popup-card').getByRole('button', { name: 'Analisi indice' }).click();
  await expect(page.locator('.index-history-chart .recharts-line-curve')).toHaveCount(3);
  await expect(page.locator('.index-history-state')).toHaveCount(0);
  await expect(page.locator('.index-history-readout')).not.toContainText('ufficiale');
  await expect(page.locator('.index-score-section')).toBeVisible();
  await page.screenshot({ path: `artifacts/forecast-published-analysis-${mobile ? 'mobile' : 'desktop'}.png` });
});
