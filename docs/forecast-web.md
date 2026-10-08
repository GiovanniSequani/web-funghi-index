# Forecast porcini web

Backend authority: `app-gps-tracker-funghi/docs/forecast-contract.md`,
BE-FORECAST-001 v1. No changes to backend, mobile, legal documents or account
contracts. Buckets are public: the active-account gate is a product/UI gate,
not Storage RLS or a claim of confidentiality.

## UI decision

The initial separate-mode layout was superseded after user review:

- One calendar and chronological previous/next date navigation. Green dates
  have published index data; blue dates extend that series with porcini
  predictions; muted red means absent. Restricted dates keep the distinct
  access-required hatching and open the existing access notice.
- Published dates win overlaps and automatically use the latest version.
  Forecast dates do not fill older holes in the published series.
- Choosing a blue date selects porcini. Finferli remains selectable and
  returns to the previously selected index date, never to a finferli forecast.
- Date/type remain visible in the date selector. A persistent dated
  `Previsione porcini` map label remains when controls are closed.
- Mobile expands the calendar panel to fit it. Opacity controls are hidden
  only while the calendar is open, without resetting their state.
- No user-facing "official" terminology, mode toggle, version buttons or
  source-details window. Emission is a single Europe/Rome timestamp;
  required source names, licences and links are in native map attribution.

The analysis retains its current score, species switch and diagnostics,
explicitly dated separately from the selected chart day. The chart opens on
the map's selected date where available. It extends the index timeline with
a dashed porcini forecast in the same amber as the historical porcini line,
plus a subtle blue forecast region. Only one solid selection cursor remains;
today is emphasized on the date axis rather than another vertical line.
Published values win on overlapping
dates. Finferli remains official-only. NaN/missing dates remain gaps.
If `index-data` is newer than `index-history`, its official porcini score
anchors the curve and excludes overlapping forecast dates, while the
finferli history is not extended or rewritten.
The connector starts at the last official porcini value only if the first
forecast date is the immediately following calendar day. Readout/tooltips
identify forecast values; no diagnostic factors are invented for forecasts.

## Access and freshness

- Requires an authenticated session and a verified server account state
  `active` with `full_access=true`; hidden during loading/errors, for guests,
  restricted/deletion_pending accounts and the unverified legacy fallback.
- One pointer only: `current_forecast` RPC using the existing anon-key
  Supabase client. No `current.json`, listing or historical discovery.
- Recheck every 60 seconds while visible/online, on returning to the page,
  after connectivity resumes and on explicit refresh. Refresh failure/null
  never falls back to previously loaded forecast values.
- Background checks keep an already verified, unexpired forecast visible
  while pending. The same version/checksum/emission/expiry preserves object
  identity: no tile-source rebuild or point-series reload. A new emission
  replaces it atomically. Failure/null/expiry/access loss still removes it.
- A deadline timer removes forecast tiles and point series at `valid_until`,
  even without another request. Every point/tile load also checks expiry.
- Versioned manifest and chunks use HTTP/CDN cache. In-memory manifest keyed
  by pointer version/checksum; chunk cache is capped at 12 chunks and cleared
  when version/access changes. Pointer itself has no persistent cache.
- Abort previous requests and ignore their replies on point/version/access
  changes. Forecast errors never hide available official history/diagnostics.

## Read contract

Manifest SHA-256 is verified when Web Crypto is available. Validate fixed v1
grid/layout, version identity, ordering, dates, safe inventoried paths, units
and zoom bounds. Reject outside bbox before nearest-cell clamping.
Read only the selected chunk, verify compressed length/SHA-256, decompress
zlib into a bounded buffer and decode little-endian float32 `[row,col,date]`.
NaN becomes null; malformed/non-finite/out-of-range scores are rejected.
Tile zooms come from the manifest, with MapLibre overzoom. No score sampling
from tile colours. No camera commands or map remounts; route overlays remain
above the index raster layer.

## Verification

`src/forecast/forecast.test.ts` and `useForecast.test.tsx` cover access gate,
expiry, pointer/layout/path checks, bbox/chunk boundaries, NaN/float32/zlib,
checksums/cache/abort, official precedence and stale point replies.
`e2e/forecast.spec.ts` uses mocked disposable sessions and contract fixtures:
desktop/mobile calendar/date changes, forecast tiles, analysis gap/keyboard
readout, source credits, current diagnostics preservation, camera identity, guest/restricted/
deletion_pending/unknown gate, missing/error/expired forecasts and logout.
No real account, cloud upload or backend mutation is needed for these tests.
Calendar checks additionally cover 320px and 820px viewports, date colours,
restricted-date actions, shared line colours and absence of dashed cursors.
Screenshots are local/untracked in `artifacts/forecast-*.png` and
`artifacts/index-calendar-*.png`.

Initial verification on 2026-10-08: TypeScript/production build passed, 169 tests in
44 Vitest files passed, 13 relevant Playwright checks passed. Two additional
opt-in Playwright checks passed with real public Esri/forecast/history/index
objects and simulated account access (not a real-account authorization test).
Public pointer `20261007T152901Z`, manifest checksum and selected chunk
`r03_c04` checksum/float32 values verified read-only. The actual publication
has index-data dated October 7 and history through October 6; the official
porcini anchor handles this lag without rewriting finferli history.

UI review verification, 2026-10-08: TypeScript/production build passed;
172 Vitest tests in 45 files passed; 19 focused Playwright checks passed,
including the two read-only public-data checks. Viewports: 320, 390, 820 and
1280px. Reviewed screenshots, expanded the mobile calendar to avoid clipping,
removed duplicate graph cursors/legend items, dated current factors separately
and moved attribution above the desktop legend. New-emission tests cover a
shorter forecast losing the selected date without silently replacing it.
Real-data screenshots used the latest published `current_forecast` pointer; the browser
waited for the forecast raster source to load. Account sessions/access were
fixtures; no real account was used or modified.

Foreground-refresh regression checks, 2026-10-08: 179 unit tests passed;
TypeScript/production build passed; 17 fixture-based Playwright checks passed
(the two optional public-data checks were skipped). Desktop/mobile tests hold
both foreground account and forecast requests pending and assert that calendar
dates, the existing raster source and map camera remain unchanged before and
after same-emission responses. A server restriction still removes forecasts.
