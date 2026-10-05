import { expect, test, type Page } from '@playwright/test';
import type { Map, Marker } from 'maplibre-gl';

type Probe = { map: Map; marker: Marker };
declare global { interface Window { selectionProbe: Probe } }

async function prepareMap(page: Page, authenticated = false) {
  await page.route('**/*.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    let payload: unknown;
    if (path.endsWith('get_account_lifecycle_public_config')) payload = { lifecycle_enabled: false };
    else if (path.endsWith('tile_sets.json')) payload = { tileSets: [{ date: '2026-10-05', version: '1' }, { date: '2026-09-27', version: '1' }] };
    else if (path.endsWith('/user_profiles')) payload = { username: 'selection_test' };
    else if (path.endsWith('/user_gpx_tracks') || path.endsWith('/account_export_jobs')) payload = [];
    else return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(payload) });
  });
  await page.goto('/');
  const tile = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#213b2b';
    context.fillRect(0, 0, 256, 256);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.route('**/MapServer/tile/**', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from(tile, 'base64'),
  }));
  if (authenticated) {
    await page.evaluate(async () => {
      const moduleUrl = '/src/supabaseTiles.ts';
      const { SUPABASE_URL } = await import(moduleUrl);
      const ref = new URL(SUPABASE_URL).hostname.split('.')[0];
      const user = { id: '9656ae68-e657-42b0-8f15-c956b6c4d55d', email: 'selection@example.test', aud: 'authenticated', role: 'authenticated', user_metadata: { username: 'selection_test' }, app_metadata: {}, created_at: new Date().toISOString() };
      const payload = btoa(JSON.stringify({ sub: user.id, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).replace(/=/g, '');
      localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify({ user, access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.fixture`, refresh_token: 'fixture', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer' }));
    });
  }
  await page.goto('/mappa/');
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  if (!authenticated) await page.getByRole('button', { name: 'Chiudi avviso accesso' }).click();
  else await expect(page.locator('.account-launcher strong')).toHaveText('selection_test');
  await page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').find(entry => /\/maplibre-gl\.mjs(?:\?|$)/.test(entry.name))?.name;
    if (!url) throw new Error('MapLibre module not loaded');
    const lib = await import(url);
    const original = lib.Marker.prototype.addTo;
    lib.Marker.prototype.addTo = function (map: Map) {
      if (this.getElement().classList.contains('selected-coordinate-marker')) window.selectionProbe = { map, marker: this };
      return original.call(this, map);
    };
  });
  await page.locator('.maplibregl-canvas').evaluate(el => el.setAttribute('data-selection-map', 'original'));
}

async function selectPoint(page: Page, touch: boolean, x = .46, y = .64) {
  const canvas = page.locator('.maplibregl-canvas');
  const bounds = (await canvas.boundingBox())!;
  const position = { x: Math.round(bounds.width * x), y: Math.round(bounds.height * y) };
  if (touch) {
    const pointer = { clientX: bounds.x + position.x, clientY: bounds.y + position.y, isPrimary: true, pointerId: 1, pointerType: 'touch', bubbles: true };
    await canvas.dispatchEvent('pointerdown', pointer);
    await page.waitForTimeout(650); // The app's long-press gesture has a 600 ms threshold.
    await canvas.dispatchEvent('pointerup', pointer);
  } else await canvas.click({ button: 'right', position });
  await expect(page.locator('.coordinate-popup-card')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Punto selezionato' })).toHaveCount(1);
  const marker = (await page.locator('.selected-coordinate-marker').boundingBox())!;
  expect(marker.x + marker.width / 2).toBeCloseTo(bounds.x + position.x, 0);
  expect(marker.y + marker.height / 2).toBeCloseTo(bounds.y + position.y, 0);
  const error = await page.evaluate(({ x, y }) => {
    const { map, marker } = window.selectionProbe;
    const expected = map.unproject([x, y]);
    const actual = marker.getLngLat();
    return Math.abs(expected.lng - actual.lng) + Math.abs(expected.lat - actual.lat);
  }, position);
  expect(error).toBeLessThan(1e-8);
}

const camera = (page: Page) => page.evaluate(() => {
  const map = window.selectionProbe.map;
  return { center: map.getCenter().toArray(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
});

for (const mobile of [false, true]) {
  test(`selection marker position and cleanup ${mobile ? 'touch' : 'desktop'}`, async ({ page }) => {
    await page.setViewportSize({ width: mobile ? 390 : 1280, height: 844 });
    await prepareMap(page);
    await selectPoint(page, mobile);
    await page.screenshot({ path: `node_modules/.cache/visual-checks/selection-${mobile ? 'mobile' : 'desktop'}.png` });
    const initial = await camera(page);
    expect(initial).toEqual({ center: [11.05, 46.18], zoom: 9, bearing: 0, pitch: 0 });
    await selectPoint(page, mobile, .53, .72);
    expect(await camera(page)).toEqual(initial);
    await page.locator('.coordinate-popup-card').getByTitle('Chiudi', { exact: true }).click();
    await expect(page.locator('.selected-coordinate-marker')).toHaveCount(0);
    await selectPoint(page, mobile);
    await page.getByRole('button', { name: 'Mostra dati', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Dettagli del punto' })).toBeVisible();
    await expect(page.locator('.selected-coordinate-marker')).toHaveCount(1);
    await page.getByRole('button', { name: 'Chiudi dettagli del punto' }).click();
    await expect(page.locator('.selected-coordinate-marker')).toHaveCount(0);
    await expect(page.locator('.coordinate-popup-card')).toHaveCount(0);
    expect(await camera(page)).toEqual(initial);
    await selectPoint(page, mobile);
    if (mobile) await page.waitForTimeout(1000); // Ignore the synthetic click suppression after long press.
    await page.locator('.maplibregl-canvas').click({ position: { x: mobile ? 100 : 500, y: 650 } });
    await expect(page.locator('.selected-coordinate-marker')).toHaveCount(0);
    await expect(page.locator('[data-selection-map="original"]')).toHaveCount(1);
  });
}

test('analysis closes the selection marker and preserves a rotated camera', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await prepareMap(page, true);
  await selectPoint(page, false);
  await page.evaluate(() => window.selectionProbe.map.jumpTo({ zoom: 10.75, bearing: 27, pitch: 35 }));
  const initial = await camera(page);
  await selectPoint(page, false, .5, .7);
  expect(await camera(page)).toEqual(initial);
  await page.getByRole('button', { name: 'Analisi indice', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Analisi indice' })).toBeVisible();
  await expect(page.locator('.selected-coordinate-marker')).toHaveCount(1);
  await page.getByRole('button', { name: 'Chiudi analisi indice' }).click();
  await expect(page.locator('.selected-coordinate-marker')).toHaveCount(0);
  expect(await camera(page)).toEqual(initial);
  await expect(page.locator('[data-selection-map="original"]')).toHaveCount(1);
});
