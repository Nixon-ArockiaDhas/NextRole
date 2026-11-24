import { loadPortalCaptures } from "../services/portal-captures";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import path from "node:path";
import { z } from "zod";

const outputSchema = z.object({
  jobs: z.array(z.object({
    postedAt: z.string().datetime({ offset: true }).nullable().optional().default(null),
    discovery: z.enum(["direct", "google", "browser"]).default("direct"), searchSnippet: z.string().max(1200).default(""), discoveryUrl: z.string().url().optional(),
    id: z.string().max(100), title: z.string().max(300), company: z.string().max(200),
    location: z.string().max(200), url: z.url({ protocol: /^https$/ }), description: z.string().max(18000),
    source: z.string().max(100), minimumYears: z.number().min(0).max(99).nullable(),
    matchingSkills: z.array(z.string().max(60)).max(100), score: z.number(),
  })).max(100),
  sources: z.array(z.object({ source: z.string().max(100), status: z.string().max(300), scanned: z.number(), matched: z.number() })).max(30),
  totalMatched: z.number(),
});
type SearchProfile = { role: string; location: string; skills: string; years: number | null; portal?: "local" | "all" | "linkedin" | "indeed" | "naukri" | "monster" | "foundit" };
type PythonResult = { status: string; jobs: (z.infer<typeof outputSchema>["jobs"][number] & {
  portal: string; excerpt: string; remote: boolean; visa: string; salary: { currency: string; minimum: number; maximum: number } | null;
})[]; sources: z.infer<typeof outputSchema>["sources"] };
const cache = new Map<string, { until: number; result: Promise<PythonResult> }>();

export async function searchPythonJobs(profile: SearchProfile, reserve: () => Promise<boolean>, userId?: string): Promise<PythonResult> {
  const empty = (status: string): PythonResult => ({ status, jobs: [], sources: [] });
  if (process.env.PYTHON_JOB_SEARCH_ENABLED === "false") return empty("Python search is disabled");
  const captures = userId ? await loadPortalCaptures(userId) : [];
  const input = { capturedJobs: captures, role: profile.role.slice(0, 150), location: profile.location.slice(0, 100), skills: profile.skills.slice(0, 2000), years: profile.years, portal: profile.portal || "local" };
  const key = createHash("sha256").update("apify-three-v1:" + JSON.stringify(input)).digest("hex");
  const saved = cache.get(key);
  if (saved && saved.until > Date.now()) return saved.result;
  async function run(): Promise<PythonResult> {
    if (!(await reserve().catch(() => false))) return empty("Python search limit reached; try again later");
    try {
      const raw = await new Promise<string>((resolve, reject) => {
        const child = execFile(process.env.PYTHON_EXECUTABLE || "python3", [path.join(process.cwd(), "scripts", "job_scraper.py")], {
          encoding: "utf8", timeout: 120000, maxBuffer: 8 * 1024 * 1024,
          env: { NODE_ENV: process.env.NODE_ENV || "development", PATH: process.env.PATH, LANG: process.env.LANG || "en_US.UTF-8", PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1", HOME: process.env.HOME, PYTHON_JOB_BROWSER_ENABLED: process.env.PYTHON_JOB_BROWSER_ENABLED || "false", APIFY_JOBS_ENABLED: process.env.APIFY_JOBS_ENABLED, APIFY_JOBS_MAX_CHARGE_USD: process.env.APIFY_JOBS_MAX_CHARGE_USD, APIFY_LINKEDIN_ENABLED: process.env.APIFY_LINKEDIN_ENABLED, APIFY_API_TOKEN: process.env.APIFY_API_TOKEN, APIFY_LINKEDIN_MAX_CHARGE_USD: process.env.APIFY_LINKEDIN_MAX_CHARGE_USD, PYTHON_BROWSER_EXECUTABLE: process.env.PYTHON_BROWSER_EXECUTABLE },
        }, (error, stdout) => error ? reject(error) : resolve(stdout));
        child.stdin?.on("error", () => { /* Child startup/exit is handled by the callback. */ });
        child.stdin?.end(JSON.stringify(input));
      });
      const output = outputSchema.parse(JSON.parse(raw));
      const jobs = output.jobs.map(job => ({ ...job, portal: `${job.source} · Python`, excerpt: job.description.slice(0, 190),
        remote: /\bremote\b/i.test(job.location) || /\b(?:fully remote|remote (?:role|position)|work from anywhere)\b/i.test(job.description), visa: "unknown", salary: null }));
      return { status: `${jobs.length} relevant listings from ${output.sources.length} public sources; ranked against your profile`, jobs, sources: output.sources };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      return empty(code === "ENOENT" ? "Python is not installed; configure PYTHON_EXECUTABLE" : "Python search failed or timed out; check the Python setup and retry");
    }
  }
  if (cache.size >= 50) cache.delete(cache.keys().next().value!);
  const result = run();
  cache.set(key, { until: Date.now() + (process.env.APIFY_JOBS_ENABLED === "true" ? 10000 : 15 * 60 * 1000), result });
  return result;
}
