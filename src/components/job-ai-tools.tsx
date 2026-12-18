"use client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { notify } from "./snackbar";
export function JobAiTools({
  available,
  sourceId,
  initial,
}: {
  available: boolean;
  sourceId: string;
  initial: {
    aiCoverLetter?: string;
    aiAnalysis?: string;
    aiScreenshot?: string;
  };
}) {
  const [busy, setBusy] = useState(false),
    [result, setResult] = useState("");
  const [image, setImage] = useState<File>();
  async function generate(kind: string) {
    setBusy(true);
    try {
      let encoded;
      if (kind === "screenshot") {
        if (
          !image ||
          image.size > 2000000 ||
          !["image/png", "image/jpeg", "image/webp"].includes(image.type)
        )
          throw new Error("Select a PNG, JPEG or WebP screenshot up to 2 MB.");
        encoded = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = reject;
          reader.readAsDataURL(image);
        });
      }
      const response = await fetch("/api/applications/" + sourceId + "/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, image: encoded }),
      });
      if (!response.ok)
        throw new Error("Could not queue AI processing. Try again shortly.");
      const { taskId } = await response.json();
      notify("AI task queued. The result will be saved to this application.");
      for (let i = 0; i < 48; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        const status = await fetch("/api/ai/tasks/" + taskId);
        if (!status.ok)
          throw new Error(
            "Could not check the task status. Refresh this page later.",
          );
        const task = await status.json();
        if (task.state === "failed") throw new Error(task.error);
        if (task.state === "completed") {
          setResult(task.result.content);
          notify("AI result saved.", "success");
          return;
        }
      }
      notify(
        "Still processing. Refresh this application later for the saved result.",
      );
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "AI request failed.",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="panel form-panel stack">
      <h2>AI application assistance</h2>
      {!available && (
        <p>
          The Qwen engine is not connected yet. These tools will become
          available after hosting is configured.
        </p>
      )}
      <p>
        These actions send your resume and job details to your private Qwen
        engine. Screenshot analysis also sends the selected image. Review
        generated text before using it.
      </p>
      <div className="inbox-actions">
        <Button
          className="button secondary"
          disabled={busy || !available}
          onClick={() => generate("analysis")}
        >
          Analyze job fit
        </Button>
        <Button
          className="button secondary"
          disabled={busy || !available}
          onClick={() => generate("cover-letter")}
        >
          Draft cover letter
        </Button>
      </div>
      <label>
        Job screenshot · up to 2 MB
        <Input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => setImage(event.target.files?.[0])}
        />
      </label>
      <Button
        className="button secondary"
        disabled={busy || !available}
        onClick={() => generate("screenshot")}
      >
        {busy ? "Processing…" : "Read screenshot"}
      </Button>
      {result && (
        <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>
          {result}
        </pre>
      )}
      {Object.entries(initial)
        .filter(([, value]) => value)
        .map(([key, value]) => (
          <details key={key}>
            <summary>
              {
                {
                  aiCoverLetter: "Saved cover letter suggestion",
                  aiAnalysis: "Saved job analysis",
                  aiScreenshot: "Saved screenshot transcription",
                }[key as keyof typeof initial]
              }
            </summary>
            <p style={{ whiteSpace: "pre-wrap" }}>{value}</p>
          </details>
        ))}
    </Card>
  );
}
