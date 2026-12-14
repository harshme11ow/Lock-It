# HarshyPi synchronization

The app writes to its own local SQLite database. The workspace, queued operations, conflicts, and pulled cursors share a transaction. Tauri sends asynchronous HTTPS requests after local saves. HarshyPi runs one Python standard library process and a dedicated SQLite WAL database.

Local mode is the default. An enrolled workspace can use HarshyPi or Supabase task sync. Supabase social permissions and demo workspace storage are independent.

## HTTP API v1

Use the private Tailscale HTTPS base path `/lock-it/api/v1`. Send `Authorization: Bearer <device-credential>` on `/device` and `/exchange`. Validate the returned server and device UUIDs on every exchange.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Reachability, schema and policy, service version, build fingerprint, and supported capabilities |
| `GET /device` | Authenticated device identity and schema and policy version |
| `POST /exchange` | Submit operations and retrieve changes after a scope cursor |
| `POST /enroll` | Optional owner-only registration using Tailscale Serve identity |

The enrollment route is proxied to a mode-0600 Unix socket inside Lock It’s protected runtime directory. It validates the configured owner’s `Tailscale-User-Login` header. The regular loopback HTTP listener has no enrollment route. The Windows client generates an individual random credential, stores it in Credential Manager, and submits `deviceName` and `token` through native HTTPS. The daemon stores the token hash, returns the existing device identity for a retry, and rejects a revoked token. Remove an untrusted device from Tailscale as well as revoking its Lock It credential. [Tailscale identity headers](https://tailscale.com/docs/features/tailscale-serve#identity-headers)

The automatic setup uses the existing merge and snapshot code with core-only consent. On an untouched new workspace it restores a saved server profile. Local edits made while waiting for connectivity use normal conflict review. The setup intent is stored in local preferences and excluded from sync, export, and import.

Send `schema: 1`, `policy: 1`, `scope`, `cursor`, and `operations`. Each operation carries `opId`, `deviceId`, `kind`, `entity`, `scope`, `baseRevision`, `operation` (`put` or `delete`), UTC `timestamp`, `schema`, a `resolution` flag, and a `payload` or null tombstone. Each reply includes the authenticated identity, `receipts`, `changes`, `cursor`, and `more`. Receipts contain the operation UUID, acceptance or conflict status, and the corresponding versioned record. Records carry kind, entity ID, scope, entity revision, server sequence, and payload.

Identical retries receive the original durable receipt. Reusing an operation UUID with a different body returns HTTP 409. The client commits the new cursor with the applied state before requesting another page. The server accepts requests up to 2 MiB and 48 operations, and returns bounded pages of up to 48 changes. Windows sends up to eight operations or 1 MiB per request.

The server uses indexed scope and sequence scans. Its tables are `meta`, `devices`, `changes`, `heads`, and `receipts`. `heads` addresses the latest revision. `changes` preserves the audit history and supplies merge bases. A SQL transaction commits each batch and its receipts. History and tombstones currently grow with accepted edits.

The 0.5.0 service reports `version`, `build`, `policy`, and `capabilities.intentions` on `/health` alongside `status` and `schema`. Compare the build fingerprint with `python3 -IB server.py --version` on the staged three-file bundle. It hashes the exact bytes of `server.py`, `schema.sql`, and `records-v1.json` once at process startup. Compare artifacts with the same line endings. The authenticated `/device` capability still controls client negotiation. Legacy health responses remain valid evidence of reachability and schema only.

A cursor beyond the journal tip returns `409 cursor_ahead` before the server applies any upload in that request. A restored database can also reuse sequence numbers and revisions at or below an existing cursor. Clients could then skip records silently. Stage older backups with a new server identity and revoked credentials using the [recovery procedure](HOMELAB_DEPLOYMENT.md#restore-an-older-backup). Never reset a returning client's cursor in place as a substitute for reconciliation.

### Journal retention

Keep the full v1 journal. The server needs old revisions for three-way merge, receipt targets for exact replay, current heads including tombstones, and the ordered stream for each scope. A successful response proves neither that the client committed its cursor nor that an offline device has discarded its queued base revisions. The configured backup rotation bounds snapshot copies only. Revoking a device also does not establish which history is removable.

An eventual compacting protocol needs durable per-device, per-scope acknowledgments after the client transaction, a floor for each retained feed, and a snapshot/reconciliation path for devices below that floor. It must still replay accepted operation IDs and preserve tombstones, and must surface edits whose merge bases have been retired for explicit review. Those are shared protocol and persistence changes for Integration review. For now, measure bytes and journal growth during preflight and use free disk headroom and backup scheduling to manage storage.

Run `node scripts/generate-sync-schema.mjs` after changing a wire model. Review `sync-server/records-v1.json` and version any incompatible changes. Keep client and server schema, migrations and scoring policy in sync.

## Data and conflict rules

Core synchronization covers the profile and accountability settings, tasks, templates, recurring occurrences, task events, committed plans, check-in state, recovery timing and completion, score history and corrections, and completed focus sessions. The scoring engine derives scores from synchronized inputs. Scheduled check-ins and their penalties use stable occurrence IDs. Recurring occurrences and recovery actions also have stable IDs. Device preferences, AI credentials and endpoints, and running timers stay local.

Written check-in responses, historical task notes and recovery text share a private scope. Chats and daily debriefs, coach memory, and each wellness category are independently configurable. The client maintains a cursor per scope. Polling starts at 45 seconds when visible, with a longer interval when hidden. Focus, local edits, launch, reconnection and manual sync can request an earlier exchange. Failures use exponential backoff with jitter.

Lock It 0.4.0 adds the opt-in `intentions` scope. The authenticated `/device` response advertises it with `intentions: true`. Core sync and older clients continue on protocol version 1. A new client with the scope selected keeps its pending Intentions operations locally when an older server omits the flag. Each shared Intentions record is identified by `reinforcement:<collection>:<id>`. Directives, rules, opportunities, reviews, challenges, attempts, schedule settings, and training preferences are shared. Device notification consent, delivery history, foreground executable rules, and Windows settings are excluded. Equivalent scheduled opportunities preserve the accepted server record. Concurrent edits to a private record use the existing conflict review.

The server merges non-overlapping fields against the submitted base revision. Concurrent edits to the same field need a user decision. One plan per date is canonical. A rest day preserves the previous commitment snapshot. Replacing a competing plan requires explicit resolution and retains the prior revision. Tasks retain deletion timestamps. Supported deletes leave tombstones. A copied task starts its own history.

Local SQLite keeps reviewed conflict records and the operations displaced by a task conflict. A pre-disconnect snapshot preserves that audit information along with any queued data.

The score engine counts at most one deduction per eligible occurrence ID. Existing delivery and grace rules govern eligibility. Check-in completion removes corresponding in-app reminders. A connected client can prefer one device for Windows reminders, and local reminders resume when the connection expires.

## iOS

Use the same HTTPS API over the device’s tailnet. Store credentials in Keychain and persist the workspace, cursor, and outbox in a local transaction. Reuse the protocol fixtures and scoring tests before enabling writes. Sync on foreground and use permitted opportunistic background execution. Schedule local reminders independently of polling.
