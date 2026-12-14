# Deploy Lock It to HarshyPi

The intended private API is `https://harshypi.taildac125.ts.net:8443/lock-it/api/v1`. Confirm the path and port against the live configuration before enabling it.

## December 7 preflight

HarshyPi identified itself through the existing telemetry endpoint as a Raspberry Pi 3 Model B Rev 1.2. The 1:04 p.m. ET sample showed 0.6% CPU, 441 MiB of 905 MiB RAM in use, and 5.83 GiB of 28.69 GiB used on the root filesystem. The portal, app inventory, telemetry, Mission Control, operations, and DNS dashboard returned HTTP 200 over private HTTPS. The proposed Lock It health route returned HTTP 404.

The verified SSH audit found Debian 13.8 on aarch64 with Python 3.13.5 and SQLite 3.46.1. Loopback port 8789 was available. Tailscale Serve exposed only private HTTPS listeners on 443, 8443 and 10443. Port 8443 already had the portal at its root and no Lock It mount. Pi-hole answered a loopback DNS query for localhost. The latest Job Scout backup and HomeLab export jobs both reported success.

HarshyPi passed all seven API, restart and backup tests in an isolated staging directory. In a burst of 40 loopback upload-and-pull pairs, the median was 20.3 ms and p95 was 20.6 ms. The server used approximately 26 MiB peak RSS and 0.79 CPU seconds during the burst. The service limits use 48 MiB memory pressure, an 80 MiB memory ceiling, and a 25% single-core CPU quota. The live install requires a sudo-authorized session.

The disk-backed test on the Pi's ext4 root filesystem measured 73.5 ms median and 112.5 ms p95 for 40 upload-and-pull pairs. The process wrote about 5.4 MiB during the burst. An isolated Windows and Pi test passed bidirectional synchronization over the tailnet SSH tunnel, automatic service recovery, and idempotent operation replay after a forced restart.

## Verified live deployment

Lock It started on December 7, 2026 at 1:12 p.m. ET. The enabled service binds to loopback port 8789 as `lockit-sync`. The expected API is live on the `:8443/lock-it` mount, and the existing Serve listeners and root routes stayed in place. The first verified SQLite backup finished at 1:12 p.m. ET. HomeLab Operations discovers the active service and timer without a portal restart.

Seven HTTPS health checks from Windows took 265 ms median. A disposable credential authenticated successfully and returned HTTP 401 after revocation. A post-install telemetry sample showed 0.7% host CPU and 325 MiB RAM in use. The Lock It process measured approximately 14 MiB resident and 25 MiB peak RSS. The Pi kernel exposes CPU, I/O, and process controllers. The configured systemd memory ceilings require a memory controller and are inactive on this boot.

The HomeLab portal, Job Scout, Mission Control, telemetry, operations, and DNS pages responded after deployment. Pi-hole resolved localhost, and the existing backup jobs retained their last successful results.

## Preflight

1. Read the HomeLab runbook and `AGENTS.md` files. Capture `uptime`, `free -m`, `df -h /`, `uname -m`, active services and timers, `ss -ltn`, Tailscale Serve and Funnel status. Check the portal, Job Scout, Mission Control, telemetry, Pi-hole, and scheduled backups. Time the checks from a tailnet client.
2. Verify Python 3.9 or later with SQLite JSON support. Check the loopback port and HTTPS mount. Determine whether the `:8443` listener uses Serve or another proxy. Back up the existing Serve JSON and affected configuration to protected storage.
3. Confirm the selected HTTPS origin has Funnel disabled. Keep existing listeners, paths, access controls and jobs in place.

## Install and verify

For the audited HarshyPi layout, stage `deploy/harshypi/install.sh`, the three unit files, `sync-server/server.py`, `sync-server/schema.sql`, and `sync-server/records-v1.json` together in a private directory. Run `sudo /usr/bin/bash /path/to/staging/install.sh` from a trusted terminal. It verifies the existing route and loopback port, takes a root-only Serve snapshot, installs the dedicated account and units, checks loopback, and adds and verifies only the Lock It mount.

For a manual install, place the three runtime files in root-owned `/opt/lock-it-sync`. Create the system user and group `lockit-sync` with a disabled shell. Install the three unit files into `/etc/systemd/system` and run `sudo systemctl daemon-reload`. Set `LOCK_IT_PORT` in `/etc/default/lockit-sync` if needed. Use a unit drop-in if measurements call for other memory or CPU limits.

```sh
sudo systemctl start lockit-sync.service
curl --fail http://127.0.0.1:8789/api/v1/health
sudo systemctl show lockit-sync.service -p MainPID -p MemoryCurrent -p CPUUsageNSec -p NRestarts
```

