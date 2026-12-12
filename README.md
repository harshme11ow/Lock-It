# Lock It

A Windows-first desktop planner with structured accountability. Lock a daily plan, check in with a concrete outcome, and turn missed work into a recovery action. The personal workspace runs locally without an account.

## Development

Install Node.js 22.13 or newer, stable Rust for `x86_64-pc-windows-msvc`, Visual Studio C++ Build Tools with a Windows SDK, and WebView2. Use Visual Studio Developer PowerShell for native builds so `cl.exe`, `link.exe`, and the SDK are on that shell's PATH. From the repository:

```powershell
npm.cmd ci
npm.cmd run dev
npm.cmd run tauri dev
```

The Vite browser preview opens the labeled demo and uses IndexedDB. The Windows app uses SQLite and opens workspace setup on first launch. **Sync across my computers** connects automatically over Tailscale when the workspace owner has enabled enrollment on HarshyPi. The app saves work locally during setup and offers a local-only option. [HarshyPi setup](docs/HOMELAB_DEPLOYMENT.md)

```powershell
npm.cmd run check
npm.cmd test
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run build
npm.cmd run tauri build -- --bundles nsis
```

The x64 NSIS installer is written to `src-tauri/target/release/bundle/nsis/`. The [v0.2 development report](docs/V0.2_REPORT.md) records the artifact and verified behavior. The [Windows acceptance guide](docs/DESKTOP_ACCEPTANCE.md) covers isolated upgrade tests and manual sleep, notification activation, and Windows-shell checks. [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/)

## Optional services

The built-in rules coach works offline. If you already run Ollama, enter its installed model and URL in Settings. See the [AI guide](docs/AI_ENGINE.md) for diagnostics and the repeatable benchmark.

To configure the online workspace, copy `.env.example` to `.env.local`, use a Supabase project's URL and publishable key, and apply the checked-in migrations to an approved project. See [database setup](docs/DATABASE.md) and [privacy](docs/PRIVACY.md).

## Project docs

- [Development handoff and current status](docs/DEVELOPMENT_HANDOFF.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Scoring](docs/SCORING.md)
- [Implementation roadmap](docs/ROADMAP.md)
- [Daily accountability sync design](docs/SYNCHRONIZATION.md)
- [Changelog](CHANGELOG.md)
- [HarshyPi sync architecture](docs/SYNC_ARCHITECTURE.md)
- [Intentions, training, and reminder setup](docs/INTENT_REINFORCEMENT.md)
- [HarshyPi deployment, enrollment, backup, and rollback](docs/HOMELAB_DEPLOYMENT.md)
- [Sync security](docs/SECURITY.md)
- [Sync troubleshooting](docs/TROUBLESHOOTING.md)
