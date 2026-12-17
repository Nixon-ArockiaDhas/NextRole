FROM ollama/ollama:0.9.3
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates && rm -rf /var/lib/apt/lists/*
ENV HOME=/home/ollama OLLAMA_HOST=127.0.0.1:11434 OLLAMA_MODELS=/home/ollama/models \
    OLLAMA_MAX_LOADED_MODELS=1 OLLAMA_NUM_PARALLEL=1 OLLAMA_KEEP_ALIVE=0 \
    OLLAMA_CONTEXT_LENGTH=8192 OLLAMA_MAX_QUEUE=2
RUN mkdir -p /home/ollama/models /app && chown -R 1000:1000 /home/ollama /app
COPY --chown=1000:1000 gateway.py start.sh /app/
USER 1000:1000
WORKDIR /app
EXPOSE 7860
ENTRYPOINT []
CMD ["sh", "/app/start.sh"]