If the audit confirms the private `:8443` Serve listener and the unused mount, add only this route.

```sh
sudo tailscale serve --bg --https=8443 --set-path=/lock-it http://127.0.0.1:8789
sudo tailscale serve status
```

Test `/lock-it/api/v1/health` over HTTPS and verify that `/device` rejects unauthenticated requests. Repeat the baseline checks. Restart the service with synthetic data to verify recovery before onboarding a personal workspace. Then enable Lock It and the backup timer.

```sh
sudo systemctl enable lockit-sync.service
sudo systemctl start lockit-sync-backup.service
sudo systemctl enable --now lockit-sync-backup.timer
```

## Enroll devices

### Automatic Windows setup

Lock It 0.3.1 opens workspace setup on the first Windows launch. If **Sync across my computers** is selected, the app immediately saves the workspace locally, then connects in the background over Tailscale using the owner’s existing sign-in. A fresh computer restores the saved HarshyPi profile when one exists. A new workspace sends its core profile and settings to HarshyPi. Later edits and conflicting records use the normal merge rules. Optional private categories can be enabled in Settings.

Enable this once for the private HarshyPi workspace. Stage `sync-server/server.py` and `deploy/harshypi/enable-automatic-enrollment.sh` in the same protected directory on HarshyPi. Run the following with the owner’s exact Tailscale login.

```sh
sudo /usr/bin/bash /path/to/staging/enable-automatic-enrollment.sh 'owner@example.com'
```

The script backs up the current daemon and Serve configuration, starts the enrollment socket at `/run/lockit-sync/enroll.sock`, and adds only the `/lock-it/api/v1/enroll` route on private port 8443. It restarts the Lock It service and rolls back the enrollment change if verification fails. The owner’s login is held in root-owned `/etc/lockit-sync/enrollment.env`. Each Windows device retains its own credential in Credential Manager. Other users and tagged devices require explicit provisioning under the existing private workspace policy.

The app shows connection progress directly in the workspace. If the Pi is unreachable, the app retries while open and after a network connection returns. **Use this computer only** cancels automatic connection. Existing unlinked workspaces can choose **Connect workspace** in the sidebar. A client with an existing credential can continue using it normally.

To turn off automatic enrollment, remove only the added `/lock-it/api/v1/enroll` Serve mount and the `20-automatic-enrollment.conf` drop-in, then reload systemd and restart `lockit-sync.service`. The runbook backup identifies the previous code and proxy configuration if they need to be restored.

### Manual device credentials

Run the enrollment command once per authorized computer. Transfer the credential through a trusted path directly into the app. Keep it out of logs, Git, and shared notes.

```sh
sudo -u lockit-sync python3 -IB /opt/lock-it-sync/server.py enroll 'Laptop'
sudo -u lockit-sync python3 -IB /opt/lock-it-sync/server.py status
sudo -u lockit-sync python3 -IB /opt/lock-it-sync/server.py revoke DEVICE_UUID
```

In the Windows app, open the personal workspace and select **Settings → Synchronization**. Enter the private API URL and this computer’s credential. Choose optional scopes, test the connection, then preview and confirm the merge. Lock It creates a local SQLite snapshot before enrollment. Issue a separate credential for the second computer.

## Backup, restore, and rollback

The backup service uses the SQLite backup API and checks integrity before rotation. Set `LOCK_IT_BACKUP_KEEP` in `/etc/default/lockit-sync` to change the default 14-copy retention. Customize the timer with `systemctl edit lockit-sync-backup.timer`. The operator status command reports database size, registered devices, recent writes and the latest backup. Use `systemctl show` for process resources and uptime.

The backup timer triggers the separate `lockit-sync-backup-export.service` on success. It validates the latest snapshot, then atomically publishes `/var/lib/homelab-lockit-export/lock-it.sqlite3` with mode `0640` for the HomeLab backup account. The existing HomeLab exporter includes this recent file as `lock-it/lock-it.sqlite3` in the archive used by the encrypted Windows backup. The live archive was extracted and checked against both the Lock It and Job Scout source digests. Both databases passed SQLite integrity checks. The Windows backup schedule is unchanged.

The original HomeLab exporter is available as `homelab_backup.py.before-lockit` in the private staging directory. To remove only the export integration, remove its backup-service drop-in and revert the optional Lock It archive member after comparing the current exporter with that copy. Preserve unrelated edits and any existing backup snapshots.

