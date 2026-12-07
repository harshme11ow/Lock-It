# Lock It

A Windows-first desktop planner with structured accountability. Lock a daily plan, check in with a concrete outcome, and turn missed work into a recovery action. The personal workspace runs locally without an account.

## Development

Install Node.js 22.13 or newer, Rust stable (MSVC target on Windows), the Visual Studio C++ build tools with a Windows SDK, and WebView2. Open the repository in VS Code and run:

```powershell
npm.cmd ci
npm.cmd run dev
npm.cmd run tauri dev
```

The Vite app includes a browser preview backed by IndexedDB. Tauri uses SQLite in its application data directory. The two stores are separate. Choose **Explore demo** on the welcome screen to see sample data.

```powershell
npm.cmd run check
npm.cmd test
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run build
npm.cmd run tauri build
```

See [Windows prerequisites](https://v2.tauri.app/start/prerequisites/) and the [development report](docs/DEVELOPMENT_REPORT.md) for validated commands and current limitations.

## Optional services

The built-in rules coach works offline. Start Ollama separately, install a model you choose, and enter its name and URL in Settings. See [AI engine](docs/AI_ENGINE.md).

To configure the online workspace, copy `.env.example` to `.env.local`, use a Supabase project's URL and publishable key, and apply the checked-in migrations to an approved project. See [database setup](docs/DATABASE.md) and [privacy](docs/PRIVACY.md).

## Project docs

- [Architecture](docs/ARCHITECTURE.md)
- [Scoring](docs/SCORING.md)
- [Implementation roadmap](docs/ROADMAP.md)
- [Changelog](CHANGELOG.md)
