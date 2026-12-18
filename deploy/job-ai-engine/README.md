---
title: NextRole private AI engine
emoji: 🧭
colorFrom: indigo
colorTo: blue
sdk: docker
app_port: 7860
license: apache-2.0
---

# Private remote AI engine

The current deployment uses a remote Lightning free CPU Studio (4 CPUs, 16 GB RAM).
No model runs on the user's computer. Neither a paid subscription nor a GPU is required.
The Studio has limited sessions and needs restarting; this does not provide 24/7 inference.
A free Cloudflare Quick Tunnel provides temporary HTTPS access. It has no uptime guarantee.
The authenticated registrar updates NextRole when the address changes.

Keep `~/nextrole-engine.env` on the Studio with mode 600, containing a random
`AI_ENGINE_TOKEN` of at least 32 characters. Set the same value as a Vercel secret.
Do not commit the file. No Hugging Face token is needed for Lightning.

Only the authenticated gateway listens on port 7860. Ollama listens on loopback.
The gateway allows chat, embedding and model-list requests for two selected models.
It rejects management endpoints, permits one inference at a time, bounds bodies
and output tokens, and unloads a model after each call. Models are downloaded at
startup and are kept only on the host's disk. No resume documents are written to disk.

The primary model is `qwen2.5vl:7b`. The embedding model is `mxbai-embed-large`.
Change model tags only in both host and backend configuration. `AI_ENGINE_TOKEN`
must be stored as a secret, never in this repository or client-side JavaScript.

# Activate in NextRole

After deploying and testing the engine, set these Vercel production variables and
redeploy the application. Leave them unset to disable remote AI.

```
AI_PROVIDER=ollama
OLLAMA_BASE_URL=https://INITIAL-TUNNEL.trycloudflare.com
AI_ENGINE_DYNAMIC_HOST=true
AI_PRIMARY_MODEL=qwen2.5vl:7b
AI_EMBEDDING_MODEL=mxbai-embed-large
AI_ENGINE_TOKEN=<secret>

```

Use `/api/tags` with `X-Engine-Key` and, for private Spaces, the HF bearer token,
to verify both models exist. Test `/api/chat` and `/api/embed` with synthetic data
before enabling it for resumes. Remove the remote host variables and redeploy to pause cloud inference.

Resume uploads queue profile extraction. Explicit Cloud AI rewrites queue work
and the browser polls owner-scoped task status. Results are saved even if the page
closes. Gateway availability and Vercel time limits still apply. Failed tasks can
be retried by initiating a new request. Concurrent manual edits prevent a delayed
AI rewrite from overwriting the edited document.

Daily discovery caches per-user embeddings for 30 days. Semantic similarity sorts
within an existing priority group and does not override role or experience gaps.
MongoDB stores vectors directly, so no Supabase migration or vector service is needed.
Only the first 20 candidates per user are embedded per search. Job and query text
is truncated to fit the embedding context. If inference fails, matching uses
existing profile evidence. Saved matches receive an immediate keyword draft.
Cloud AI generation can then be selected in the application editor.

When the remote provider is active, the application detail page also queues job
analysis, a cover letter suggestion and screenshot transcription. Outputs are
saved separately from your editable cover letter and original job description.
Screenshots are limited to PNG, JPEG or WebP, 2 MB each. Image bytes are removed
from completed or failed task records. Profile analysis uses extracted document
text. PNG, JPEG and WebP resume uploads are processed through Qwen vision and saved as structured profile fields. Scanned PDFs must be uploaded as images to use vision extraction.

Run `node tests/remote-ai-flow.cjs` after a production build to test the task
workflow against a synthetic HTTPS server and a disposable local replica-set
database. This checks application integration and does not measure model quality.

## Lightning restart setup

Clone the repository to `~/nextrole-deploy` in the remote Studio. Keep the model
volume at `~/nextrole-models` (approximately 6.2 GB for both requested models).
Run `bash ~/nextrole-deploy/deploy/job-ai-engine/lightning-start.sh` on the Studio.
It recreates the Docker image if needed, starts the limited CPU container and
Quick Tunnel, and registers the endpoint every two minutes. Registration requires
both model tags to be available. NextRole rejects expired registrations after ten
minutes and never falls back to an unverified host.

Append this to the Studio's existing `~/.lightning_studio/on_start.sh`, preserving
its existing contents:

```sh
nohup bash "$HOME/nextrole-deploy/deploy/job-ai-engine/lightning-start.sh" > "$HOME/nextrole-startup.log" 2>&1 &
```

This hook runs when you start the Studio. It does not automatically restart a
stopped Studio or bypass the free session limit. Docker images are rebuilt after
machine changes; the model volume and gateway secret stay on the Studio disk.
Only the gateway on 7860 is tunneled; Ollama's management port remains private.

## Actual remote inference validation

On the free CPU Studio, the requested `qwen2.5vl:7b` produced valid JSON for a
synthetic resume in 16.56 seconds and read a synthetic image resume in 74.61
seconds. `mxbai-embed-large` returned three real 1024-dimension vectors in 2.08
seconds. Model IDs were `5ced39dfa4ba` and `468836162de7` respectively.
These timings are observations, not latency guarantees. The image response
included redundant skills; generated profile data should remain reviewable.
The saved remote log is `~/nextrole-real-inference.log`. The public gateway rejected unauthenticated requests (401), listed both models
with authentication (200), and registered successfully with the deployed Vercel
backend (200). Settings displayed connected and both models installed. After a
Studio restart, real text, embedding and vision inference passed again (24.71,
2.38 and 107.03 seconds). A subsequent real uploaded PDF (4,492 extracted characters) completed remote Qwen
profile extraction in about six minutes, initially producing 24 nonempty fields. Evidence and placeholder validation
retained 17 fields and removed inferred preferences, an inferred username and an
unknown location. The local profile form displayed the populated candidate details,
including technical skills. End-to-end
job matching and application generation remain separate validation steps.

Hugging Face hosting was not provisioned because the signed-in account required
paid eligibility for Docker creation. No hardware upgrade is performed by these scripts.

## Long CPU requests through the temporary tunnel

The gateway supports authenticated `POST /api/jobs` with a native chat payload,
returning a task ID immediately. `GET /api/jobs/<id>` returns processing, completed
(with the native Ollama result), or failed. Only one inference runs at a time.
Results stay in bounded memory (eight records, fifteen-minute expiry); no prompts or
results are logged or written to disk. Restarting the gateway discards these tasks.

Set server-only `AI_ENGINE_ASYNC=true` after deploying this gateway version. The
backend submits once and polls using short HTTPS requests, avoiding Cloudflare's
125-second HTTP read timeout. CPU work has a ten-minute deadline. Profile tasks retain the remote job ID server-side and resume polling in a later worker if an application request reaches its time limit. This
flag is enabled in the local app; Vercel production was not changed.
