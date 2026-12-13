# Lock It 0.4.0 release consolidation

The release source is the exact published application commit `83c108bd46dcd6306d92c26daf68c63616fbd43e`. GitHub `main` and the original checkout both pointed to it at consolidation. The original checkout is clean. All 52 paths previously identified as uncommitted are present in this commit relative to `89097aa6be209c38b12aaab8a934a630456364c5`. Comparing with the preserved local tag `baseline/v0.4.0` gives 51 identical files and one whitespace-only difference on the Analytics route in `src/app/App.tsx`. The historical tag, documentation audit, and four worktrees are preserved. Integration merged the public application commit in `fcc81d3` with the published route and the integration handoff both preserved.

## Reproduce the installer

Use the x64 MSVC Developer PowerShell, WebView2, NSIS (via Tauri), Node 26.13.1 and x64 Rust 1.100.1 for the measured build. Confirm Node/npm and Rust/Cargo resolve before starting. Use a clean source export, local dependency locks, and an isolated Cargo target. Run these commands from the original checkout. Select an unused staging directory.

```powershell
$commit = '83c108bd46dcd6306d92c26daf68c63616fbd43e'
$staging = Join-Path (Get-Location) '.lock-it-tools/release-0.4.0-reproduction'
$source = Join-Path $staging 'candidate'
New-Item -ItemType Directory -Path $source
$archive = Join-Path $staging 'candidate.zip'
git archive --format=zip --output=$archive $commit
tar.exe -xf $archive -C $source
$env:CARGO_TARGET_DIR = Join-Path $staging 'target'
$env:VITE_SUPABASE_URL = $null
$env:VITE_SUPABASE_PUBLISHABLE_KEY = $null
$env:VITE_LOCK_IT_WORKTREE = $null
Push-Location $source
npm.cmd ci
npm.cmd run tauri build -- --bundles nsis
Pop-Location
Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $env:CARGO_TARGET_DIR 'release/bundle/nsis/Lock It_0.4.0_x64-setup.exe')
```

The measured run used `npm ci --offline` and `CARGO_NET_OFFLINE=true` with prepared caches. The archived manifests, lockfiles and Tauri configuration matched the pinned Git blobs after normal Windows line-ending conversion. The new installer is `.lock-it-tools/release-0.4.0-83c108b/target/release/bundle/nsis/Lock It_0.4.0_x64-setup.exe` relative to the original checkout. File and product version 0.4.0, 4,447,014 bytes, SHA-256 `2BA5CD11287A86903952771EAC67361F282D464A1D4CD75D8B152CC4F4771CA4`. The prior audit artifact remains at its original path and has a different digest. This verifies rebuilding from a known source and dependency lock. Byte-identical output across build environments was not established.

## Isolation and acceptance

The [QA harness](../tests/native/release-acceptance.mjs) accepts `seed`, `fresh` or `upgrade` and resolves only its two named QA identities. It checks SQLite directly in read-only mode and controls the installed QA webviews via loopback. Use `tests/native/release-fresh.conf.json` from Integration with the 0.4.0 source, and `tests/native/release-upgrade.conf.json` with both 0.3.1 `89097aa` and 0.4.0 source exports. Build each frontend first with `npm.cmd run build`; the overlays reuse the built frontend. Bundle with `npm.cmd run tauri build -- --bundles nsis --config <absolute QA config path>`. The release installer is a separate application identity from these packages.

For upgrade, install the 0.3.1 QA package, run the `seed` phase, install 0.4.0 over that exact QA identity, then run `upgrade`. For fresh acceptance, install the fresh 0.4.0 QA package and run `fresh`. From Integration run `node tests/native/release-acceptance.mjs <phase>` with `LOCK_IT_TEST_PYTHON` pointing to Python. New fixture phases require unused QA profiles. `seed --resume-seed` permits recovery only from the harness's known synthetic onboarding at schema 3 with no fixture records. The personal installation and live service are outside QA.

### Automated results

- The pinned application passed `npm run check`, all 55 Vitest tests, all 12 Edge browser flows, nine Python service tests, and four Windows Rust tests. The full archive matched all 142 pinned tracked blobs after Windows line-ending normalization. Browser acceptance includes reduced motion, keyboard navigation at compact width, Intentions reporting, and the legacy capability path.
- Integration's six targeted Pi tests passed with `LOCK_IT_TEST_PI_SERVER` pointing to the separately exported 0.3.1 `sync-server/server.py`. Its real HTTP test used two 0.4.0 synthetic clients against an isolated legacy server, preserving core plans and scores through offline edits, restart and conflict resolution. The Playwright legacy test separately verified that selecting private Intentions remains compatible with a server that omits the capability.

### Isolated Windows results

- **Fresh 0.4.0 NSIS installation passed.** WebView2 launched, local onboarding created schema 4, the app closed cleanly, and SQLite returned `integrity_check = ok`.
- **0.3.1 → 0.4.0 NSIS upgrade passed.** The old installer launched and wrote a synthetic profile, task with description, and locked plan to schema 3. The 0.4.0 installer updated the same QA identity. Schema 4 passed SQLite integrity and retained the profile name and exact task and locked-plan record payloads.
- **Both 0.4.0 QA installs passed Intentions, the compact window and notification delivery.** The compact window opened Quick check-in. Each installed app created a saved intention cue and Windows recorded its toast in notification history. The launch argument check used a simulated `--windows-login` invocation.

### Outstanding manual and operational gates

Actual Windows sign-in, sleep/wake, foreground-app matching, clicking a real Action Center toast, and Windows accessibility beyond the automated keyboard/reduced-motion coverage are manual checks. A two-device production-equivalent sync acceptance run, live HarshyPi service authorization and capability check, and backup restore confirmation remain open. Installed QA validates synthetic data preservation; the personal database is outside acceptance.

## Publishing after approval

1. Recheck `git ls-remote --symref origin HEAD 'refs/heads/main' 'refs/tags/v0.4.0'` and confirm today’s approved release pin and artifact digest. GitHub already holds the selected application source. The integration-only docs and test preparation can be proposed through a separate reviewed branch.
2. After authorization for a tag push, create `git tag -a v0.4.0 83c108bd46dcd6306d92c26daf68c63616fbd43e -m "Lock It 0.4.0"` if the tag is free. Push only that ref with `git push origin refs/tags/v0.4.0`.
3. After authorization for GitHub release work, create a draft from the verified tag with `gh release create v0.4.0 "<verified NSIS path>" --verify-tag --draft --title "Lock It 0.4.0" --notes-file "<reviewed release notes>"`. Include the SHA-256, upgrade steps, compatibility and the remaining gates. Confirm the upload and publish only with user approval.
4. Personal app installation and HarshyPi deployment are separate decisions. HarshyPi requires a live preflight, approved deployment, capability check, two-client verification and backup recovery acceptance.
