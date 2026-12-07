#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $EUID != 0 || $(hostname -s) != harshypi ]]; then
  printf '%s\n' 'Run with sudo on HarshyPi from the reviewed staging directory.' >&2
  exit 2
fi

here=$(cd -- "$(dirname -- "$0")" && pwd -P)
unit_dir=/etc/systemd/system
app_dir=/opt/lock-it-sync
data_dir=/var/lib/lock-it
origin=https://harshypi.taildac125.ts.net:8443
base=/lock-it
target=http://127.0.0.1:8789
units=(lockit-sync.service lockit-sync-backup.service lockit-sync-backup.timer)

for file in server.py schema.sql records-v1.json "${units[@]}"; do
  [[ -f "$here/$file" && ! -L "$here/$file" ]] || { printf 'Missing staged file %s\n' "$file" >&2; exit 2; }
done
for path in "$app_dir" "$data_dir" "${units[@]/#/$unit_dir/}"; do
  [[ ! -e "$path" && ! -L "$path" ]] || { printf 'Existing Lock It path %s\n' "$path" >&2; exit 2; }
done
[[ -z "$(ss -H -ltn 'sport = :8789')" ]] || { printf '%s\n' 'Loopback port 8789 is occupied.' >&2; exit 2; }
python3 -c 'import sqlite3, sys; assert sys.version_info >= (3, 9); assert sqlite3.connect(":memory:").execute("select json_valid(char(123,125))").fetchone()[0]'

saved=$(mktemp -d /var/backups/lockit-sync-preflight.XXXXXXXX)
tailscale serve status --json > "$saved/serve-before.json"
python3 - "$saved/serve-before.json" <<'PY'
import json, sys

with open(sys.argv[1], encoding='utf-8') as config:
    before = json.load(config)
name = 'harshypi.taildac125.ts.net:8443'
handlers = before['Web'][name]['Handlers']
assert handlers['/']['Proxy'] == 'http://127.0.0.1:8787', 'HomeLab root route changed'
assert not any(path == '/lock-it' or path.startswith('/lock-it/') for path in handlers), 'Lock It route already exists'
assert not before.get('AllowFunnel', {}).get(name, False), 'The selected HTTPS listener must be tailnet-only'
PY
for service in job-scout.service pihole-FTL.service; do systemctl is-active --quiet "$service"; done
curl --noproxy '*' --fail --silent --show-error --max-time 8 "$origin/" >/dev/null

installed=false
routed=false
cleanup() {
  local code=$?
  if (( code != 0 )); then
    if $routed; then
      tailscale serve --https=8443 --set-path="$base" "$target" off || true
    fi
    if $installed; then
      systemctl disable --now lockit-sync-backup.timer lockit-sync.service || true
    fi
    printf 'Lock It installation stopped. Previous routes were saved in %s.\n' "$saved" >&2
  fi
}
trap cleanup EXIT

if ! getent passwd lockit-sync >/dev/null; then
  useradd --system --user-group --home-dir "$data_dir" --shell /usr/sbin/nologin lockit-sync
fi
install -d -m 0755 "$app_dir"
install -m 0644 "$here/server.py" "$here/schema.sql" "$here/records-v1.json" "$app_dir/"
for unit in "${units[@]}"; do
  install -m 0644 "$here/$unit" "$unit_dir/$unit"
done
installed=true
systemctl daemon-reload
systemctl start lockit-sync.service
for attempt in {1..15}; do
  if curl --noproxy '*' --fail --silent --max-time 2 "$target/api/v1/health" >/dev/null; then
    break
  fi
  sleep 1
done
curl --noproxy '*' --fail --silent --show-error --max-time 5 "$target/api/v1/health" >/dev/null

tailscale serve --bg --yes --https=8443 --set-path="$base" "$target"
routed=true
tailscale serve status --json > "$saved/serve-after.json"
python3 - "$saved/serve-before.json" "$saved/serve-after.json" <<'PY'
import json, sys

with open(sys.argv[1], encoding='utf-8') as config:
    before = json.load(config)
with open(sys.argv[2], encoding='utf-8') as config:
    after = json.load(config)
handlers = after['Web']['harshypi.taildac125.ts.net:8443']['Handlers']
new = [path for path in handlers if path not in before['Web']['harshypi.taildac125.ts.net:8443']['Handlers']]
assert len(new) == 1 and new[0].rstrip('/') == '/lock-it', 'Unexpected changes to the HTTPS mount'
assert handlers.pop(new[0])['Proxy'] == 'http://127.0.0.1:8789', 'Unexpected loopback target'
assert before == after, 'An existing Serve route or permission changed'
PY

curl --noproxy '*' --fail --silent --show-error --max-time 8 "$origin$base/api/v1/health" >/dev/null
code=$(curl --noproxy '*' --silent --show-error --max-time 8 -o /dev/null -w '%{http_code}' "$origin$base/api/v1/device")
[[ $code == 401 ]]
for path in / /apps/ /telemetry/ /mission-control/ /operations/ /dns-filtering/; do
  curl --noproxy '*' --fail --silent --show-error --max-time 8 "$origin$path" >/dev/null
done
for service in job-scout.service pihole-FTL.service; do systemctl is-active --quiet "$service"; done
systemctl start lockit-sync-backup.service
systemctl enable lockit-sync.service
systemctl enable --now lockit-sync-backup.timer
printf 'Lock It endpoint %s%s/api/v1\n' "$origin" "$base"
printf 'Serve configuration backup %s\n' "$saved"
systemctl show lockit-sync.service -p ActiveState -p MainPID -p MemoryCurrent -p CPUUsageNSec -p NRestarts
