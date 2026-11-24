import { z } from "zod";

const listing = z.object({
  id: z.union([z.string(), z.number().int().safe()]).transform(String),
  title: z.string().trim().min(1).max(500),
  company: z.string().trim().min(1).max(300),
  location: z.string().nullish(),
  job_description: z.string().nullish(),
  job_title: z.string().nullish(),
  role_and_responsibility: z.string().nullish(),
  education_and_skills: z.string().nullish(),
  experience: z.string().nullish(),
  apply_link: z.string().url(),
});

export function indianApiConfigured() {
  return Boolean(process.env.INDIANAPI_JOBS_KEY?.trim());
}

export function normalizeIndianApiListings(payload: unknown) {
  const rows = z.array(z.unknown()).max(1000).parse(payload);
  const jobs = new Map<string, {
    id: string; title: string; company: string; location: string; url: string;
    description: string; minimumYears: number | null;
  }>();
  for (const row of rows) {
    const parsed = listing.safeParse(row);
    if (!parsed.success) continue;
    const job = parsed.data;
    const url = URL.parse(job.apply_link);
    if (!url || url.protocol !== "https:" || url.username || url.password || url.port) continue;
    const experience = job.experience?.trim() ?? "";
    // Only interpret an explicit years range or a fresher label, never bare numbers.
    const years = experience.match(/^(\d{1,2})(?:\s*[-–]\s*\d{1,2})?\s*\+?\s*(?:years?|yrs?)\b/i);
    jobs.set(url.href, {
      id: job.id, title: job.title, company: job.company,
      location: job.location?.trim() || "Location unspecified", url: url.href,
      description: [job.job_description, job.role_and_responsibility, job.education_and_skills,
        experience ? `Experience: ${experience}` : ""].filter(Boolean).join("\n").slice(0, 30000),
      minimumYears: years ? Number(years[1]) : /^freshers?$/i.test(experience) ? 0 : null,
    });
  }
  if (rows.length && !jobs.size) throw new Error("Unsupported listing format");
  return { jobs: [...jobs.values()], scanned: rows.length };
}

export function filterIndianApiJobs<T extends { title: string; description: string }>(jobs: T[], role: string, skills: string) {
  const words = (text: string) => text.toLowerCase().match(/[a-z0-9+#]+/g) ?? [];
  const stop = new Set(["senior", "junior", "lead", "staff", "principal", "and", "with", "the"]);
  const terms = words(role).filter(word => !stop.has(word));
  const skillPhrases = skills.split(/[,;|\n]/).map(skill => words(skill).join(" ")).filter(skill => skill.length >= 2);
  return jobs.filter(job => {
    const title = new Set(words(job.title));
    if (terms.some(term => title.has(term))) return true;
    const text = ` ${words(job.description).join(" ")} `;
    return skillPhrases.filter(skill => text.includes(` ${skill} `)).length >= 2;
  });
}

export async function searchIndianApiJobs(role: string, skills: string) {
  const key = process.env.INDIANAPI_JOBS_KEY?.trim();
  if (!key) return { provider: "IndianAPI", configured: false, status: "Provider key not configured", jobs: [] };
  try {
    // Only limit is confirmed in the provider docs. Filter the bounded batch locally.
    const response = await fetch("https://jobs.indianapi.in/jobs?limit=100", {
      headers: { "x-api-key": key, Accept: "application/json" },
      next: { revalidate: 900 }, redirect: "error", signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const status = [401, 403].includes(response.status) ? "Provider rejected access; check key and subscription" :
        response.status === 429 ? "Provider request limit reached" : "Provider temporarily unavailable";
      return { provider: "IndianAPI", configured: true, status, jobs: [] };
    }
    const { jobs, scanned } = normalizeIndianApiListings(await response.json());
    const matches = filterIndianApiJobs(jobs, role, skills);
    return { provider: "IndianAPI", configured: true,
      status: `${matches.length} relevant listings from ${scanned} fetched; limited feed sample, not a complete portal search`, jobs: matches };
  } catch {
    return { provider: "IndianAPI", configured: true, status: "Provider unavailable or returned an unsupported response", jobs: [] };
  }
}
