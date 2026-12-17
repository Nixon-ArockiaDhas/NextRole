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

Deploy this directory as a **private** Docker Space or on your own cloud VM.
No purchase or model installation has been made by adding these files.

Check account eligibility before creating a Space. Hugging Face currently requires
an eligible paid plan to create Docker Spaces even on CPU Basic hardware.
CPU inference and model downloads can exceed Vercel function limits. This is an
experimental deployment, with no guarantee of response time or availability.
The container has not been validated on a live Space.

Set a random `AI_ENGINE_TOKEN` secret of at least 32 characters on the host.
Use that same secret on the NextRole backend. For a private Space also configure
a Hugging Face read token on Vercel as `HF_TOKEN`.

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
redeploy the application. Leave them unset to continue using the current provider.

```
AI_PROVIDER=ollama
OLLAMA_BASE_URL=https://YOUR-SPACE.hf.space
AI_PRIMARY_MODEL=qwen2.5vl:7b
AI_EMBEDDING_MODEL=mxbai-embed-large
AI_ENGINE_TOKEN=<secret>
HF_TOKEN=<private-space read token>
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

## Current free-account limitation

The signed-in Hugging Face account cannot select Docker or Gradio in the creation
form. CPU Basic has no hourly charge but Docker creation requires a paid plan.
No container or models have been installed on Hugging Face. No real-inference
validation has been completed. The app's connection check reports this honestly.
A community compute grant may provide a free alternative, subject to approval:
https://huggingface.co/docs/hub/spaces-gpus

If eligibility is granted, create a private Docker Space named job-ai-engine,
choose CPU Basic, and upload these files unchanged. Set AI_ENGINE_TOKEN in
Space secrets, then wait for the two model downloads. Create a read-only token
for this private Space, configure the backend variables above, redeploy NextRole,
and use Settings → AI processing → Check AI connection. Both requested models
must appear as installed before attempting a real workflow test. Never upgrade
hardware or subscribe automatically. Keep the grant and any changes of hosting
architecture subject to the account owner's decision.
