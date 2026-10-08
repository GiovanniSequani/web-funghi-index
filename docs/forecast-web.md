# Forecast porcini web

Backend authority: `app-gps-tracker-funghi/docs/forecast-contract.md`,
BE-FORECAST-001 v1. No changes to backend, mobile, legal documents or account
contracts. Buckets are public: the active-account gate is a product/UI gate,
not Storage RLS or a claim of confidentiality.

## UI decision

Two lightweight alternatives considered:

1. Mix official and predicted dates in the existing calendar, marking future
   dates with a different fill. Compact, but a forecast can overlap dates that
   later become official and a date alone does not identify its provenance.
2. Separate `Ufficiale / Previsione` modes, with forecast-only date buttons and
   a persistent `Previsione porcini` map label. Chosen to keep the official
   calendar/version selection untouched and make the distinction explicit,
   including when the mobile control panel is closed.

Existing score colours and opacity remain unchanged. Forecast mode uses a
blue accent and dated buttons with dashed borders; it only supports porcini.
Emission time (Europe/Rome), expiry, source model runs, backend attributions,
source links and available quality caveats are in `Emissione e fonti` details.

The analysis retains its official score, species switch and diagnostics.
The chart extends the official timeline with dashed light-blue porcini
forecast and a shaded forecast region. Official values win on overlapping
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
desktop/mobile mode/date changes, forecast tiles, analysis gap/keyboard
readout, sources, official UI preservation, camera identity, guest/restricted/
deletion_pending/unknown gate, missing/error/expired forecasts and logout.
No real account, cloud upload or backend mutation is needed for these tests.
Screenshots are local/untracked in `artifacts/forecast-*.png`.

Verified on 2026-10-08: TypeScript/production build passed, 169 tests in
44 Vitest files passed, 13 relevant Playwright checks passed. Two additional
opt-in Playwright checks passed with real public Esri/forecast/history/index
objects and simulated account access (not a real-account authorization test).
Public pointer `20261007T152901Z`, manifest checksum and selected chunk
`r03_c04` checksum/float32 values verified read-only. The actual publication
has index-data dated October 7 and history through October 6; the official
porcini anchor handles this lag without rewriting finferli history.
