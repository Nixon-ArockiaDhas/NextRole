"use client";
import { notify } from "./snackbar";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { FitAssessment } from "@/services/job-fit";

type Listing = {
  title: string;
  company: string;
  location: string;
  description: string;
  url: string;
  fit: FitAssessment;
  sources: string[];
  overlap: string[];
  status: string;
  sourceId: string;
  scheduledOnly: boolean;
  remote: boolean;
};

export function InboxList({
  jobs,
  reports,
  context,
  lastRun,
}: {
  jobs: Listing[];
  reports: string[];
  context: string;
  lastRun: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const refreshing = useRef(false);
  useEffect(() => {
    if (refreshing.current && !pending) {
      refreshing.current = false;
      notify("Job matches refreshed.", "success");
    }
  }, [pending]);
  const [query, search] = useState("");
  const [board, choose] = useState("");
  const [filter, change] = useState("Suggested");
  const [count, expand] = useState(20);
  const [opened, remember] = useState("");
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) start(() => router.refresh());
    }, 900000);
    return () => clearInterval(timer);
  }, [router]);
  const visible = jobs.filter(
    (j) =>
      (!board || j.sources.includes(board)) &&
      [j.title, j.company, j.location, j.description]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (filter === "All" ||
        (filter === "Suggested" &&
          !j.status &&
          j.fit.priority !== "Lower priority") ||
        (filter === "Tracked" && j.status) ||
        (filter === "Remote" && j.remote) ||
        filter === j.fit.priority),
  );
  return (
    <>
      <section className="panel form-panel inbox">
        <p>{context}</p>
        {lastRun && (
          <p>
            Last background search ·{" "}
            {lastRun.replace("T", " ").replace(/\.\d+Z/, " UTC")}
          </p>
        )}
        <div className="inbox-actions">
          <input
            aria-label="Search matches"
            placeholder="Role, company, location or skill"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="Job board"
            value={board}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All boards</option>
            {[...new Set(jobs.flatMap((j) => j.sources))].sort().map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Filter matches"
            value={filter}
            onChange={(e) => change(e.target.value)}
          >
            {[
              "Suggested",
              "All",
              "Remote",
              "Review first",
              "Worth exploring",
              "Needs details",
              "Lower priority",
              "Tracked",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <button
            className="button secondary"
            disabled={pending}
            onClick={() => { refreshing.current = true; notify("Checking job matches…"); start(() => router.refresh()); }}
          >
            {pending ? "Checking…" : "Refresh"}
          </button>
        </div>
        <details>
          <summary>
            Source availability · refreshes every 15 minutes while visible
          </summary>
          {reports.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
          <Link href="/portal-import">Import listings from your browser →</Link>
        </details>
      </section>
      <h2 aria-live="polite">
        {visible.length} of {jobs.length} matches
      </h2>
      {!visible.length && (
        <section className="panel form-panel">
          <p>
            Try All, clear the search, or adjust your preferred titles and
            skills in <Link href="/profile">My Profile</Link>. Check source
            availability above for blocked boards.
          </p>
        </section>
      )}
      {visible.slice(0, count).map((j) => (
        <article key={j.url} className="panel form-panel inbox">
          <div className="inbox-actions">
            <strong>{j.fit.priority}</strong>
            {j.sources.map((s) => (
              <span key={s}>{s}</span>
            ))}
            {j.scheduledOnly && (
              <span>From the past 7 days · verify availability</span>
            )}
            {j.status && <b>{j.status}</b>}
          </div>
          <div>
            <h2>{j.title}</h2>
            <p>
              {j.company} · {j.location || "Location unspecified"}
            </p>
          </div>
          <div>
            {[...j.fit.strengths, ...j.fit.gaps].map((s) => (
              <p key={s}>{s}</p>
            ))}
            {!!j.overlap.length && (
              <p>Cover letter terms · {j.overlap.join(", ")}</p>
            )}
          </div>
          <details>
            <summary>Requirements and details to verify</summary>
            {j.fit.unknowns.map((s) => (
              <p key={s}>{s}</p>
            ))}
            <p>
              {j.description || "Open the listing for the full description."}
            </p>
          </details>
          <form
            className="inbox-actions"
            method="post"
            action="/api/workspace/save-match"
          >
            {Object.entries({
              url: j.url,
              title: j.title,
              company: j.company,
              location: j.location,
              description: j.description,
              board: j.sources.join(", "),
            }).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <a
              className="button"
              href={j.url}
              target="_blank"
              rel="noreferrer"
              onClick={() => remember(j.url)}
            >
              Open listing ↗
            </a>
            {j.status ? (
              <Link
                className="button secondary"
                href={"/applications/" + j.sourceId}
              >
                View application
              </Link>
            ) : (
              <button className="button secondary">Save & prepare</button>
            )}
            {(!j.status || j.status === "Opened") && (
              <button name="applied" value="yes" className="button secondary">
                {opened === j.url ? "Confirm I applied" : "Already applied"}
              </button>
            )}
          </form>
        </article>
      ))}
      {visible.length > count && (
        <button className="button secondary" onClick={() => expand(count + 20)}>
          Show more
        </button>
      )}
    </>
  );
}
