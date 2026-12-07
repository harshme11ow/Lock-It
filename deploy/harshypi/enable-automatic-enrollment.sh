#!/usr/bin/env bash
set -euo pipefail
umask 077

owner_login=${1:-}
if [[ $EUID != 0 || $(hostname -s) != harshypi || ! $owner_login =~ ^[A-Za-z0-9.!_%+-]+@[A-Za-z0-9.-]+$ ]]; then
  printf '%s\n' 'Run with sudo on HarshyPi and pass the workspace owner’s exact Tailscale login.' >&2
  exit 2
fi
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
installed=/opt/lock-it-sync/server.py
config=/etc/lockit-sync/enrollment.env
dropin=/etc/systemd/system/lockit-sync.service.d/20-automatic-enrollment.conf
mount=/lock-it/api/v1/enroll
socket=/run/lockit-sync/enroll.sock
host=harshypi.taildac125.ts.net:8443
loopback=http://127.0.0.1:8789

[[ -f "$here/server.py" && -f "$installed" && ! -L "$installed" ]]
for file in "$config" "$dropin"; do
  [[ ! -e "$file" && ! -L "$file" ]] || { printf 'Review existing setup at %s\n' "$file" >&2; exit 2; }
done
systemctl is-active --quiet lockit-sync.service
curl --noproxy '*' -fsS --max-time 5 "$loopback/api/v1/health" >/dev/null
saved=$(mktemp -d /var/backups/lockit-sync-enrollment.XXXXXXXX)
tailscale serve status --json > "$saved/serve-before.json"
python3 - "$saved/serve-before.json" "$host" "$mount" <<'PY'
import json
import sys

with open(sys.argv[1], encoding='utf-8') as file:
    config = json.load(file)
host, path = sys.argv[2:]
handlers = config['Web'][host]['Handlers']
if config.get('AllowFunnel', {}).get(host) or handlers['/lock-it']['Proxy'] != 'http://127.0.0.1:8789' or any(
    key.rstrip('/') == path or key.startswith(path + '/') for key in handlers
):
    raise SystemExit('The existing tailnet route differs from the expected Lock It layout.')
PY
python3 -c 'import ast, pathlib, sys; ast.parse(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))' "$here/server.py"
cp -p -- "$installed" "$saved/server.py"

updated=false
routed=false
rollback() {
  local code=$?
  if (( code != 0 )); then
    if $routed; then
      tailscale serve --yes --https=8443 --set-path="$mount" "unix:$socket" off || true
    fi
    if $updated; then
      install -m 0644 "$saved/server.py" "$installed"
      rm -f -- "$config" "$dropin"
      systemctl daemon-reload
      systemctl restart lockit-sync.service
    fi
    printf 'Automatic enrollment stopped. Previous files and routes were saved to %s.\n' "$saved" >&2
  fi
}
trap rollback EXIT

updated=true
install -d -m 0755 "$(dirname -- "$config")" "$(dirname -- "$dropin")"
printf 'LOCK_IT_ENROLL_LOGIN=%s\n' "$owner_login" > "$config"
printf '[Service]\nRuntimeDirectory=lockit-sync\nRuntimeDirectoryMode=0700\nEnvironmentFile=%s\n' "$config" > "$dropin"
install -m 0644 "$here/server.py" "$installed"
systemctl daemon-reload
systemctl restart lockit-sync.service
for _ in {1..15}; do
  if [[ -S "$socket" ]] && curl --noproxy '*' -fsS --max-time 2 "$loopback/api/v1/health" >/dev/null; then break; fi
  sleep 1
done
[[ -S "$socket" ]]
test "$(stat -c '%a' "$socket")" = 600
curl --noproxy '*' -fsS --max-time 5 "$loopback/api/v1/health" >/dev/null
test "$(curl --noproxy '*' -sS --max-time 5 -o /dev/null -w '%{http_code}' --unix-socket "$socket" \
  -H 'Content-Type: application/json' -d '{}' http://localhost/api/v1/enroll)" = 403
test "$(curl --noproxy '*' -sS --max-time 5 -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' -d '{}' "$loopback/api/v1/enroll")" = 404

tailscale serve --bg --yes --https=8443 --set-path="$mount" "unix:$socket"
routed=true
tailscale serve status --json > "$saved/serve-after.json"
python3 - "$saved/serve-before.json" "$saved/serve-after.json" "$host" "$mount" "$socket" <<'PY'
import json
import sys

with open(sys.argv[1], encoding='utf-8') as file:
    before = json.load(file)
with open(sys.argv[2], encoding='utf-8') as file:
    after = json.load(file)
host, path, socket = sys.argv[3:]
handlers = after['Web'][host]['Handlers']
paths = [key for key in handlers if key.rstrip('/') == path]
if len(paths) != 1 or handlers.pop(paths[0]).get('Proxy') != 'unix:' + socket or before != after:
    raise SystemExit('The resulting Serve configuration differs from the approved enrollment mount.')
PY
status=$(curl --noproxy '*' -sS --max-time 8 -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' -d '{}' "https://$host$mount")
[[ $status == 400 || $status == 403 ]]
curl --noproxy '*' -fsS --max-time 8 "https://$host/lock-it/api/v1/health" >/dev/null
printf 'Automatic enrollment is enabled. Previous configuration is in %s.\n' "$saved"
