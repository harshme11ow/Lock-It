# Coach providers

The built-in rules coach reviews separate outcome, obstacle, next action, and timing fields and asks a targeted clarification question. Its tone and intensity affect wording. Users can review or correct the response with a reason. An enabled model receives a bounded check-in and task context with the relevant deadline and completion criteria, current score, recent missed-commitment counts, and up to two outstanding recovery actions. Optional coach memory contains reviewable event types and dates. Users can inspect, delete, or disable these observations in Settings. Model output is advisory and cannot change response validity, scores, or task states.

## Ollama

1. Install Ollama separately if desired and choose a model from its library.
2. Start Ollama on the workstation. Confirm the chosen model appears in `ollama list`.
3. In Lock It, open Settings → AI coach and choose Ollama.
4. Enter `http://127.0.0.1:11434`, test the connection and pick the installed model name. Save Settings.

The packaged desktop uses a scoped Rust HTTP adapter. For browser preview only, authorize the exact preview origin in Ollama if its CORS policy requires it. Diagnostics show the provider, active model, status, last successful request, up to five recent latencies, and fallback status for this session. The session records no prompts or responses in diagnostics. Requests have timeouts, and closing the check-in cancels the model review. The rules coach continues to handle check-ins if a model times out or returns invalid output.

For a remote self-hosted endpoint, use an HTTPS reverse proxy that authenticates bearer tokens. Turn off local-only AI in Settings and enter the token for the current session. The token stays in memory. The desktop adapter rejects redirects and permits only Ollama's model-list and chat paths. Do not expose an unauthenticated server. No cloud-provider adapter is configured.

## Repeatable benchmark

Run `node scripts/benchmark-ollama.mjs` with a local server to list installed model tags, then pass one or more installed tags as command arguments. The runner sends synthetic academic, work, and personal fixtures in all seven tones. It reports elapsed latency, Ollama load duration, resident RAM/VRAM estimates, schema success rates, and agreement with expected adequacy labels. Set `LOCK_IT_BENCH_REPETITIONS` to repeat each case. The script uses only installed models and does not pull or unload any model. Review actual generated advice manually before selecting a model for a target GPU.

References: [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs) and [Ollama FAQ](https://docs.ollama.com/faq).
