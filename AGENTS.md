# Lock It development

Read the [development handoff](docs/DEVELOPMENT_HANDOFF.md) when resuming work or taking over from another agent. It records the latest verified release, the live HarshyPi setup, the ownership of key code paths, and the outstanding acceptance checks. Update the handoff when implementation, deployment, or verified status changes.

- Keep scoring, validation, and calendar rules independent of React, Tauri, and Supabase.
- Treat the committed daily plan as a snapshot. Preserve event history and introduce versioned, additive migrations.
- Inject timestamps in domain tests and use explicit IANA timezones for calendar calculations.
- Keep personal records on-device by default. Share only approved summaries through authorized backend functions.
- Keep normal and demonstration data separate. Keep credentials out of source and support logs.
- Use the separate native QA app IDs for installer and upgrade tests. Seed synthetic data and keep the personal installation and SQLite profile out of test automation.
- Test schedule changes with injected clocks, including skipped grace windows and repeated reconciliation. An unavailable runtime must not create a check-in deduction.
- Keep model diagnostics free of prompts and responses. Canonical plan sync projects only the fields in the private manifest contract.
- Keep HarshyPi sync state atomic with the local workspace. Preserve accepted operation receipts, tombstones, and per-scope cursors. Regenerate the protocol schema when wire models change.
- Keep Intention Reinforcement in `src/domain/reinforcement*.ts`. Persist the reminder lifecycle separately from reported awareness and execution. Neither cue delivery nor acknowledgment is an accountability scoring input.
- Keep foreground executable names, cue delivery journals, tray settings, and native consent device-local. Project Intentions into HarshyPi only through the optional `intentions` scope. Maintain compatibility when the server omits its capability flag.
- Keep training progression and coach changes user-controlled. Test time-based cues with deterministic clocks and keep Windows acceptance checks in a separate QA app identity.
- Keep sensitive scopes opt-in. Keep Windows device credentials in Credential Manager and protect the separate Supabase and HarshyPi sync paths from simultaneous activation.
- Accept automatic enrollment only through the private Unix socket served by Tailscale and only for the configured workspace owner. Keep enrollment credentials and owner configuration out of Git.
- Audit HarshyPi and capture the existing private routes, resource headroom, service health, and timers before deployment. Deploy only the dedicated Lock It service and route.
- Run `npm run check`, `npm test`, and affected Playwright flows. Check desktop changes through Cargo on a supported toolchain.
- Do not deploy or modify an external database without approval.
