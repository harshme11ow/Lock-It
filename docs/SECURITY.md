# Private synchronization security

- Serve Lock It on loopback behind private Tailscale HTTPS, with Funnel disabled and the existing tailnet access controls in effect.
- Each device receives a separate 256-bit random token. HarshyPi stores a SHA-256 digest. Revoke a lost device individually. The deployment has one private workspace per database and enrolls its owner’s devices only.
- Windows Credential Manager holds the device credential. The native client validates the HTTPS base URL and refuses redirects. The browser preview and demo workspaces run locally.
- A dedicated low-privilege service runs with protected files, parameterized queries, bounded concurrency, size limits, rate limiting, and versioned schema validation. Request data and credentials stay out of service logs.
- Sensitive scopes are opt-in. Turning a scope off stops its transfers on that device. Previously synchronized copies remain in the private workspace and backups. Supabase social endpoints cannot read the HarshyPi database.
- Treat exports, enrollment snapshots and server backups as sensitive. Store and restore them only through the trusted account and protected backup infrastructure.
