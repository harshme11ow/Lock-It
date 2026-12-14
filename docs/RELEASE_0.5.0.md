# Lock It 0.5.0 release procedure

The Integration branch contains the changes in Sync → AI → Analytics order. Use [Project State](PROJECT_STATE.md#december-13-v050-integration) for the verified candidate commit, artifact digest, and remaining gates. The local recovery tag `recovery/v0.5.0-pre-integration` retains the shared workstream baseline.

## Build and verify

Export the exact candidate commit with `git archive` into an unused staging directory. Use Node and the x64 MSVC developer shell with Rust, WebView2, and the locked dependencies. Clear any Supabase client variables and service environment files from the export, then run `npm.cmd ci` followed by `npm.cmd run tauri build -- --bundles nsis`. Set `CARGO_TARGET_DIR` to a dedicated build directory. Record the full source commit, the installer file and product versions, and the SHA-256 from `Get-FileHash -Algorithm SHA256`. Keep the package and checksum together.

For QA, build the frontend before passing one of the [fresh](../tests/native/rc050-fresh.conf.json) or [upgrade](../tests/native/rc050-upgrade.conf.json) NSIS overlays. Use the same upgrade identifier with published source `83c108bd46dcd6306d92c26daf68c63616fbd43e` and overlay version 0.4.0 to build the seed package. Run `node tests/native/release-acceptance.mjs seed --cycle=050` after installing that package, then install the version 0.5.0 upgrade QA package and run the `upgrade` phase. Install the separate fresh QA package and run the `fresh` phase. Set `LOCK_IT_TEST_PYTHON` to a runnable Python interpreter for SQLite checks. Use unused QA profiles and synthetic data.

## Desktop upgrade and rollback

After approval, verify the installer SHA-256, export a local backup, and quit the current app including its tray process. Install 0.5.0 over the existing production app identity. Reopen and verify profile, locked plans, score history, check-ins, and Intentions before resuming normal use.

If an upgrade fails, quit the app and retain a copy of the affected SQLite profile and the last known-good backup. Reinstall the previous verified installer after confirming its schema compatibility with the profile. The 0.5.0 desktop changes keep SQLite schema 4. A 0.3.1 downgrade requires its schema-3 backup or an isolated restore rehearsal with a compatible export. Preserve records created after the backup and review the data difference before replacing a profile.

## Service deployment and recovery

The desktop can exchange core records with the legacy HarshyPi service. Intentions still requires device opt-in and the authenticated capability. Obtain approval separately for any HarshyPi rollout. Capture current routes, service build and health, resource headroom, timer status, and a verified backup. Exercise the pinned service bundle against a disposable database and two QA clients. Use the dedicated service's documented code-only upgrade, then verify service provenance, both clients, and the next backup and export. [HarshyPi deployment and recovery](HOMELAB_DEPLOYMENT.md#upgrade-an-existing-deployment-after-approval)

Prefer reverting the service code while retaining the current compatible journal. Restoring an older database changes journal lineage. Rehearse the staged restore and credential revocation on a copy, then reconcile missing history and deletions before client re-enrollment. [Backup restore and rollback](HOMELAB_DEPLOYMENT.md#backup-restore-and-rollback)
