import {regionLocation,searchScope,type SearchScope} from './job-regions';
import {matchesSearchLocation} from './search-location';
import {atsMatch,jobMetadata} from "./ats-match";
import {createHash} from "node:crypto";
import {semanticScores} from "./ai/semantic";
import {
  type BoardCache,
  searchEmployerJobs,
  postingDetails,
} from "@/connectors/greenhouse-jobs";
import { searchLeverJobs } from "@/connectors/lever-jobs";
import { searchAdditionalSources } from "@/connectors/additional-job-sources";
import { database } from "@/services/database";
import { loadPortalCaptures } from "@/services/portal-captures";
import {
  assessJobFit,
  defaultSearchRole,
  preferenceItems,
  profileExperienceYears,
} from "@/services/job-fit";
import { letterOverlap, listingKey } from "@/services/job-inbox";
import { validateJobUrl } from "@/services/job-url-scraper";
import type { MasterResume, Profile } from "@/services/resumes";
export async function discoverMatches(userId: string, scheduled?: BoardCache, requested:SearchScope={}) {
  const { db } = await database();
  const [resume, prefs, letter, tracked, imports] = await Promise.all([
    db
      .collection<MasterResume>("masterResumes")
      .findOne(
        { userId, text: { $type: "string", $ne: "" } },
        { sort: { uploadedAt: -1 }, projection: { name: 1, extracted: 1, text: 1 } },
      ),
    db.collection<{ fields: Profile }>("userProfiles").findOne({ userId }),
    db.collection("letters").findOne({ userId }, {projection:{text:1}}),
    db
      .collection("applications")
      .find(
        { userId, removed: { $ne: true } },
        { projection: { url: 1, status: 1, sourceId: 1 } },
      )
      .toArray(),
    loadPortalCaptures(userId),
  ]);
  const profile: Profile = {
    ...resume?.extracted,
    ...Object.fromEntries(
      Object.entries(prefs?.fields ?? {}).filter(([, v]) => v?.trim()),
    ),
  };
  const scope=searchScope(requested);
  const roles = scope.query?[scope.query]:preferenceItems(profile.targetTitles);
  const requestedLocation=regionLocation(scope)||preferenceItems(profile.targetLocations)[0]||"";
  if (!roles.length && defaultSearchRole(profile))
    roles.push(defaultSearchRole(profile));
  const skills = [
    ...new Set([
      ...preferenceItems(resume?.extracted?.technicalSkills),
      ...preferenceItems(profile.technicalSkills),
    ]),
  ].join(", ");
  profile.technicalSkills = skills;
  if (!roles.length && !skills) return null;
  const role = roles.join(", ") || preferenceItems(skills)[0] || "";
  const years = profileExperienceYears(profile);
  const excluded = preferenceItems(profile.exclusions).map((s) =>
    s.toLowerCase(),
  );
  const [green, lever, other] = await Promise.all([
    searchEmployerJobs(role, skills, scheduled),
    searchLeverJobs(role, skills),
    searchAdditionalSources(
      roles[0] || role,
      requestedLocation,
      "",
      undefined,
      true,
    ),
  ]);
  const boards = [...green.boards, ...lever.boards, ...other.boards];
  const reports = [
    ...boards.map(
      (b) =>
        b.company +
        " · " +
        (b.matches === null ? "Unavailable" : b.matches + " candidates"),
    ),
    ...other.portalResults.map((p) => p.portal + " · " + p.status),
    imports.length + " browser imports",
  ];
  const listings = [
    ...green.jobs.map((job) => ({ ...job, portal: "Greenhouse" })),
    ...lever.jobs,
    ...other.jobs,
    ...imports.map(
      ({ title, company, location, url, description, portal }) => ({
        title,
        company,
        location,
        url,
        portal,
        ...postingDetails(description),
      }),
    ),
  ];
  const history = db.collection<StoredMatch>("discoveredJobs");
  const lastRun = await db.collection("searchRuns").findOne({ userId });
  const previous = scheduled
    ? []
    : await history
        .find({
          userId,
          expiresAt: { $gt: new Date() },
        })
        .sort({ seenAt: -1 })
        .toArray();
  const existing = new Map(
    tracked
      .filter((t) => t.url && validateJobUrl(t.url))
      .map((t) => [listingKey(t.url), t]),
  );
  const seen = new Map<string, Set<string>>();
  const live = new Set(listings.map((j) => listingKey(j.url)));
  const jobs = [...listings, ...previous.map((row) => row.job)]
    .flatMap((sourceJob) => {
      const job={...sourceJob,description:postingDetails(sourceJob.description).description};
      const url = validateJobUrl(job.url);
      if (
        url?.protocol !== "https:" ||
        excluded.some((x) =>
          (job.title + " " + job.company).toLowerCase().includes(x),
        )
      )
        return [];
      const key = listingKey(url.href);
      const sources = seen.get(key) ?? new Set<string>();
      sources.add(job.portal);
      if (seen.has(key)) return [];
      seen.set(key, sources);
      const fit = (roles.length ? roles : [role])
        .map((r) => assessJobFit(job, profile, r, years))
        .sort((a, b) => b.rank - a.rank)[0];
      const overlap = letterOverlap(letter?.text || "", job.description);
      if (!fit.roleMatch && fit.matchedSkills.length < 2) return [];
      const app = existing.get(key);
      return [
        {
          scheduledOnly: !live.has(key),
          title: job.title,
          company: job.company,
          location: job.location,
          url: url.href,
          description: job.description.slice(0, 18000),
          fit,
          ats: atsMatch(resume?.text?.trim() || (Object.keys(resume?.extracted || {}).length ? JSON.stringify(resume?.extracted) : ""), job.description),
          ...jobMetadata(job.description,job.location,job.salary,job.remote),
          minimumYears: job.minimumYears,
          postedAt: (job as {postedAt?:string;updatedAt?:string}).postedAt || (job as {updatedAt?:string}).updatedAt || null,
          dateLabel: (job as {postedAt?:string}).postedAt ? "Posted" : (job as {updatedAt?:string}).updatedAt ? "Updated" : "",
          overlap,
          sources,
          status: String(app?.status || ""),
          sourceId: String(app?.sourceId || ""),
          remote: job.remote || /remote/i.test(job.location),
        },
      ];
    })
    .sort(
      (a, b) => b.fit.rank + b.overlap.length - (a.fit.rank + a.overlap.length),
    );

  // Semantic similarity is a tie-breaker within an evidence-based priority group.
  const fingerprint=createHash("sha256").update(JSON.stringify([profile,process.env.AI_PROVIDER,process.env.AI_EMBEDDING_MODEL,process.env.OLLAMA_BASE_URL])).digest("hex");
  let scores = new Map<string,number>(!scheduled && lastRun?.semanticFingerprint===fingerprint ? lastRun.semanticScores || [] : []);
  if (process.env.AI_PROVIDER === "ollama" && process.env.OLLAMA_BASE_URL) {
    try {
      scores = await semanticScores(db,userId,JSON.stringify(profile),jobs.slice(0,20));
      reports.push("Ollama semantic ranking applied to "+scores.size+" shortlisted jobs.");
    } catch { reports.push("Semantic matching unavailable; using profile evidence."); }
  }
  if(scores.size) jobs.sort((a,b)=>a.fit.priority===b.fit.priority ?
    (scores.get(b.url) ?? -1)-(scores.get(a.url) ?? -1) : b.fit.rank-a.fit.rank);
  const matches = jobs.filter(job=>!regionLocation(scope)||matchesSearchLocation(job.location,regionLocation(scope))).map((j) => ({ ...j, sources: [...j.sources] }));
  const reachable =
    boards.some((b) => b.matches !== null) ||
    other.portalResults.some((p) => p.jobs.length);
  if (scheduled) {
    const seenAt = new Date();
    const expiresAt = new Date(seenAt.getTime() + 7 * 86400000);
    const matched = new Set(matches.map((j) => listingKey(j.url)));
    const records = listings.filter((j) => matched.has(listingKey(j.url)));
    if (records.length)
      await history.bulkWrite(
        records.map((j) => ({
          updateOne: {
            filter: { userId, key: listingKey(j.url), portal: j.portal },
            update: {
              $set: {
                seenAt,
                expiresAt,
                job: {
                  title: j.title,
                  company: j.company,
                  location: j.location,
                  url: j.url,
                  description: j.description.slice(0, 18000),
                  portal: j.portal,
                  postedAt: (j as {postedAt?:string}).postedAt,
                  updatedAt: (j as {updatedAt?:string}).updatedAt,
                  minimumYears: j.minimumYears,
                  remote: j.remote,
                  salary: j.salary,
                },
              },
            },
            upsert: true,
          },
        })),
      );
    await db
      .collection("searchRuns")
      .updateOne(
        { userId },
        { $set: { seenAt, reachable, count: matches.length, semanticFingerprint:fingerprint, semanticScores:[...scores] } },
        { upsert: true },
      );
  }
  return {
    jobs: matches,
    reports,
    reachable,
    context: [
      resume?.name || "Profile only",
      role,
      letter?.text ? "Cover letter included" : "No cover letter",
    ].join(" · "),
    lastRun: lastRun
      ? new Date(lastRun.seenAt).toISOString() +
        " · " +
        (lastRun.reachable ? lastRun.count + " matches" : "Sources unavailable")
      : "",
  };
}

type StoredMatch = {
  userId: string;
  key: string;
  portal: string;
  seenAt: Date;
  expiresAt: Date;
  job: import("./job-fit").FitJob & { url: string; portal: string };
};
