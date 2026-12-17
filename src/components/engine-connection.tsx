"use client";
import { useState } from "react";
import { notify } from "./snackbar";
export function EngineConnection() {
  const [status, setStatus] = useState<{
    state: string;
    models: { name: string; available: boolean }[];
  }>();
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    try {
      const response = await fetch("/api/ai/status");
      if (!response.ok)
        throw new Error("Could not check the engine. Try again shortly.");
      const data = await response.json();
      setStatus(data);
      notify(
        data.state === "connected"
          ? "Qwen engine reached."
          : "Qwen is not connected or is still warming up.",
        data.state === "connected" ? "success" : "info",
      );
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Connection check failed.",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <button className="button secondary" disabled={busy} onClick={check}>
        {busy ? "Checking…" : "Check AI connection"}
      </button>
      {status && (
        <div>
          <p>Connection · {status.state.replaceAll("-", " ")}</p>
          {status.models.map((model) => (
            <p key={model.name}>
              {model.name} · {model.available ? "Installed" : "Not verified"}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
