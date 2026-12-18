import {Checkbox} from "@/components/ui/checkbox";
import { ViewTrackedJob } from "./view-tracked-job";
import { ProgressiveJobs } from "./progressive-jobs";
import { SEARCH_LOCATION, matchesSearchLocation } from "../services/search-location";
import { searchPythonJobs } from "../connectors/python-jobs";
import { portalSearchLinks } from "../connectors/portal-search-links";
import { assessJobFit, defaultSearchRole, preferenceItems, profileExperienceYears } from "../services/job-fit";
import { NativeSelect } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import Link from "next/link";
import { BriefcaseBusiness, Search, MapPin, ArrowUpRight, Building2 } from "lucide-react";
import type { Profile } from "../services/resumes";
import { limit } from "../services/accounts";
import { Heading, Notice } from "./workspace";

type Query = Record<string, string | string[] | undefined>;
const currencies = ["INR", "USD", "EUR", "GBP", "CAD", "AUD"];

export async function RecommendedJobs({ resume, preferences, query, userId, feedback }: { resume?: Profile; preferences: Profile; query: Query; userId: string; feedback: { success?: string; error?: string } }) {
  const candidate = { ...resume, ...Object.fromEntries(Object.entries(preferences).filter(([, value]) => value?.trim())) };
  const resumeRole = defaultSearchRole(candidate);
  const searchText = typeof query.role === "string" ? query.role.trim().slice(0, 150) : "";
  const role = searchText || resumeRole;
  const skills = candidate.technicalSkills || "";
  if (!role && !skills) return <>
    <Heading title="Your job shortlist" detail="Find roles worth your time, with evidence behind every recommendation." />
    <Notice {...feedback} />
    <Card className="panel form-panel">
      <p>Upload a readable resume or add your target role and skills in My Profile to start your shortlist.</p>
      <Link className="button" href="/resumes">Upload resume</Link>{" "}<Link className="button secondary" href="/profile">Set job preferences</Link>
    </Card>
  </>;

  const location = typeof query.place === "string" && query.place.trim() ? query.place.trim().slice(0, 100) : SEARCH_LOCATION;
  const portal = query.portal === "linkedin" || query.portal === "indeed" || query.portal === "naukri" || query.portal === "all" || query.portal === "monster" || query.portal === "foundit" ? query.portal : "local";
  const freshness = ["1", "3", "7", "14", "30"].includes(String(query.freshness)) ? String(query.freshness) : "";
  const visa = query.visa === "available" || query.visa === "unavailable" ? query.visa : "";
  const savedYears = profileExperienceYears(candidate);
  const years = typeof query.years === "string" && /^\d{1,2}(?:\.\d+)?$/.test(query.years) ? Number(query.years) : savedYears;
  const currency = typeof query.currency === "string" && currencies.includes(query.currency) ? query.currency : "";
  const salary = currency && typeof query.salary === "string" && /^\d{1,10}$/.test(query.salary) ? Number(query.salary) : null;
  const workplace = query.workplace === "remote" || query.workplace === "hybrid" || query.workplace === "onsite" ? query.workplace : "";
  const opportunity = query.opportunity === "remote-or-visa" ? query.opportunity : "";
  const requireExperience = query.experienceListed === "yes";
  const python = await searchPythonJobs({ role, skills, portal, location: location || preferenceItems(preferences.targetLocations)[0] || "", years }, async () => (await limit(`python-search:${userId}`, 6)) && (await limit("python-search:deployment", 30)), userId);
  const excluded = preferenceItems(preferences.exclusions);
  const candidates = python.jobs
    .filter(job => matchesSearchLocation(job.location, location))
    .filter(job => !excluded.some(term => `${job.company} ${job.title}`.toLowerCase().includes(term.toLowerCase())))
    .map(job => ({ ...job, fit: assessJobFit(job, candidate, role, years) }))
    .filter(job => job.fit.priority !== "Lower priority" && job.fit.priority !== "Needs details" && job.matchingSkills.length >= 2)
    .sort((a, b) => b.fit.rank - a.fit.rank || a.title.localeCompare(b.title));
  const priority = ["Review first", "Worth exploring", "Needs details", "Lower priority"].includes(String(query.priority)) ? String(query.priority) : "";
  const availableSources = python.sources.filter(source => source.status === "Available" || source.scanned > 0).length;
  const eligible = candidates.filter(job => {
    if (freshness && (!job.postedAt || Date.parse(job.postedAt) > Date.now() || Date.parse(job.postedAt) < Date.now() - Number(freshness) * 86400000)) return false;
    const place = job.location.toLowerCase();
    const isRemote = job.remote || /\bremote\b/.test(place);
    if (opportunity && !isRemote && job.visa !== "available") return false;
    if (!matchesSearchLocation(job.location, location)) return false;
    if (workplace && !(workplace === "remote" && job.remote) && !place.replace(/[- ]/g, "").includes(workplace)) return false;
    if (visa && job.visa !== visa) return false;
    if (requireExperience && job.minimumYears === null) return false;
    if (currency && job.salary?.currency !== currency) return false;
    return salary === null || (job.salary !== null && job.salary.maximum >= salary);
  });
  const matches = eligible.filter(job => !priority || job.fit.priority === priority);
  const filters = new URLSearchParams({ freshness, portal, priority, role: searchText, place: location, visa, opportunity, experienceListed: requireExperience ? "yes" : "", years: years?.toString() ?? "", currency, salary: salary?.toString() ?? "", workplace });
  const unfilteredUrl = `/recommended?${new URLSearchParams({ role: searchText, place: location, portal })}`;


  return <div className="job-board">
    <header className="job-board-hero">
      <h1>Find roles worth applying for</h1>
      <p>Openings in {location} matched to your experience and skills.</p>
      <div className="job-board-location">
        <label className="job-board-role"><Search size={20} aria-hidden="true" /><Input form="recommendation-filters" name="role" aria-label="Job title or keywords" defaultValue={role} placeholder="Job title or keywords" maxLength={150} /></label>
        <label><MapPin size={20} /><Input form="recommendation-filters" name="place" aria-label="Search area" defaultValue={location} placeholder="City, India" maxLength={100} /></label>
        <Button form="recommendation-filters" className="button" type="submit">Find matches</Button>
      </div>
    </header>
    <Notice {...feedback} />
    {years === 0 && /\b(?:senior|lead|principal|staff)\b/i.test(role) && <p className="notice" role="status">This search uses 0 years of experience for a senior role. Enter your actual experience in Filters, or <Link href={unfilteredUrl}>use your saved profile experience</Link>.</p>}
    <div className="fit-summary" aria-label="Shortlist priorities">{["Review first", "Worth exploring", "Needs details", "Lower priority"].map(label => <Link key={label} href={`/recommended?${new URLSearchParams({ ...Object.fromEntries(filters), priority: label })}`} aria-current={priority === label ? "page" : undefined}><strong>{eligible.filter(job => job.fit.priority === label).length}</strong><span>{label}</span></Link>)}</div>
    <div className="job-board-layout">
      <section aria-labelledby="job-results-title" className="job-board-results">
        {years !== null && <p className="job-board-excerpt">Matched against {years} years of experience. Select “Require stated experience” to hide jobs with unknown requirements.</p>}
        <div className="job-board-results-header">
          <h2 id="job-results-title">{matches.length} {matches.length === 1 ? "role to review" : "roles to review"}</h2>
          <small>{availableSources} of {python.sources.length} Python sources available</small>
        </div>
        <details className="job-board-card" style={{ marginBottom: 16 }}>
          <summary>Sources searched · {candidates.length} matches before filters</summary>
          <h3>Python public search</h3><p>{python.status}</p><ul>{python.sources.map(source => <li key={source.source}>{source.source} · {source.status} · {source.matched} relevant of {source.scanned} listings</li>)}</ul>
        </details>
        {matches.length ? <ProgressiveJobs key={`${role}:${location}:${filters.toString()}`}>{matches.map(job => <li key={job.id}><div className="job-board-card gap-0">
          <div className="job-board-card-header">
            <span className="job-board-company" aria-hidden="true">{job.company.slice(0, 2).toUpperCase()}</span>
            <div><h3>{job.title}</h3><p><strong>{job.company}</strong><span className="job-board-source"><Building2 size={14} aria-hidden="true" />{job.portal}</span><span><MapPin size={15} />{job.location}</span></p></div>
          </div>
          <section className="fit-assessment" aria-label="Why this role is in your shortlist">
            <strong className={`fit-priority ${job.fit.priority === "Review first" ? "fit-first" : ""}`}>{job.fit.priority}</strong>
            {job.fit.strengths.length > 0 && <div><h4>Why it fits</h4><ul>{job.fit.strengths.map(item => <li key={item}>{item}</li>)}</ul></div>}
            {job.fit.gaps.length > 0 && <div><h4>Possible gaps</h4><ul>{job.fit.gaps.map(item => <li key={item}>{item}</li>)}</ul></div>}
            <details><summary>Before you apply · {job.fit.unknowns.length} checks</summary><ul>{job.fit.unknowns.map(item => <li key={item}>{item}</li>)}</ul></details>
          </section>
          {job.discovery === "browser" && <p className="job-board-excerpt">Collected from your browser · requirements and availability need verification.</p>}
          {job.discovery === "google" && <div className="job-board-excerpt"><strong>Google result · vacancy not verified</strong><p>{job.searchSnippet}</p><p>The portal page has not been verified; this snippet is not a full job description.</p>{job.discoveryUrl && <a href={job.discoveryUrl} target="_blank" rel="noreferrer">Check Google result</a>}</div>}
          {job.postedAt && <p className="job-board-excerpt">Posted {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(job.postedAt))}</p>}
          {job.excerpt && <p className="job-board-excerpt">{job.excerpt}</p>}
          {job.matchingSkills.length > 0 && <ul className="job-board-skills" aria-label="Matching resume skills">{job.matchingSkills.slice(0, 5).map(skill => <li key={skill}>{skill}</li>)}</ul>}

          <div className="job-board-card-footer">
            <div><p><BriefcaseBusiness size={16} />{job.minimumYears === null ? "Experience unspecified" : `${job.minimumYears}+ years`} · {job.visa === "unknown" ? "Visa unspecified" : `Visa ${job.visa}`}</p>
            <p>{job.salary ? `${job.salary.currency} ${job.salary.minimum.toLocaleString("en-IN")}–${job.salary.maximum.toLocaleString("en-IN")} per year` : "Annual salary unspecified"}</p></div>
            <ViewTrackedJob title={job.title} company={job.company} url={job.url} />
          </div>
        </div></li>)}</ProgressiveJobs> : <div className="job-board-card">
          <p role="status">{candidates.length ? `${candidates.length} jobs matched before filters. None meet all the selected filters.` : availableSources > 0 ? "No listings meet your role, skills and experience criteria. Check your experience setting and source details." : "The Python scraper could not read any sources. Check source status above."}</p>
          <Link className="button secondary compact" href={unfilteredUrl}>Reset filters and use profile experience</Link>
        </div>}
      </section>
      <aside className="job-board-filters" aria-labelledby="job-filters-title">
        <div><h2 id="job-filters-title">Filters</h2><Link href="/recommended">Reset</Link></div>
        <form id="recommendation-filters" method="get" action="/recommended">
          <label>Job source<NativeSelect name="portal" defaultValue={portal}><option value="local">All automatic sources</option><option value="all">All sources</option><option value="linkedin">LinkedIn</option><option value="indeed">Indeed</option><option value="naukri">Naukri</option><option value="monster">Monster Jobs</option><option value="foundit">Foundit (Monster India)</option></NativeSelect></label>
          <label>Job freshness<NativeSelect name="freshness" defaultValue={freshness}><option value="">Any time</option><option value="1">Past 24 hours</option><option value="3">Past 3 days</option><option value="7">Past week</option><option value="14">Past 2 weeks</option><option value="30">Past month</option></NativeSelect></label>
          {freshness && <p>Only jobs with a reported posting date inside this period are shown.</p>}
          <label>Application priority<NativeSelect name="priority" defaultValue={priority}><option value="">All priorities</option>{["Review first", "Worth exploring", "Needs details", "Lower priority"].map(value => <option key={value}>{value}</option>)}</NativeSelect></label>
          <label>Opportunity preference<NativeSelect name="opportunity" defaultValue={opportunity}><option value="">All opportunities</option><option value="remote-or-visa">Remote or visa sponsorship</option></NativeSelect></label>
          <label>Work arrangement<NativeSelect name="workplace" defaultValue={workplace}><option value="">Any arrangement</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option></NativeSelect></label>
          <label>Your years of experience<Input name="years" type="number" min="0" max="99" defaultValue={years ?? ""} placeholder="Any experience" /></label>
          <label className="job-board-checkbox"><Checkbox name="experienceListed" value="yes" defaultChecked={requireExperience} /> Require stated experience</label>
          <label>Visa sponsorship<NativeSelect name="visa" defaultValue={visa}><option value="">Any status</option><option value="available">Offered</option><option value="unavailable">Unavailable</option></NativeSelect></label>
          <label>Salary currency<NativeSelect name="currency" defaultValue={currency}><option value="">Any currency</option>{currencies.map(value => <option key={value}>{value}</option>)}</NativeSelect></label>
          <label>Minimum annual salary<Input name="salary" type="number" min="0" max="9999999999" defaultValue={salary ?? ""} placeholder="Choose a currency" /></label>
          <Button className="button" type="submit">Apply filters</Button>
        </form>
        {opportunity && <p>Check each remote listing for eligible countries.</p>}
        <details className="shortlist-sidebar-details"><summary>Matching preferences</summary>
    <div className="shortlist-sidebar-content">
      <div><strong>Matching for {role}</strong><p>{years === null ? "Experience not specified" : `${years} years of experience`} · {preferences.targetLocations || "Location preferences not set"} · {preferences.workMode || "Any work arrangement"}</p>
      <p>Experience is taken from your relevant experience, total experience or explicitly stated professional summary.</p>
      <p>Salary expectation: {preferences.salary || "Not set"} · Notice period: {preferences.notice || "Not set"}</p></div>
      <Link className="button secondary compact" href="/profile">Edit preferences</Link>
      <p className="fit-context-note">Priority is a rule-based review aid, not an interview prediction. Missing details remain unverified. Search filters below apply to this search; saved preferences provide context.</p>
    </div>
        </details>
        <details className="shortlist-sidebar-details"><summary>Job sources &amp; search details</summary>
    <div className="shortlist-sidebar-content">
      <h2 id="portal-access-title">{portal === "local" ? "Jobs matched to your profile" : portal === "indeed" || portal === "all" ? "Automatic job discovery" : ["linkedin", "naukri", "indeed"].includes(portal) ? "Automatic portal jobs matched to your profile" : "Portal jobs from your browser"}</h2>
      <p><strong>Python profile search</strong> · {python.status}. Matches your target role and skills against Chennai listings.</p>
      <p>Open searches for <strong>{role}</strong>{location ? ` in ${location}` : ""} on each portal. These links open external searches; results are not automatically imported.</p>
      <p>{portal === "local" ? "Searches accessible job boards and company career feeds. Blocked Google and portal searches are skipped in this mode." : "Portal jobs are imported from the results you can view in Brave. Google discovery is optional and indexed snippets remain unverified."}</p>
      <p>LinkedIn, Naukri and Indeed are searched automatically when Apify is configured. Results are cached daily and matched to your profile and selected location. Monster/Foundit still requires browser import.</p><Link className="button secondary compact" href="/portal-import">Browser import instructions</Link>
      <p>Automatic portal searches and local profile matching are active. Other integrations remain paused.</p>
      <div className="portal-search-links">{portalSearchLinks(role, location || preferenceItems(preferences.targetLocations)[0] || "").map(portal =>
        <a key={portal.id} className="button secondary compact" href={portal.url} target="_blank" rel="noreferrer">Open {portal.name} <ArrowUpRight size={14} /></a>
      )}</div>
    </div>
        </details>
      </aside>
    </div>
  </div>;
}
