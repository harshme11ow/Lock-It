# Deploy Lock It to HarshyPi

The intended private API is `https://harshypi.taildac125.ts.net:8443/lock-it/api/v1`. Confirm the path and port against the live configuration before enabling it.

## December 7 preflight

HarshyPi identified itself through the existing telemetry endpoint as a Raspberry Pi 3 Model B Rev 1.2. The 1:04 p.m. ET sample showed 0.6% CPU, 441 MiB of 905 MiB RAM in use, and 5.83 GiB of 28.69 GiB used on the root filesystem. The portal, app inventory, telemetry, Mission Control, operations, and DNS dashboard returned HTTP 200 over private HTTPS. The proposed Lock It health route returned HTTP 404.

The SSH host fingerprint matched the owner’s pin. The server rejected the deployment identity. Live service configuration, port availability, scheduled backup execution, and before-and-after load comparison still require SSH access. Treat the install and Serve commands below as pending. Use the final endpoint only after it passes the loopback and private HTTPS checks.

## Preflight

1. Read the HomeLab runbook and `AGENTS.md` files. Capture `uptime`, `free -m`, `df -h /`, `uname -m`, active services and timers, `ss -ltn`, Tailscale Serve and Funnel status. Check the portal, Job Scout, Mission Control, telemetry, Pi-hole, and scheduled backups. Time the checks from a tailnet client.
2. Verify Python 3.9 or later with SQLite JSON support. Check the loopback port and HTTPS mount. Determine whether the `:8443` listener uses Serve or another proxy. Back up the existing Serve JSON and affected configuration to protected storage.
3. Confirm the selected HTTPS origin has Funnel disabled. Keep existing listeners, paths, access controls and jobs in place.

## Install and verify

Place `sync-server/server.py`, `sync-server/schema.sql`, and `sync-server/records-v1.json` in root-owned `/opt/lock-it-sync`. Create the system user and group `lockit-sync` with a disabled shell. Install the three `deploy/harshypi/` units into `/etc/systemd/system` and run `sudo systemctl daemon-reload`. Set `LOCK_IT_PORT` in `/etc/default/lockit-sync` if needed. Set `MemoryHigh`, `MemoryMax`, and `CPUQuota` in a unit drop-in based on the observed process usage and available capacity.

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

Run the enrollment command once per authorized computer. Transfer the credential through a trusted path directly into the app. Keep it out of logs, Git, and shared notes.

```sh
sudo -u lockit-sync python3 -IB /opt/lock-it-sync/server.py enroll 'Laptop'
sudo -u lockit-sync python3 -IB /opt/lock-it-sync/server.py status
sudo -u lockit-sync python3 -IB /opt/lock-it-sync/server.py revoke DEVICE_UUID
```

In the Windows app, open the personal workspace and select **Settings → Synchronization**. Enter the private API URL and this computer’s credential. Choose optional scopes, test the connection, then preview and confirm the merge. Lock It creates a local SQLite snapshot before enrollment. Issue a separate credential for the second computer.

## Backup, restore, and rollback

The backup service uses the SQLite backup API and checks integrity before rotation. Set `LOCK_IT_BACKUP_KEEP` in `/etc/default/lockit-sync` to change the default 14-copy retention. Customize the timer with `systemctl edit lockit-sync-backup.timer`. Include finalized snapshots from `/var/lib/lock-it/backups` in the approved HomeLab backup process. The operator status command reports database size, registered devices, recent writes and the latest backup. Use `systemctl show` for process resources and uptime.

Back up before a schema change. To restore, verify the backup on a separate file. Stop only `lockit-sync.service`, archive the old database and its WAL and SHM files, then restore the verified copy as `/var/lib/lock-it/sync.sqlite3` owned by `lockit-sync` with mode `0600`. Start the service and test loopback. If clients are ahead of the restored cursor, preserve their queues and review a new merge before reconnecting.

To roll back, remove the mount created for Lock It, disable its units, and preserve the database and backups.

```sh
sudo tailscale serve --https=8443 --set-path=/lock-it http://127.0.0.1:8789 off
sudo systemctl disable --now lockit-sync-backup.timer lockit-sync.service
```

Verify the saved routes and baseline service health after rollback. [Tailscale Serve command](https://tailscale.com/docs/reference/tailscale-cli/serve)
