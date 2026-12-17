#!/bin/sh
set -eu
ollama serve &
ollama_pid=$!
python3 /app/gateway.py &
gateway_pid=$!
trap 'kill "$ollama_pid" "$gateway_pid" 2>/dev/null || true' EXIT INT TERM
python3 - <<'PY'
import time
from urllib.request import urlopen
for attempt in range(60):
    try:
        urlopen('http://127.0.0.1:11434/api/tags', timeout=2).close()
        break
    except OSError:
        time.sleep(1)
else:
    raise SystemExit('Ollama did not start')
PY
ollama pull "${AI_PRIMARY_MODEL:-qwen2.5vl:7b}"
ollama pull "${AI_EMBEDDING_MODEL:-mxbai-embed-large}"
touch /tmp/models-ready
wait "$gateway_pid"
