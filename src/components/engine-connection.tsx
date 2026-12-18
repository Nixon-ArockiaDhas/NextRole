"use client";
import { Button } from "@/components/ui/button";
import { useLazyEngineStatusQuery } from "@/store/store";
import { notify } from "./snackbar";
export function EngineConnection() {
  const [checkStatus, { data: status, isFetching: busy, fulfilledTimeStamp }] = useLazyEngineStatusQuery();
  async function check() {
    try {
      const recent = Boolean(fulfilledTimeStamp && Date.now() - fulfilledTimeStamp < 10000);
      const data = await checkStatus(undefined, recent).unwrap();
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
    }
  }
  return (
    <div className="stack">
      <Button className="button secondary" disabled={busy} onClick={check}>
        {busy ? "Checking…" : "Check AI connection"}
      </Button>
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
