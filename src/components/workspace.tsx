import {ResumeActions} from "./document-actions";
import { Card } from "@/components/ui/card";
import {DiscoveryGlobe} from "./discovery-globe";
import { Textarea } from "@/components/ui/textarea";
import { KanbanBoard } from "./kanban-board";
import { ResumeUpload } from "./resume-upload";
import { trackingStatuses } from "../services/tracking-schema";
import { externalIntegrationsPaused } from "../services/integration-mode";
import { NativeSelect } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DeleteResume } from "./delete-resume";
import { LinkedInSearch } from "./linkedin-search";
import Link from "next/link";
import {
  ArrowDownToLine, ArrowRight, ArrowUpRight, Bell, BriefcaseBusiness, ChevronRight, CircleHelp,
  ClipboardList, Compass, FileText, History, LayoutDashboard, LockKeyhole, Mail,
  Network, Radar, Settings, ShieldCheck, Sparkles, Target, UploadCloud, UserRound, Zap,
} from "lucide-react";
import { connectors } from "../connectors/registry";
import { profileFields, type Field, type MasterResume, type Profile } from "../services/resumes";
import type { SavedJob } from "../services/saved-jobs";
import type { Account } from "../services/accounts";

export const allNavigation = [
  ["/", "Dashboard", LayoutDashboard],
  ["/recommended", "Job matches", Sparkles],
  ["/resumes", "Resume Studio", FileText],
  ["/discover", "Discover Jobs", Compass], ["/applications", "Tracked Jobs", BriefcaseBusiness],
  ["/cover-letters", "Cover Letters", Mail], ["/portals", "Job Portals", Network],
  ["/notifications", "Notifications", Bell], ["/automation", "Automation Center", Zap], ["/audit", "Audit Trail", History],
  ["/profile", "My Profile", UserRound], ["/settings", "Settings", Settings],
] as const;
export const navigation = ["/", "/recommended", "/applications", "/resumes", "/cover-letters", "/profile", "/settings"].map(path => allNavigation.find(([url]) => url === path)!);

const api = "/api/workspace";
const clock = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
type Feedback = { error?: string; success?: string };

export function Notice({ error, success }: Feedback) {
  if (error) return <p role="alert" className="notice error">{error}</p>;
  if (success) return <p role="status" className="notice success">{success}</p>;
  return null;
}

function Brand() {
  return <Link href="/" className="brand"><span className="brand-icon"><Radar size={22} /></span>NextRole<span className="brand-dot">.</span></Link>;
}

export function Shell({ path, account, children }: { path: string; account: Account | null; children: React.ReactNode }) {
  const name = allNavigation.find(([url]) => url === path)?.[1] ?? "Overview";
  return <div className="shell">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Workspace">
        {navigation.map(([url, label, Icon], index) => <div key={url}>
          {[0, 3, 5].includes(index) && <p className="nav-label">{({ 0: "Workspace", 3: "Documents", 5: "Account" })[index as 0 | 3 | 5]}</p>}
          <Link href={url} className={url === path ? "nav-link selected" : "nav-link"} aria-current={url === path ? "page" : undefined}><Icon size={17} />{label}</Link>
        </div>)}
      </nav>
      <div className="side-footer"><ShieldCheck size={16} /> Private workspace</div>
    </aside>
    <div className="main">
      <header className="topbar">
        <span className="breadcrumb">Workspace <ChevronRight size={14} /> <strong>{name}</strong></span>
        <div className="top-actions">
          {account && <form action="/api/workspace/logout" method="post"><Button type="submit" className="button secondary compact">Log out</Button></form>}
          {account ? <Link className="avatar" aria-label="My profile" href="/profile">{account.name.slice(0, 2).toUpperCase()}</Link> : <Link className="button secondary compact" href="/login">Sign in <ArrowRight size={15} /></Link>}
        </div>
      </header>
      <main className="content">{children}</main>
    </div>
  </div>;
}

