"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, CheckCircle2, FileText, Loader2, ArrowRight, RotateCcw, AlertCircle, UserRound } from "lucide-react";
import { notify } from "./snackbar";

type Phase = "queued" | "processing" | "completed" | "failed" | "delayed";
export function ResumeParseProgress({ taskId, initialState = "queued", resumeId }: { taskId: string; initialState?: string; resumeId?: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>(initialState as Phase);
  useEffect(() => {
    if (["completed", "failed"].includes(initialState)) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const controller = new AbortController();
    async function poll() {
      try {
        const response = await fetch("/api/ai/tasks/" + taskId, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const task = await response.json();
        if (cancelled) return;
        setPhase(task.state);
        if (task.state === "completed") { notify("Your profile is ready.", "success"); router.refresh(); return; }
        if (task.state === "failed") { notify("Couldn’t fill your profile. Try again.", "error"); router.refresh(); return; }
        if (++attempts >= 82) { setPhase("delayed"); return; }
        timer = setTimeout(poll, 8000);
      } catch {
        if (!cancelled) setPhase("delayed");
      }
    }
    void poll();
    return () => { cancelled = true; clearTimeout(timer); controller.abort(); };
  }, [taskId, initialState, router]);
  const done = phase === "completed", failed = phase === "failed", delayed = phase === "delayed";
  const active = !done && !failed && !delayed;
  const title = done ? "Your profile is ready" : failed ? "Resume needs another try" : delayed ? "Taking a little longer" : phase === "queued" ? "Getting ready" : "Reading your resume";
  const detail = done ? "Your details are ready to review." : failed ? "Your original is saved." : delayed ? "Your resume is saved. Check back shortly." : "Bringing your experience into your profile.";
  return <section className={`resume-progress-card ${done ? "is-complete" : failed || delayed ? "needs-attention" : ""}`} role="status" aria-live="polite">
    <div className="resume-progress-top"><span className="resume-progress-symbol">{done ? <CheckCircle2 size={23}/> : failed || delayed ? <AlertCircle size={23}/> : <Loader2 size={23} className="resume-spin"/>}</span><div className="resume-progress-copy"><h2>{title}</h2><p>{detail}</p></div>
      <div className="resume-progress-actions">
      {failed && <Link className="resume-manual-link" href="/profile">Enter manually</Link>}
      {done ? <Link className="button secondary" href="/profile">Review profile <ArrowRight size={16}/></Link> : failed && resumeId ? <form action="/api/workspace/fill-profile" method="post"><Input type="hidden" name="resumeId" value={resumeId}/><Button className="button secondary" type="submit"><RotateCcw size={15}/> Retry</Button></form> : null}
      </div>
    </div>
    {active && <ol className="resume-steps" aria-label="Resume progress">
      <li className="is-done"><span><Check size={14}/></span>Uploaded</li>
      <li className={done ? "is-done" : active ? "is-current" : ""}><span>{done ? <Check size={14}/> : <FileText size={14}/>}</span>Read resume</li>
      <li className={done ? "is-done" : ""}><span>{done ? <Check size={14}/> : <UserRound size={14}/>}</span>Profile ready</li>
    </ol>}
  </section>;
}
