"use client";
import { useState } from "react";
import Link from "next/link";
export function ViewTrackedJob({ title, company, url }: { title: string; company: string; url: string }) {
  const [opened, setOpened] = useState(false);
  return <div><form action="/api/workspace/view-job" method="post" target="_blank" onSubmit={() => setOpened(true)}>
    <input type="hidden" name="title" value={title} /><input type="hidden" name="company" value={company} /><input type="hidden" name="url" value={url} />
    <button type="submit" className="button">View job ↗</button>
  </form>{opened && <p role="status"><Link href="/applications">What’s the current status? Update in Tracked Jobs</Link></p>}</div>;
}