export function Auth({ mode, token, feedback }: { mode: "login" | "register" | "forgot" | "reset"; token?: string; feedback: Feedback }) {
  const titles = { login: "Welcome back", register: "Create your workspace", forgot: "Recover your account", reset: "Set a new password" };
  const submit = { login: "Sign in", register: "Create account", forgot: "Send reset link", reset: "Update password" };
  return <main className="auth-layout">
    <div className="auth-brand"><Brand /></div>
    <Card className="auth-card panel">
      <span className="tile-icon"><LockKeyhole size={22} /></span>
      <h1>{titles[mode]}</h1>
      <Notice {...feedback} />
      {mode === "reset" && !token ? <Link className="button" href="/forgot">Request a reset link</Link> : <form action={`${api}/${mode}`} method="post" className="stack">
        {mode === "register" && (process.env.VERCEL || process.env.SIGNUP_CODE) && <label>Workspace invitation code<Input type="password" name="invite" autoComplete="off" required /></label>}
        {mode === "register" && <label>Full name<Input name="name" autoComplete="name" maxLength={100} required /></label>}
        {mode === "register" && <label>Username<Input name="username" autoComplete="username" minLength={3} maxLength={32} required /></label>}
        {mode === "login" ? <label>Username or email<Input name="email" autoComplete="username" required /></label> :
          mode !== "reset" && <label>Email address<Input name="email" type="email" autoComplete="email" required /></label>}
        {mode === "reset" && <Input type="hidden" name="token" value={token} />}
        {mode !== "forgot" && <label>Password<Input name="password" type="password" minLength={mode === "login" ? 1 : 12} maxLength={72} required autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>}
        <Button className="button" type="submit">{submit[mode]} <ArrowRight size={16} /></Button>
      </form>}
      <div className="auth-links">
        {mode === "login" ? <><Link href="/register">Create account</Link><Link href="/forgot">Forgot password?</Link></> : <Link href="/login">Back to sign in</Link>}
      </div>
    </Card>
  </main>;
}

