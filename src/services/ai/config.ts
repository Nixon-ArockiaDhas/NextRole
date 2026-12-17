import { externalIntegrationsPaused } from "../integration-mode";

export function aiConfiguration() {
  const provider = process.env.AI_PROVIDER?.trim() || (process.env.NVIDIA_API_KEY?.trim() ? "nvidia" : "openai-compatible");
  if (provider === "ollama") return {
    provider,key:process.env.OLLAMA_BASE_URL && process.env.AI_ENGINE_TOKEN,
    baseUrl:process.env.OLLAMA_BASE_URL || "",model:process.env.AI_PRIMARY_MODEL || "qwen2.5vl:7b"
  };
  if (provider === "nvidia") {
    return {
      provider,
      key: externalIntegrationsPaused() ? undefined : process.env.NVIDIA_API_KEY?.trim(),
      baseUrl: "https://integrate.api.nvidia.com/v1",
      model: process.env.NVIDIA_MODEL?.trim() || "meta/llama-3.3-70b-instruct",
    };
  }
  if (provider !== "openai-compatible") throw new Error("Unsupported AI provider");
  return {
    provider,
    key: externalIntegrationsPaused() ? undefined : process.env.AI_API_KEY?.trim(),
    baseUrl: (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
    model: process.env.AI_MODEL || "gpt-6.1",
  };
}
