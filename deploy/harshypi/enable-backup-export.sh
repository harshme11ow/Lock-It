#!/usr/bin/env bash
set -euo pipefail

if [[ $EUID != 0 || $(hostname -s) != harshypi ]]; then
  printf '%s\n' 'Run with sudo on HarshyPi.' >&2
  exit 2
fi

backup_user=harshaarajarajan
backup_group=$(id -gn "$backup_user")
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
export_unit=lockit-sync-backup-export.service
export_dir=/var/lib/homelab-lockit-export
dropin=/etc/systemd/system/lockit-sync-backup.service.d/20-homelab-export.conf

systemctl is-active --quiet lockit-sync.service
[[ -d /opt/lock-it-sync && -d /var/lib/lock-it/backups ]]
[[ ! -L "$export_dir" && ! -L "$dropin" && ! -L "/etc/systemd/system/$export_unit" ]]
install -d -m 2750 -o lockit-sync -g "$backup_group" "$export_dir"
chmod 2750 "$export_dir"
install -m 0644 "$here/export_backup.py" /opt/lock-it-sync/export_backup.py
install -m 0644 "$here/$export_unit" "/etc/systemd/system/$export_unit"
install -d -m 0755 "$(dirname -- "$dropin")"
printf '[Unit]\nOnSuccess=%s\n' "$export_unit" > "$dropin"
systemctl daemon-reload
systemctl start "$export_unit"
runuser -u "$backup_user" -- test -r "$export_dir/lock-it.sqlite3"
printf '%s\n' 'Verified Lock It snapshot is ready for the existing encrypted HomeLab backup.'
