import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ProfileOverview } from "@/components/profile-overview";
import {AiStatus} from "@/components/ai-status";
import { scrapestackConfigured } from "../../connectors/scrapestack-jobs";
import { indianApiConfigured } from "../../connectors/indianapi-jobs";
import { NativeSelect } from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import { Inbox } from "@/components/inbox";
import { Suspense } from "react";
import { composioLinkedInConfigured } from "../../connectors/composio-linkedin";
import { linkedInSearchConfigured } from "../../connectors/linkedin-search";
import type { SavedJob } from "../../services/saved-jobs";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { currentAccount } from "../../services/accounts";
import { database } from "../../services/database";
import { connectors } from "../../connectors/registry";
import { identityProvider } from "../../connectors/identity";
import type { Profile } from "../../services/resumes";
import {
  ApplicationTracker, type TrackedApplication, Activity, Auth, Automation, DiscoverJobs, EmptySection, Heading, allNavigation, Notice, Overview, Portals,
  ProfilePage, ResumeStudio, Shell, type AuditItem, type ResumeItem,
} from "../../components/workspace";

type Query = Record<string, string | string[] | undefined>;

export default async function Workspace({ params, searchParams }: {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<Query>;
}) {
  const { section = [] } = await params;
  const path = "/" + section.join("/");
  const query = await searchParams;
  const feedback = {
    error: typeof query.error === "string" ? query.error.slice(0, 240) : undefined,
    success: typeof query.success === "string" ? query.success.slice(0, 240) : undefined,
  };
  const mode = section[0];
  if (section.length === 1 && (mode === "login" || mode === "register" || mode === "forgot" || mode === "reset")) {
    return <Auth mode={mode} token={typeof query.token === "string" ? query.token : undefined} feedback={feedback} />;
  }
  if (!allNavigation.some(([url]) => url === path)) notFound();

  let account;
  try {
    account = await currentAccount();
  } catch {
    return <Shell path={path} account={null}><Heading title="Workspace unavailable" detail="The database connection timed out. Try again shortly." /><Link href="/login" className="button secondary">Sign in</Link></Shell>;
  }
  if (!account) redirect("/login");
  let profile: Profile = {};
  let events: AuditItem[] = [];
  let resumes: ResumeItem[] = [];
  let resumeCount = 0;
  let trackedCount = 0;
  let tailoredCount = 0;
  let applications: TrackedApplication[] = [];
  if (account) {
    const { db } = await database();
    const userId = account._id;
    const scope = { userId };
    if (path === "/" || path === "/audit") {
      const actor = typeof query.actor === "string" && ["USER", "SYSTEM", "AI"].includes(query.actor) ? query.actor : undefined;
      events = await db.collection<AuditItem>("auditLogs").find(path === "/audit" && actor ? { ...scope, actor } : scope)
        .sort({ at: -1 }).limit(path === "/" ? 4 : 100).toArray();
    }
    if (path === "/") {
      [resumeCount, trackedCount, tailoredCount] = await Promise.all([
        db.collection("masterResumes").countDocuments(scope),
        db.collection("applications").countDocuments({ ...scope, removed: { $ne: true } }),
        db.collection("tailoredResumes").countDocuments(scope),
      ]);
    }
    if (path === "/resumes" || path === "/profile") {
      resumes = await db.collection<ResumeItem>("masterResumes")
        .find(scope).project<ResumeItem>({ name: 1, uploadedAt: 1, parseStatus: 1, sha256: 1, mime: 1 })
        .sort({ uploadedAt: -1 }).toArray();
      const latest = await db.collection("aiTasks").aggregate<{_id:string;state:string}>([
        {$match:{...scope,kind:"profile",resumeId:{$in:resumes.map(resume=>resume._id)},expiresAt:{$gt:new Date()}}},
        {$sort:{createdAt:-1}},
        {$group:{_id:"$resumeId",state:{$first:"$state"}}},
      ]).toArray();
      const states = new Map(latest.map(task=>[task._id,task.state]));
      resumes = resumes.map(resume=>{
        const state=states.get(resume._id);
        const parseStatus:ResumeItem["parseStatus"] = state === "completed" ? "parsed" : state === "failed" ? "failed" : state === "queued" || state === "processing" ? "queued" : resume.parseStatus;
        return {...resume,parseStatus};
      });
    }
    if (path === "/applications") {
      const [rawApps, tailoredIds] = await Promise.all([
        db.collection<TrackedApplication>("applications").find({ ...scope, removed: { $ne: true } }).sort({ updatedAt: -1 }).toArray(),
        db.collection("tailoredResumes").distinct<string>("sourceId", scope),
      ]);
      const tailoredSet = new Set(tailoredIds);
      applications = rawApps.map((app) => ({ ...app, hasTailoredResume: tailoredSet.has(app.sourceId) }));
    }
    if (path === "/profile") profile = (await db.collection<{ fields: Profile }>("userProfiles").findOne(scope))?.fields ?? {};
  }

  const archivedSection = (title: string) => <>
    <Heading title={title} detail="Job-search features have been archived in this workspace." />
    <Card className="panel form-panel">
      <h2>Focused on tracking & tailored resumes</h2>
      <p>NextRole now focuses on tracking jobs you paste by URL and rewriting your resume for each role.</p>
      <Link className="button" href="/applications">Open Tracked Jobs</Link>
    </Card>
  </>;

  let content;
  switch (path) {
    case "/": content = <Overview account={account} resumeCount={resumeCount} trackedCount={trackedCount} tailoredCount={tailoredCount} events={events} />; break;
    case "/resumes": content = <><ResumeStudio resumes={resumes} feedback={feedback} /><AiStatus userId={account!._id} compact/></>; break;
    case "/profile": content = query.edit === "1" ? <><Link className="text-link" href="/profile">← Back to profile</Link><ProfilePage profile={profile} account={account!} feedback={feedback}/></> : <><Notice {...feedback}/><ProfileOverview profile={profile} account={account!} resumes={resumes} tab={typeof query.tab === "string" ? query.tab : "overview"}/></>; break;
    case "/audit": content = <>
      <Heading title="Audit Trail" detail="Recent activity recorded for your workspace." />
      <Card className="panel form-panel">
        <form method="get" className="upload-form">
          <label>Performed by<NativeSelect name="actor" defaultValue={typeof query.actor === "string" ? query.actor : ""}><option value="">Everyone</option><option value="USER">User</option><option value="AI">AI</option><option value="SYSTEM">System</option></NativeSelect></label>
          <Button className="button secondary" type="submit">Filter</Button>
        </form><Activity events={events} />
      </Card>
    </>; break;
    case "/settings": content = <>
      <Heading title="Settings" detail="Manage your account and session." />
      <AiStatus userId={account!._id}/>
      <Notice {...feedback} />
      <Card className="panel form-panel">
        <h2>Account</h2><p>{account?.username && account.username+" · "}{account?.email}</p>
        <div className="settings-actions"><Link href="/forgot" className="button secondary">Reset password</Link>
          <form action="/api/workspace/logout" method="post"><Input type="hidden" name="action" value="logout" /><Button type="submit" className="button">Sign out</Button></form>
        </div>
      </Card>
      <Card className="panel form-panel">
        <h2>Activity</h2>
        <p>View your workspace audit trail.</p>
        <Link href="/audit" className="button secondary">Open Audit Trail</Link>
      </Card>
    </>; break;
    case "/applications": content = <ApplicationTracker applications={applications} feedback={feedback} />; break;
    case "/discover":
    case "/recommended":
      content = <>
        <Heading title="Job matches" detail="Explore opportunities matched to your experience." action={<Link className="button secondary" href="/profile">Edit preferences</Link>}/>
        <Notice {...feedback}/>
        <Suspense fallback={<Card className="panel form-panel" role="status">Checking job boards against your profile…</Card>}><Inbox userId={account!._id}/></Suspense>
      </>;
      break;
    case "/cover-letters": {
      const {db} = await database();
      const letter = await db.collection("letters").findOne({userId:account!._id},{projection:{text:1,name:1}});
      content = <>
        <Heading title="Cover letter" detail="Use your own writing to rank matches and prepare a draft when you save a role."/>
        <Notice {...feedback}/>
        <form className="panel form-panel stack" method="post" encType="multipart/form-data" action="/api/workspace/letter">
          {letter && <a className="button secondary" href="/api/workspace/download/cover-letter">Download {letter.name || "cover-letter.txt"}</a>}
          <label>Upload PDF, DOCX or TXT · up to 4 MB<Input type="file" name="file" accept=".pdf,.docx,.txt"/></label>
          <p>A file replaces the text below. Saving text alone replaces the original with a TXT file. Leave both blank to remove your letter. Saved drafts stay with their applications.</p>
          <label>Letter template<Textarea className="letter-text" name="text" rows={15} maxLength={15000} defaultValue={letter?.text || ""}/></label>
          <p>{"Use {company}, {title} and {skills} for automatic substitutions. Remove references to previous employers you applied to."}</p>
          <Button className="button" type="submit">Save cover letter</Button>
        </form>
      </>;
      break;
    }
    case "/portals":
    case "/automation":
    case "/notifications":
      content = archivedSection(allNavigation.find(([url]) => url === path)?.[1] ?? "Archived");
      break;
    default: notFound();
  }
  return <Shell path={path} account={account}>{content}</Shell>;
}
