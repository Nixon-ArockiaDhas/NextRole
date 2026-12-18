import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {JobAiTools} from "@/components/job-ai-tools";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ResumeRewriter } from "@/components/resume-rewriter";
import { Heading, Notice, Shell } from "@/components/workspace";
import { currentAccount } from "@/services/accounts";
import { database } from "@/services/database";
import { findLocalGgufModel } from "@/services/local-llm-rewriter";
import { resumeAiConfig } from "@/services/resume-rewriter";
import { trackingId, trackingStatuses } from "@/services/tracking-schema";

type Query = Record<string, string | string[] | undefined>;

export default async function TrackedJobWorkspace({
  params,
  searchParams,
}: {
  params: Promise<{ sourceId: string }>;
  searchParams: Promise<Query>;
}) {
  const account = await currentAccount();
  if (!account) redirect("/login");

  const { sourceId } = await params;
  if (!trackingId.safeParse(sourceId).success) notFound();

  const query = await searchParams;
  const feedback = {
    error: typeof query.error === "string" ? query.error.slice(0, 240) : undefined,
    success: typeof query.success === "string" ? query.success.slice(0, 240) : undefined,
  };

  const { db } = await database();
  const userId = account._id;

  const [job, resumes, tailored, profileDoc] = await Promise.all([
    db.collection<{
      sourceId: string;
      title: string;
      company: string;
      location?: string;
      url?: string;
      description?: string;
      aiCoverLetter?:string;
      aiAnalysis?:string;
      aiScreenshot?:string;
      notes?: string;
      draft?: string;
      status: string;
      interviewLevel?: string;
      updatedAt: Date;
    }>("applications").findOne({ userId, sourceId, removed: { $ne: true } }),
    db.collection<{ _id: string; name: string; text?: string }>("masterResumes")
      .find({ userId })
      .sort({ uploadedAt: -1 })
      .project<{ _id: string; name: string; text?: string }>({ _id: 1, name: 1, text: 1 })
      .toArray(),
    db.collection<{
      content: string;
      tailoringNotes?: string;
      masterResumeId?: string;
      updatedAt?: Date;
    }>("tailoredResumes").findOne({ userId, sourceId }),
    db.collection<{ fields: Record<string, string> }>("userProfiles").findOne({ userId }),
  ]);

  if (!job) notFound();

  const history = await db.collection("applicationEvents").find({userId,sourceId}).sort({at:-1}).limit(50).toArray();
  const [localModelPath, cloudAiReady] = await Promise.all([
    findLocalGgufModel(),
    Promise.resolve(Boolean(resumeAiConfig().key)),
  ]);

  const masterOptions = resumes.map((r) => ({
    _id: r._id,
    name: r.name,
    hasText: Boolean(r.text && r.text.trim().length > 0),
  }));

  return (
    <Shell path="/applications" account={account}>
      <div style={{ marginBottom: "12px", display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
        <Link className="button secondary compact" href="/applications">
          <ArrowLeft size={15} /> Back to Tracked Jobs
        </Link>
        {job.url && (
          <a className="button secondary compact" href={job.url} target="_blank" rel="noreferrer">
            Open original posting <ArrowUpRight size={15} />
          </a>
        )}
      </div>

      <Heading
        title={job.title}
        detail={`${job.company}${job.location ? ` · ${job.location}` : ""} · Status: ${job.status}${job.interviewLevel ? ` (${job.interviewLevel})` : ""}`}
      />
      <Notice {...feedback} />
      <details className="panel form-panel" open={Boolean(job.draft || job.notes)}>
        <summary>Cover letter and notes</summary>
        <form className="stack" action="/api/workspace/job-notes" method="post">
          <Input type="hidden" name="sourceId" value={sourceId}/>
          <label>Cover letter draft<Textarea name="draft" className="letter-text" rows={9} maxLength={20000} defaultValue={job.draft}/></label>
          <label>Notes and follow-ups<Textarea name="notes" className="letter-text" rows={3} maxLength={5000} defaultValue={job.notes}/></label>
          <Button className="button secondary">Save draft and notes</Button>
        </form>
      </details>
      {!!history.length && <details className="panel form-panel"><summary>Status history</summary>
        {history.map(event=><p key={String(event._id)}>{event.at.toLocaleString("en-IN")} · {event.status} {event.interviewLevel}</p>)}
      </details>}

      <Card className="panel form-panel">
        <div className="panel-head">
          <h2>Application Status</h2>
        </div>
        <form className="upload-form" method="post" action="/api/workspace/application-status">
          <Input type="hidden" name="sourceId" value={job.sourceId} />
          <label>
            Current status
            <NativeSelect
              name="status"
              defaultValue={
                trackingStatuses.includes(job.status as (typeof trackingStatuses)[number])
                  ? job.status
                  : "Opened"
              }
            >
              {trackingStatuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </NativeSelect>
          </label>
          <label>
            Interview round / level
            <Input
              name="interviewLevel"
              defaultValue={job.interviewLevel || ""}
              maxLength={80}
              placeholder="Round 1, technical, final…"
            />
          </label>
          <Button className="button" type="submit">
            Save status
          </Button>
        </form>
      </Card>

      <Card className="panel form-panel">
        <div className="panel-head">
          <h2>Job Posting Source & Description</h2>
          {job.url && (
            <form method="post" action="/api/workspace/rescrape-job">
              <Input type="hidden" name="sourceId" value={job.sourceId} />
              <Button className="button secondary compact" type="submit">
                <RefreshCw size={14} /> Re-scrape from URL
              </Button>
            </form>
          )}
        </div>
        <form className="stack" method="post" action="/api/workspace/update-job-details">
          <Input type="hidden" name="sourceId" value={job.sourceId} />
          <div className="upload-form">
            <label>
              Job title
              <Input name="title" defaultValue={job.title} maxLength={300} required />
            </label>
            <label>
              Company
              <Input name="company" defaultValue={job.company} maxLength={200} required />
            </label>
            <label>
              Location
              <Input name="location" defaultValue={job.location || ""} maxLength={160} placeholder="City / Remote" />
            </label>
          </div>
          <label className="stack">
            <span>Job description (scraped from URL — edit or paste full text if needed)</span>
            <Textarea
              name="description"
              defaultValue={job.description || ""}
              rows={9}
              maxLength={25000}
              placeholder="Paste the job description here if the page blocked automated scraping…"
              style={{
                width: "100%",
                padding: "10px 12px",
                borderRadius: "10px",
                border: "1px solid var(--border, #d8dee9)",
                fontFamily: "inherit",
                fontSize: "0.9rem",
                lineHeight: 1.45,
                background: "var(--surface, #fff)",
                color: "inherit",
              }}
            />
          </label>
          <div>
            <Button className="button secondary" type="submit">
              Save job details
            </Button>
          </div>
        </form>
      </Card>

      {process.env.AI_PROVIDER === "ollama" && <JobAiTools available={cloudAiReady} sourceId={sourceId} initial={{aiCoverLetter:job.aiCoverLetter,aiAnalysis:job.aiAnalysis,aiScreenshot:job.aiScreenshot}}/>}
      <ResumeRewriter
        sourceId={job.sourceId}
        initialDescription={job.description || ""}
        masterResumes={masterOptions}
        initialTailoredContent={tailored?.content || ""}
        initialTailoringNotes={tailored?.tailoringNotes || ""}
        initialMasterResumeId={tailored?.masterResumeId || ""}
        initialUpdatedAt={tailored?.updatedAt ? tailored.updatedAt.toISOString() : undefined}
        localModelReady={Boolean(localModelPath)}
        cloudAiReady={cloudAiReady}
        profile={profileDoc?.fields}
      />
    </Shell>
  );
}