To re-create this integration, stage `export_backup.py`, `lockit-sync-backup-export.service`, `enable-backup-export.sh` and `extend_homelab_archive.py`. Use the extension script to add the optional archive member and retain a copy of the original HomeLab exporter. Run the staged `enable-backup-export.sh` with sudo. Disabling the Lock It backup timer stops refreshes, and the HomeLab exporter automatically skips a stale snapshot.

### Restore an older backup

1. Coordinate a Lock It maintenance window and take each client offline from sync. Preserve native SQLite snapshots including cursors, outbox operations and conflicts. The JSON export alone is insufficient. Preserve the current server database and any WAL/SHM files as a matched set, plus the current device revocations and service bundle. If a trustworthy current copy exists, recover and verify that copy first.
2. On a disposable host or in a protected staging directory, use the reviewed candidate bundle to create a separate database. The destination must be fresh, with no SQLite sidecars. Use a local filesystem with room for an additional database copy.

   ```sh
   python3 -IB server.py --db /protected/archives/older.sqlite3 stage-restore /protected/staging/candidate.sqlite3
   python3 -IB server.py --db /protected/staging/candidate.sqlite3 integrity
   ```

3. The staged copy retains the backup's revisions, receipts and tombstones. It has a new server identity and all backed-up credentials are revoked. Keep the candidate off the private route and start it on a separate loopback port with owner auto-enrollment disabled. Verify that old credentials fail, a newly enrolled disposable QA device sees the new identity, and cursor-zero pagination works. Keep automatic enrollment disabled during any real recovery until access has been reviewed.
4. Compare the candidate with the most recent server archive and client snapshots. Reconcile changes missing from the backup, including post-backup tombstones, pending edits and locked plans, before enrolling existing clients. Records present only on a client can be queued as new uploads by merge preview. A deletion missing from the backup requires independent evidence and reconciliation, or the recovery must stay quarantined. Review revocations, optional scope consent and the preferred reminder device explicitly.
5. After approval, pause the Lock It backup timer and confirm any Lock It backup or export run has finished. Stop only the dedicated sync service. Install the reconciled candidate with Lock It's normal owner and mode `0600`, without mixing it with the previous SQLite sidecars. Verify loopback first. Disconnect clients using the app's backup-backed disconnect, enroll with newly issued per-device credentials, and review each merge preview before confirming. Start with one controlled client, then verify a second client converges. Resume the timer and verify a restorable snapshot and export.
6. If validation fails, keep clients offline and archive the candidate and its WAL/SHM as a matched set. Restore the pre-recovery database and matching service bundle only if that database is trustworthy, then check identities and reconcile any writes accepted by the candidate. Keep both histories until recovery is accepted.

### Upgrade an existing deployment after approval

1. Run the preflight above and record the current health response, three-file service bundle, Lock It unit state, private routes, existing timer results and disk headroom. Record main SQLite, WAL, backup and export sizes plus recent journal growth. The Pi needs room for the live database and WAL, a verified backup and any staged candidate. Use a temporary SQLite copy for integrity checks and load tests outside the daily backup window.
2. Verify the candidate with both a clean disposable database and a copy of the deployed format. Compare `python3 -IB server.py --version` with the staged health response. WAL, request limits, worker limits and the existing systemd resource settings carry forward. On the Pi, check which CPU, I/O and memory controls are effective before relying on their ceilings. Compare latency, RSS, CPU, filesystem usage and backup duration with the preflight measurements. The Windows fixture runs are functional checks and do not establish capacity on the Pi.
3. This candidate uses the existing SQLite schema and policy version 1. An ordinary code upgrade keeps the database and server identity. In the approved maintenance window, verify a fresh backup and preserve the current code bundle. Stage all three files together and restart only `lockit-sync.service` after replacing the bundle. Existing Lock It route, unit configuration, credentials, timers and other HomeLab services stay in place. Check service health from loopback and the existing private mount, compare the build fingerprint, and verify authenticated capability, two-client convergence, and the next backup/export.
4. If the candidate fails, stop only the sync service and preserve the database with any new writes. Restore the previous three-file bundle and use the current database only if that older build was verified against the resulting data on an isolated copy. Verify downgrade with Intentions records before enabling live opt-in. If compatibility cannot be established, keep the service unavailable for review and use the separate older-backup recovery procedure only after reconciliation and approval.

To remove the original installation, remove the mount created for Lock It, disable its units, and preserve the database and backups.

```sh
sudo tailscale serve --https=8443 --set-path=/lock-it http://127.0.0.1:8789 off
sudo systemctl disable --now lockit-sync-backup.timer lockit-sync.service
```

Verify the saved routes and baseline service health after rollback. [Tailscale Serve command](https://tailscale.com/docs/reference/tailscale-cli/serve)
