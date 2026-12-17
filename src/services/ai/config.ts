// Qwen is the only configured cloud provider. No third-party provider fallback.
export function aiConfiguration() {
  return {
    provider: "ollama" as const,
    key: process.env.OLLAMA_BASE_URL && process.env.AI_ENGINE_TOKEN,
    baseUrl: process.env.OLLAMA_BASE_URL || "",
    model: process.env.AI_PRIMARY_MODEL || "qwen2.5vl:7b",
  };
}
