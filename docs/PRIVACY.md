# Privacy and permissions

- Personal mode works without an account. Check-in text, private AI assessments, wellness, focus notes, and daily reflections stay in the local workspace. JSON exports should be stored securely.
- AI is rules-only by default. Configuring Ollama sends only the selected check-in fields or aggregate review text to the configured server. Local-only mode accepts loopback addresses. Remote mode also requires HTTPS and an access token.
- Online social features expose only the authorized fields for accepted friends. Goal progress sharing is separate from membership and invitations. Blocks and removals revoke permission checks on the server. Goals, achievements, and scores rely on self-reporting.
- Task sync is opt-in and includes task content. The signed-in account can read its own synchronized task records. Private check-in responses and wellness records are excluded. Conflict copies are retained locally until resolved.
- Online sessions and remote AI access tokens are held in application memory. This release requires a new online sign-in after restart. SQLite and IndexedDB rely on the operating system and browser profile for local access controls. Backup files and the local SQLite database do not have app-level encryption.
- Accountability alerts require per-friend consent in both directions and an enabled setting on the monitored account. The backend applies quiet hours, freshness checks, opt-out, and notification deduplication. It skips rest days.
- The Windows native shell exposes app-scoped commands. Queries use bound parameters. Native permissions grant only the notification, event-listening and startup operations used by the application. No third-party telemetry is included.
