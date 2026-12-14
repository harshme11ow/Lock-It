# Coach providers

The built-in rules coach asks one question per chat turn. Each typed reply determines the next question or a targeted clarification. The workspace stores the conversation locally so users can resume or correct it. An enabled model receives the structured result and bounded task context with the relevant deadline and completion criteria, current score, recent missed-commitment counts, and up to two outstanding recovery actions. Optional coach memory contains reviewable event types and dates. Users can inspect, delete, or disable these observations in Settings. Model output is advisory and cannot change response validity, scores, or task states.

For the same task, the coach can use up to two previous submitted outcome labels and dates and up to two completed recovery dates. Previous check-in text stays out of this projection. General check-ins do not inherit unrelated recovery actions. With memory enabled, the coach projects up to five distinct event-kind and day pairs from the current day and preceding 30 days. The local journal caps at 100 events with event-ID deduplication. Text can describe an obstacle or support a follow-up. It cannot establish whether a person is being truthful.

## Ollama

1. Install Ollama separately if desired and choose a model from its library.
2. Start Ollama on the workstation. Confirm the chosen model appears in `ollama list`.
3. In Lock It, open Settings → AI coach and choose Ollama.
4. Enter `http://127.0.0.1:11434`, test the connection and pick the installed model name. Save Settings.

The packaged desktop uses a scoped Rust HTTP adapter. For browser preview only, authorize the exact preview origin in Ollama if its CORS policy requires it. Diagnostics show the provider, active model, status, last successful request, up to five recent latencies, and fallback status for this session. The session records no prompts or responses in diagnostics. Requests have timeouts, and closing the check-in cancels the model review. The rules coach continues to handle check-ins if a model times out or returns invalid output.

For a remote self-hosted endpoint, use an HTTPS reverse proxy that authenticates bearer tokens. Turn off local-only AI in Settings and enter the token for the current session. The token stays in memory. The desktop adapter rejects redirects and permits only Ollama's model-list and chat paths. Do not expose an unauthenticated server. No cloud-provider adapter is configured.

## Repeatable benchmark

Run `node scripts/benchmark-ollama.mjs` to list model tags, then pass one or more installed local model tags as arguments. The test sends 42 synthetic requests per model and repetition across six cases and seven tones, with intensity levels rotated across cases. Set `LOCK_IT_BENCH_REPETITIONS` to 1–5 and `LOCK_IT_BENCH_CONTEXT` to 2048, 4096, or 8192. The default is 4096. The script does not install or unload models.

Compare median and p95 request latency, median reported generation time, maximum reported load time, and Ollama's final residency snapshot. Peak memory and overall process RAM require separate machine measurements. The harness checks schema validity, agreement with fixture labels, clarification consistency, an embedded instruction marker, and excess question marks in the follow-up field. Request and parse errors are recorded separately from successful latency samples.

Set `LOCK_IT_BENCH_REVIEW=1` to print synthetic responses for manual review. Check whether each response uses supplied facts, avoids already-answered questions, suggests a step within the user's control, avoids claiming to change app state, and matches the requested voice and intensity. Compare cold and warm runs separately. A candidate configuration should meet the app's 12-second request timeout comfortably in repeated runs, including a cold start if that is a normal usage pattern.

| Hardware | Starting configuration to benchmark |
| --- | --- |
| CPU-only or limited memory | Use Rules for immediate feedback. For optional Ollama, start with a local 1–1.5B Q4 model at 2048 context and check whether structured replies fit. |
| 4 GB discrete GPU | Try Llama 3.2 1B or Qwen 2.5 1.5B in Q4 at 4096 context. Compare residency and cold latency before trying a larger model. |
| 8 GB or more discrete GPU | Compare the small baseline with a 3B Q4 model at 4096 context. Try a 7–8B Q4 model if residency, cold latency, and manual review results justify it. |

These are starting configurations for measurement. On the December 13 target workstation with a Ryzen 5 5600H, approximately 15.3 GiB system RAM, and RTX 3050 Laptop GPU with 4 GiB VRAM, the local API was unavailable. There are no measured model quality, adherence, latency, or residency results for this hardware. [Ollama Llama tags](https://ollama.com/library/llama3.2/tags) · [Ollama Qwen tags](https://ollama.com/library/qwen2.5/tags)

References: [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs) and [Ollama FAQ](https://docs.ollama.com/faq).
