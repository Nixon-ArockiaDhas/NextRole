"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import Link from "next/link";
export function ViewTrackedJob({ title, company, url }: { title: string; company: string; url: string }) {
  const [opened, setOpened] = useState(false);
  return <div><form action="/api/workspace/view-job" method="post" target="_blank" onSubmit={() => setOpened(true)}>
    <Input type="hidden" name="title" value={title} /><Input type="hidden" name="company" value={company} /><Input type="hidden" name="url" value={url} />
    <Button type="submit" className="button">View job ↗</Button>
  </form>{opened && <p role="status"><Link href="/applications">What’s the current status? Update in Tracked Jobs</Link></p>}</div>;
}
