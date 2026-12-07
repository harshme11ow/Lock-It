# Coach providers

The built-in rules coach reviews separate outcome, obstacle, next action, and timing fields and asks a targeted clarification question. Its tone and intensity affect wording. Users can review or correct the response with a reason. The model receives a fixed instruction and a bounded JSON representation of the response. Model output is parsed and validated before being rendered. It is advisory.

## Ollama

1. Install Ollama separately if desired and choose a model from its library.
2. Start Ollama on the workstation. Confirm the chosen model appears in `ollama list`.
3. In Lock It, open Settings → AI coach and choose Ollama.
4. Enter `http://127.0.0.1:11434`, test the connection and pick the installed model name. Save Settings.

The packaged desktop uses a scoped Rust HTTP adapter. For browser preview only, authorize the exact preview origin in Ollama if its CORS policy requires it. Connection tests show model availability and average latency. Requests have timeouts and model reviews can be cancelled by closing the check-in. The rules coach continues to handle check-ins if a model times out or returns invalid output.

For a remote self-hosted endpoint, use an HTTPS reverse proxy that authenticates bearer tokens. Turn off local-only AI in Settings and enter the token for the current session. The token stays in memory. The desktop adapter rejects redirects and permits only Ollama's model-list and chat paths. Do not expose an unauthenticated server. No cloud-provider adapter is configured.

References: [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs) and [Ollama FAQ](https://docs.ollama.com/faq).
