# Troubleshoot private sync

| Symptom | Check |
| --- | --- |
| Server unavailable | Verify the tailnet connection. Run Test connection. On the Pi, check service and loopback health before checking HTTPS. |
| Rejected credential | Verify the device ID in `server.py status`. Issue an individual credential if needed and preview the merge when reconnecting. |
| Version or cursor differs | Check which backup and protocol version HarshyPi is running. Preserve the client queue before re-enrollment. |
| Conflicting edits | In Settings, open Synchronization and Review conflict. Compare both versions before choosing. |
| Recurring dates have different task IDs | Back up both workspaces and resolve the independently created occurrences before enrollment. New generated occurrences use stable IDs. |
| Last sync time is stale | Confirm sync is enabled. Check the pending count and use Sync now. Hidden devices poll less often. |
| Backup timer failed | Read `systemctl status lockit-sync-backup.service` and `journalctl -u lockit-sync-backup.service`. Verify free space, ownership, and SQLite integrity. |

See the [deployment guide](HOMELAB_DEPLOYMENT.md) for service control, backup and rollback.
