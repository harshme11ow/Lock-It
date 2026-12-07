# Lock It development
- Keep scoring, validation, and calendar rules independent of React, Tauri, and Supabase.
- Treat the committed daily plan as a snapshot. Preserve event history and introduce versioned, additive migrations.
- Inject timestamps in domain tests and use explicit IANA timezones for calendar calculations.
- Keep personal records on-device by default. Share only approved summaries through authorized backend functions.
- Keep normal and demonstration data separate. Keep credentials out of source and support logs.
- Run `npm run check`, `npm test`, and affected Playwright flows. Check desktop changes through Cargo on a supported toolchain.
- Do not deploy or modify an external database without approval.
