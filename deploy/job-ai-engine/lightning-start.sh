#!/bin/bash
# Run only inside the remote Lightning CPU Studio. Never selects hardware.
set -euo pipefail
cd "$HOME/nextrole-deploy"
test -s "$HOME/nextrole-engine.env"
mkdir -p "$HOME/nextrole-models"
docker image inspect nextrole-ai >/dev/null 2>&1 || docker build -t nextrole-ai deploy/job-ai-engine
if docker container inspect nextrole-ai >/dev/null 2>&1; then
  docker start nextrole-ai >/dev/null
else
  docker run -d --name nextrole-ai --env-file "$HOME/nextrole-engine.env" \
    --memory=11g --cpus=3.5 -p 7860:7860 \
    -v "$HOME/nextrole-models:/home/ollama/models" nextrole-ai >/dev/null
fi
if docker container inspect nextrole-tunnel >/dev/null 2>&1; then
  docker start nextrole-tunnel >/dev/null
else
  docker run -d --name nextrole-tunnel --network host cloudflare/cloudflared:latest \
    tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:7860 >/dev/null
fi
# A file lock prevents duplicate heartbeat processes across repeated starts.
set -a
source "$HOME/nextrole-engine.env"
set +a
export NEXTROLE_APP_URL="${NEXTROLE_APP_URL:-https://nextrole-nine.vercel.app}"
exec flock -n "$HOME/.nextrole-register.lock" python3 -u deploy/job-ai-engine/register_endpoint.py
