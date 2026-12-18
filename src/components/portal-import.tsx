"use client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { portalCaptureSchema, type PortalCapture } from "../services/portal-capture-schema";

export function PortalImport({ signedIn }: { signedIn: boolean }) {
  const [jobs, setJobs] = useState<PortalCapture[]>([]);
  const [error, setError] = useState("");
  const read = useRef(false);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    try {
      const payload = new URLSearchParams(window.location.hash.slice(1)).get("jobs") || sessionStorage.getItem("nextrole.portalImport");
      if (!payload) { setError("Open a portal search in Brave and choose Collect jobs in the NextRole extension."); return; }
      if (payload.length > 200000) throw new Error("Too much data");
      const result = portalCaptureSchema.safeParse(JSON.parse(payload));
      if (!result.success) throw new Error("Invalid jobs");
      setJobs(result.data);
      sessionStorage.setItem("nextrole.portalImport", JSON.stringify(result.data));
      window.history.replaceState(null, "", "/portal-import");
    } catch { setError("The captured jobs could not be read. Collect the visible results again."); }
  }, []);
  const update = (index: number, field: keyof PortalCapture, value: string) => setJobs(current => current.map((job, i) => i === index ? { ...job, [field]: value } : job));
  return <Card className="panel form-panel">
    <h1>Review jobs from your browser</h1>
    <p>Only the listing fields below are imported. No cookies, login details or private messages are collected. Confirm the actual job location.</p>
    {!signedIn && <p>Sign in to NextRole in another tab before saving these jobs. <Link href="/login" target="_blank">Open sign in</Link>{" "}<Button type="button" onClick={() => window.location.reload()}>I’ve signed in—continue</Button></p>}
    {error && <p role="alert">{error}</p>}
    {!jobs.length && <ol><li>In Brave, open brave://extensions and enable Developer mode.</li><li>Choose Load unpacked and select the browser-connector folder in your NextRole project. If already installed, reload it.</li><li>Open job results on LinkedIn, Naukri, Monster or Foundit in your normal browser session.</li><li>Click Save to NextRole → Collect jobs. Review the captured fields here before importing.</li></ol>}
    {jobs.length > 0 && <form method="post" action="/api/workspace/import-portal-jobs" onSubmit={() => sessionStorage.removeItem("nextrole.portalImport")}>
      <Input type="hidden" name="jobs" value={JSON.stringify(jobs)} />
      {jobs.map((job, index) => <fieldset key={job.url} style={{ marginBlock: 20, padding: 16, border: "1px solid #ddd", borderRadius: 8 }}>
        <legend>Job {index + 1}</legend>
        <div className="field-grid">{(["title", "company", "location"] as const).map(field => <label key={field}>{field}<Input required={field !== "company"} value={job[field]} maxLength={200} onChange={event => update(index, field, event.target.value)} /></label>)}</div>
        <label>Visible description (optional)<Textarea value={job.description} maxLength={2000} onChange={event => update(index, "description", event.target.value)} /></label>
        <p><a href={job.url} target="_blank" rel="noreferrer">Check original posting</a></p>
        <Button type="button" onClick={() => setJobs(current => current.filter((_, i) => i !== index))}>Remove this listing</Button>
      </fieldset>)}
      <Button type="submit" className="button" disabled={!signedIn || !jobs.length}>Import {jobs.length} jobs and match my profile</Button>
    </form>}
    <p><Link href="/recommended">Back to shortlist</Link></p>
  </Card>;
}