export function Heading({ title, detail, action }: { title: string; detail: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{detail}</p></div>{action}</div>;
}

export type AuditItem = { event: string; actor: string; at: Date; status: string };
export type ResumeItem = Pick<MasterResume, "_id" | "name" | "uploadedAt" | "parseStatus" | "sha256" | "mime">;

export function Activity({ events }: { events: AuditItem[] }) {
  return events.length ? <ul className="activity">{events.map((event, index) => <li key={index}>
    <span className="small-icon"><History size={16} /></span><div><strong>{event.event}</strong><small>{event.actor} · {clock.format(event.at)}</small></div>
  </li>)}</ul> : <p className="inline-empty">Workspace activity will appear here.</p>;
}

export function Overview({ account, resumeCount, trackedCount = 0, tailoredCount = 0, events }: { account: Account | null; resumeCount: number; trackedCount?: number; tailoredCount?: number; linkedCount?: number; events: AuditItem[]; active?: boolean }) {
  return <>
    <Heading title="Find your next role" detail="Compare jobs across boards and track every application." action={<Link className="button secondary" href="/applications">Open tracked jobs <ArrowUpRight size={16} /></Link>} />
    <section className="hero">
      <div className="hero-body">
        <span className="hero-status"><span />{account ? "Workspace ready" : "Workspace preview"}</span>
        <h2>{account ? `Welcome, ${account.name.split(" ")[0]}.` : "Tailor every application."}</h2>
        <p>{account ? resumeCount ? "Add a job posting URL in Tracked Jobs to scrape its requirements, rewrite your resume with AI, and export as PDF or DOCX." : "Upload your master resume in Resume Studio, then add job URLs to tailor your resume for each role." : "Upload your resume and cover letter to discover matching roles, prepare drafts and follow applications through interviews and offers."}</p>
        <Link className="button white" href={account ? resumeCount ? "/applications" : "/resumes" : "/register"}>{account ? resumeCount ? "Add & track a job" : "Upload master resume" : "Create workspace"} <ArrowRight size={17} /></Link>
      </div>
      <div className="hero-globe" aria-hidden="true"><DiscoveryGlobe/></div>
    </section>
    <div className="metrics">
      {([[ClipboardList, "Tracked jobs", "Roles saved from URLs"], [Sparkles, "Tailored resumes", "Rewritten for specific jobs"], [FileText, "Master resumes", "Private document library"], [UserRound, "Profile", "Core candidate details"]] as const).map(([Icon, label, detail], index) => <Card key={label} className="panel metric">
        <span className={`tile-icon metric-icon tone-${index}`}><Icon size={19} /></span>
        <p>{label}</p><strong>{index === 0 ? trackedCount : index === 1 ? tailoredCount : index === 2 ? resumeCount : <Link href="/profile">Edit</Link>}</strong><small>{detail}</small>
      </Card>)}
    </div>
    <div className="overview-grid">
      <Card className="panel lower-panel">
        <div className="panel-heading"><div><h2>How it works</h2><p>From discovery to offer.</p></div><Link href="/applications" className="text-link">Tracked jobs <ArrowRight size={15} /></Link></div>
        <div className="empty"><span className="tile-icon"><Sparkles size={22} /></span><h3>Resume → Matches → Applications</h3><p>Review the skills and requirements for each match and save roles to prepare application materials.</p><Link href="/resumes" className="text-link">Manage master resumes <ArrowRight size={15} /></Link></div>
      </Card>
      <Card className="panel lower-panel">
        <div className="panel-heading"><div><h2>Recent activity</h2><p>Updates from your workspace.</p></div><Link href="/audit" className="text-link">Audit trail <ArrowRight size={15} /></Link></div>
        <Activity events={events.slice(0, 4)} />
      </Card>
    </div>
  </>;
}

export function Portals({ signedIn, linked, setup, feedSetup, indianApiReady, scraperReady, feedback, selected, composioReady, composioLinked, composioIdentity }: {
  composioReady: boolean;
  composioLinked: boolean;
  composioIdentity?: string;
  signedIn: boolean;
  linked: string[];
  setup: Record<string, boolean>;
  feedSetup: Record<string, boolean>;
  indianApiReady: boolean;
  scraperReady: boolean;
  selected?: string;
  feedback: Feedback;
}) {
  if (externalIntegrationsPaused()) return <>
    <Heading title="Job sources" detail="Only our Python scraper is active." />
    <Notice {...feedback} />
    <Card className="panel form-panel"><h2>Python discovery and local matching</h2><p>IndianAPI, Scrapestack, LinkedIn integrations and other discovery connectors are paused. Saved connection settings are preserved.</p><Link className="button" href="/recommended">Find jobs with our scraper <ArrowRight size={16} /></Link></Card>
  </>;
  const current = connectors.find((portal) => portal.id === selected);
  return <>
    {current ? <Heading title={current.name} detail="Manage this portal connection in NextRole." action={<Link className="button secondary" href="/portals">All job portals</Link>} /> : <Heading title="Job Portals" detail="Link supported accounts and browse jobs directly on each portal." />}
    <Notice {...feedback} />
    {current?.id === "linkedin" && <Card className="panel form-panel">
      <h2>LinkedIn through Composio</h2>
      {!composioReady ? <p>Composio setup is required to connect your account.</p> : !signedIn ? <Link className="button" href="/login">Sign in to connect</Link> : <>
        <p>{composioLinked ? composioIdentity ? `Connected as ${composioIdentity}` : "Account connected" : "Authorize your LinkedIn account through Composio."}</p>
        <div className="upload-form">
          {(composioLinked ? [["profile", "Verify LinkedIn profile"], ["disconnect", "Disconnect"]] : [["connect", "Connect with Composio"]]).map(([action, label]) =>
            <form key={action} method="post" action={`/api/composio/linkedin/${action}`}>
              <Button className="button secondary" type="submit">{label}</Button>
            </form>)}
        </div>
      </>}
    </Card>}
    <Card className="panel form-panel"><h2>IndianAPI job feed</h2><p>{indianApiReady ? "Provider key configured. Open your shortlist to see request status and relevant listings from the provider’s limited feed sample. This does not verify individual portal coverage." : "Provider key not configured."}</p><Link className="button secondary" href="/recommended">Open job shortlist <ArrowRight size={16} /></Link></Card>
    <Card className="panel form-panel"><h2>Scrapestack job scraper</h2><p>{scraperReady ? "Key stored. Use Search with scraper in your shortlist to check public job-search pages. Request status will confirm whether the key and portal access work." : "Scrapestack key not configured."}</p><Link className="button secondary" href="/recommended">Open job shortlist <ArrowRight size={16} /></Link></Card>
    <div className="portal-grid">{(current ? [current] : connectors).map((portal) => {
      const isLinked = linked.includes(portal.id);
      const supported = Object.hasOwn(setup, portal.id);
      const ready = setup[portal.id];
      const status = isLinked ? "Linked" : ready ? "Ready to connect" : supported ? "OAuth setup required" : "Direct access only";
      const action = isLinked ? "disconnect" : "connect";
      return <Card key={portal.id} className="panel portal">
        <span className="portal-icon" style={{ backgroundColor: portal.color }}>{portal.initials}</span>
        <h2>{portal.name}</h2><span className="badge">{status}</span>
        <dl><div><dt>Account linking</dt><dd>{supported ? "OAuth" : "Unavailable"}</dd></div><div><dt>Automatic job feed</dt><dd>{feedSetup[portal.id] ? "Configured · check shortlist for results" : "Not connected"}</dd></div><div><dt>Job search</dt><dd>On portal; import alerts into your shortlist</dd></div><div><dt>Applications</dt><dd>On portal</dd></div></dl>
        {current && supported && !ready && !isLinked && <p className="portal-note">Add the {portal.name} OAuth app credentials to enable account linking.</p>}
        {current && <p className="portal-note">{portal.id === "linkedin" ? "Search for LinkedIn jobs in Discover Jobs when authorized search access is configured." : "Automatic job sync requires a separate job discovery integration."}</p>}
        <div className="portal-actions">
          <Link className="button secondary" href="/recommended">Search and import jobs <ArrowRight size={16} /></Link>
          {!current && portal.id === "linkedin" ? <Link className="button" href="/portals?portal=linkedin">Manage LinkedIn <ArrowRight size={16} /></Link> : <>
          {isLinked || ready ? signedIn ? <form method="post" action={`/api/portals/${portal.id}/${action}`}>
            <Button className={isLinked ? "button secondary" : "button"} type="submit">{isLinked ? "Unlink account" : "Connect account"}</Button>
          </form> : <Link className="button" href="/login">Sign in to connect</Link> : null}
          {current && portal.id === "linkedin" && <Link className="button secondary" href="/discover">Discover LinkedIn jobs</Link>}
          <a className="button secondary" href={portal.url} target="_blank" rel="noreferrer">Open {portal.name} job board <ArrowUpRight size={16} /></a>
          </>}
        </div>
      </Card>;
    })}</div>
  </>;
}

const resumeLabels: Record<MasterResume["parseStatus"], string> = { parsed: "Ready", local: "Ready", unconfigured: "Needs review", failed: "Try again", no_text: "Needs review", unreadable: "Needs review", image_saved:"Saved", queued:"Processing" };

export function ResumeStudio({ resumes, feedback }: { resumes: ResumeItem[]; feedback: Feedback }) {
  return <div className="resume-studio">
    <Heading title="Your resumes" detail="One upload. A profile ready for your next role." action={<Link className="button secondary" href="/profile">My profile <ArrowUpRight size={16}/></Link>} />
    {feedback.error && <Notice error={feedback.error}/>}
    <ResumeUpload/>
    <section className="resume-library">
      <div className="resume-library-heading"><h2>Documents <span>{resumes.length}</span></h2></div>
      {resumes.length ? <ul className="resume-document-list">{resumes.map(resume => <li key={resume._id}>
        <span className="resume-document-icon"><FileText size={21}/></span>
        <div className="resume-document-info"><strong title={resume.name}>{resume.name}</strong><span>{clock.format(resume.uploadedAt)}</span></div>
        <span className={`resume-badge ${["parsed", "local"].includes(resume.parseStatus) ? "is-ready" : resume.parseStatus === "queued" ? "is-active" : "is-review"}`}><i/>{resumeLabels[resume.parseStatus]}</span>
        <Link className="resume-review-link" href={`/resumes/${resume._id}/review`}>Review <ArrowUpRight size={14}/></Link>
        <ResumeActions id={resume._id} name={resume.name}/>
      </li>)}</ul> : <div className="resume-library-empty"><FileText size={22}/><p>Your resumes will appear here.</p></div>}
    </section>
  </div>;
}

export function ProfilePage({ profile, account, feedback }: { profile: Profile; account: Account; feedback: Feedback }) {
  return <>
    <Heading title="My Profile" detail="Review extracted information and edit your job preferences." />
    <Notice {...feedback} />
    <form action={`${api}/profile`} method="post" className="profile-form">
      {[["Personal information", 0, 8], ["Professional information", 8, 24], ["Job preferences", 24, 35]].map(([title, start, end]) => <Card key={title} className="panel form-panel">
        <h2>{title}</h2>
        {title === "Job preferences" && <p>Put your primary target title first. Separate titles, locations, and exclusions with commas. Your shortlist uses these preferences without changing the experience in your resume. Include currency and period for salary, and days for notice period.</p>}
        <div className="field-grid">{Object.entries(profileFields).slice(Number(start), Number(end)).filter(([key]) => key !== "username").map(([key, label]) =>
          <label key={key}>{label}<Input name={key} maxLength={2000} defaultValue={profile[key as Field] ?? (key === "name" ? account.name : key === "email" ? account.email : "")} /></label>)}</div>
      </Card>)}
      <Button className="button" type="submit">Save profile <ArrowRight size={16} /></Button>
    </form>
  </>;
}

export function Automation({ active, feedback }: { active: boolean; feedback: Feedback }) {
  return <>
    <Heading title="Automation Center" detail="Manage your job-search preference and see the status of automated applications." />
    <Notice {...feedback} />
    <Card className="panel form-panel control">
      <div><h2>Actively looking for a job</h2><p>Current preference is {active ? "on" : "off"}.</p></div>
      <form action={`${api}/automation`} method="post"><Input type="hidden" name="active" value={String(!active)} />
        <Button type="submit" role="switch" aria-label="Actively looking for a job" aria-checked={active} className={active ? "toggle on" : "toggle"}><span /></Button>
      </form>
    </Card>
    <Card className="panel form-panel"><h2>Automatic applications</h2><p>Unavailable. Automatic applications require a supported submission integration and a server-side worker.</p></Card>
  </>;
}

export function DiscoverJobs({ signedIn, jobs, feedback, selectedJob, searchConfigured }: { signedIn: boolean; jobs: SavedJob[]; feedback: Feedback; selectedJob?: string; searchConfigured: boolean }) {
  if (externalIntegrationsPaused()) return <>
    <Heading title="Discover jobs" detail="Search with our Python scraper and match roles to your profile." />
    <Notice {...feedback} />
    <Card className="panel form-panel"><p>Other job-search integrations are paused. Your saved jobs are preserved.</p><Link className="button" href="/recommended">Open my job shortlist <ArrowRight size={16} /></Link></Card>
  </>;
  return <>
    <Heading title="Discover Jobs" detail="Search for LinkedIn postings and save jobs to your workspace." />
    <Notice {...feedback} />
    {signedIn && <LinkedInSearch configured={searchConfigured} />}
    <Card className="panel form-panel">
      <h2>Save a posting by URL</h2>
      <p>{selectedJob ? "Posting received from the browser connector. Enter its title and company to save it." : "Paste a LinkedIn posting link to save a job you already found."}</p>
      {signedIn ? <form className="upload-form" action={`${api}/save-job`} method="post">
        <label>LinkedIn job URL<Input name="url" type="url" defaultValue={selectedJob ? `https://www.linkedin.com/jobs/view/${selectedJob}/` : undefined} placeholder="https://www.linkedin.com/jobs/view/…" maxLength={2048} required /></label>
        <label>Job title<Input name="title" maxLength={150} required /></label>
        <label>Company<Input name="company" maxLength={120} required /></label>
        <Button className="button" type="submit">Save job</Button>
      </form> : <div className="upload-form"><Link className="button" href="/login">Sign in to save jobs</Link></div>}
    </Card>
    {signedIn && <Card className="panel form-panel">
      <h2>Saved jobs</h2>
      {jobs.length ? <ul className="activity">{jobs.map((job) => <li key={job.sourceId}>
        <span className="small-icon"><BriefcaseBusiness size={17} /></span>
        <div className="resume-name"><strong>{job.title}</strong><small>{job.company} · LinkedIn</small></div>
        <div className="portal-actions">
          <Link className="button secondary" href="/recommended">Search and import jobs <ArrowRight size={16} /></Link>
          <a className="button secondary compact" href={`https://www.linkedin.com/jobs/view/${job.sourceId}/`} target="_blank" rel="noreferrer">View posting <ArrowUpRight size={15} /></a>
          <form method="post" action={`${api}/track-job`}>
            <Input type="hidden" name="sourceId" value={job.sourceId} />
            <Button className="button secondary compact" type="submit">Track application</Button>
          </form>
          <form method="post" action={`${api}/remove-job`}>
            <Input type="hidden" name="sourceId" value={job.sourceId} />
            <Button className="button secondary compact" type="submit" aria-label={`Remove ${job.title}`}>Remove</Button>
          </form>
        </div>
      </li>)}</ul> : <p>No saved jobs yet.</p>}
    </Card>}
  </>;
}

const emptySections = {
  "/applications": ["Track job applications and their outcomes.", "No applications recorded", "Submission and tracking integrations are pending."],
  "/cover-letters": ["Job-specific cover letters.", "No cover letters", "Cover letter generation is pending."],
  "/notifications": ["Updates about jobs, applications and connectors.", "No notifications", "Notification delivery is pending."],
} as const;

export function EmptySection({ path }: { path: keyof typeof emptySections }) {
  const [detail, title, explanation] = emptySections[path];
  return <>
    <Heading title={allNavigation.find(([url]) => url === path)![1]} detail={detail} />
    <Card className="panel empty section-empty"><span className="tile-icon"><CircleHelp size={23} /></span><h2>{title}</h2><p>{explanation}</p>
    </Card>
  </>;
}

export interface TrackedApplication {
  sourceId: string;
  title: string;
  company: string;
  location?: string;
  status: string;
  updatedAt: Date;
  url?: string;
  interviewLevel?: string;
  board?: string;
  appliedAt?: Date;
  hasTailoredResume?: boolean;
}

export function ApplicationTracker({ applications, feedback }: { applications: TrackedApplication[]; feedback: Feedback }) {
  return <>
    <Heading title="Tracked Jobs" detail="Review saved matches, edit your drafts and record interviews, offers and outcomes." />
    <Notice {...feedback} />
    <details className="panel tracker-add-form" id="add-tracked-job">
      <summary>Add a job by URL <span>Scrape a posting or paste its details</span></summary>
      <form className="stack" method="post" action={`${api}/add-job-url`}>
        <div className="upload-form">
          <label style={{ flex: 2 }}>
            Job posting URL
            <Input name="url" type="url" placeholder="https://boards.greenhouse.io/... or any job link" maxLength={2048} required />
          </label>
          <Button className="button" type="submit">Scrape & Track Job <ArrowRight size={16} /></Button>
        </div>
        <details>
          <summary style={{ cursor: "pointer", fontSize: "0.9rem" }}>Optional: override title, company, or paste description manually</summary>
          <div className="stack" style={{ marginTop: "12px" }}>
            <div className="upload-form">
              <label>Job title (optional)<Input name="title" maxLength={300} placeholder="Auto-detected from page" /></label>
              <label>Company (optional)<Input name="company" maxLength={200} placeholder="Auto-detected from page" /></label>
              <label>Location (optional)<Input name="location" maxLength={160} placeholder="Auto-detected from page" /></label>
            </div>
            <label className="stack">
              <span>Job description (optional — if the site blocks scraping)</span>
              <Textarea name="description" rows={4} maxLength={25000} placeholder="Leave blank to auto-scrape from the URL…" style={{ width: "100%", padding: "10px 12px", borderRadius: "10px", border: "1px solid var(--border, #d8dee9)", fontFamily: "inherit", fontSize: "0.9rem" }} />
            </label>
          </div>
        </details>
      </form>
    </details>
    <KanbanBoard applications={applications}/>

  </>;
}
