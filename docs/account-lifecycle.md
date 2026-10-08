# Account lifecycle frontend

This document describes the web enforcement of the FunghiTracker contributor
account lifecycle. The backend contracts remain authoritative.

## Entry points

- src/account/useAccountLifecycle.ts loads public lifecycle configuration and
  the authenticated account access state.
- src/account/lifecycleClient.ts is the only adapter for lifecycle RPCs.
- src/account/AccountLifecyclePanel.tsx renders restricted, terms-action,
  security, inactivity, and deletion-pending states.
- src/legal/ contains the bundled legal documents and public /termini and
  /privacy pages.
- src/account/AccountArchiveDrawer.tsx gates every archive load and action on
  the server-provided full_access result.

The map remains mounted while account panels change state. Lifecycle updates
clear private archive state when access is lost but do not change map camera,
zoom, bearing, or pitch.

Foreground and explicit refreshes recheck the backend without setting initial
loading for the same already verified session. This avoids hiding map forecasts
and reloading index dates while a routine check is pending. Logout or a different
user never reuses that access; a failed check clears it immediately. Obsolete
replies cannot overwrite a newer session or an access update from an account
action. Private operations remain server-authorized by RPC/RLS, not by this
temporary UI continuity.

## Backend authority and fail-closed behavior

When lifecycle is enabled, the browser never derives access from the JWT,
profile metadata, or local checkboxes. It calls get_my_account_access and
allows GPX archive operations only when the response contains full_access:
true. Missing, invalid, or failed access responses remain limited.

get_account_lifecycle_public_config controls rollout. A missing RPC (PGRST202,
PostgreSQL 42883, or equivalent schema-cache error) is treated as the legacy
deployment and preserves the current archive behavior. A present API with
lifecycle_enabled: false also preserves legacy behavior. Other configuration
failures are not downgraded to legacy access.

The frontend calls record_my_legal_notice_seen only after the exact bundled
documents are visible. Acceptance/refusal sends exact versions and source web.
Meaningful activity is recorded only for interactive login, foreground
session, or an explicit account action.

A lifecycle-enabled registration sends the username, current Terms and Privacy
versions, acceptance flags, and source web. It does not reuse the legacy
raw-GPX research consent as an access condition.

## Legal documents

Bundled versions are Terms 1.0 and Privacy 1.0, published on 6 September
2026. Acceptance is disabled if the versions requested by the backend do not
exactly match the bundled versions.

Cloudflare serves /termini and /privacy through its native SPA fallback. The build intentionally contains no top-level 404.html and no _redirects rules that rewrite to /index.html, because that target is canonicalized to / and would discard the client route before React starts.

## Restricted and deletion states

Restricted accounts can read the legal documents, accept or refuse the current
versions when permitted by the backend, refresh account state, contact support,
or sign out. They cannot load profile/archive rows, Storage objects, markers,
or GPX actions.

Deletion-pending and security-restricted accounts are not offered autonomous`r`nreactivation. When the account-rights APIs are available, restricted users can`r`nrequest export and deletion without regaining GPX archive access. The UI never`r`npresents deletion as completed before the backend actually completes it.

## Export email handoff

The HTTPS entry point for a future export-ready email is
`/mappa/?account=1`. Logged-out visitors remain in the account drawer until
they authenticate; mounting the authenticated rights panel then reloads the
latest `account_export_jobs` row through the existing RLS-protected query.
The URL does not carry or consume an export ID, Storage path, signed URL,
token, or email address.

Pending exports are described as background work and always state that the
download expires. The UI does not promise an email notification by default:
`exportReadyEmailOperational` must be enabled only after OPS-004 and
BE-EMAIL-004 are confirmed live. Expired jobs offer a new request and the
download client rejects them before contacting private Storage.

## Verification

Run npm.cmd test, npm.cmd run build, and npm.cmd run test:e2e.

Unit coverage includes legacy rollout fallback, fail-closed access,
server-exact RPC arguments, lifecycle signup metadata, document version
matching, terms notice timing, and deletion-pending UI.

## Security hardening status (2026-09)

The web remediation for SEC-AUD-006, SEC-AUD-010, SEC-AUD-015 and the web
part of SEC-AUD-018 is implemented. GPX import and cloud rendering check the
server-published size limits before full reads. Raw XML receives an incremental
complexity preflight before `arrayBuffer()` and `DOMParser`; gzip input receives
header and ISIZE checks before bounded streaming decompression, followed by the
same incremental XML preflight. DTD/ENTITY, malformed, multi-member, oversized,
or anomalous files are rejected before map rendering. MapLibre is pinned to
6.4.1 and the
application keeps static attributions plus React DOM popups. HSTS is applied
globally, while both deletion-route spellings use no-store/no-referrer.

Tile discovery and export status polling now use bounded exponential backoff,
jitter, Retry-After where exposed, and offline pause. Manual refresh remains
available when the polling limit is reached. This is frontend evidence only;
Cloudflare header delivery and backend worker behavior still require their
respective production checks.
