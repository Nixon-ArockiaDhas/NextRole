import { createHash } from "node:crypto";
import { load } from "cheerio";

export type ScrapeTarget = { id: string; name: string; url: string };
export type ScrapedJob = { id: string; title: string; company: string; location: string; url: string; description: string };
type ScrapeResult = { portal: string; configured: boolean; status: string; jobs: ScrapedJob[] };
const domains: Record<string, string[]> = {
  naukri: ["naukri.com"], indeed: ["indeed.com", "indeed.co.in"],
  glassdoor: ["glassdoor.co.in", "glassdoor.com"], monster: ["monster.com"], foundit: ["foundit.in"],
};
const onDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
export const scrapestackConfigured = () => Boolean(process.env.SCRAPESTACK_ACCESS_KEY?.trim());

function safeUrl(value: string, target: ScrapeTarget) {
  const url = URL.parse(value, target.url);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port || !domains[target.id]?.some(domain => onDomain(url.hostname, domain))) return null;
  return url;
}
function postingUrl(value: string, target: ScrapeTarget) {
  const url = safeUrl(value, target);
  if (!url) return null;
  const path = url.pathname;
  const valid = target.id === "naukri" ? /^\/job-listings-[^/]+-\d{6,}\/?$/i.test(path) :
    target.id === "indeed" ? /^\/(viewjob|rc\/clk|pagead\/clk)\/?$/.test(path) && /^[\w-]{1,100}$/.test(url.searchParams.get("jk") ?? "") :
    target.id === "glassdoor" ? /^\/(job-listing\/[^/]+|partner\/jobListing\.htm)\/?$/i.test(path) && /^\d+$/.test(url.searchParams.get("jl") ?? url.searchParams.get("jobListingId") ?? "") :
    target.id === "foundit" ? /^\/(job|job-detail)\/[^/]+\/?$/i.test(path) :
    /^\/(job-openings|job)\/[^/]+\/?$/i.test(path);
  if (!valid) return null;
  const keep = new URLSearchParams();
  for (const name of ["jk", "jl", "jobListingId"]) if (url.searchParams.has(name)) keep.set(name, url.searchParams.get(name)!);
  url.search = keep.toString(); url.hash = "";
  if (target.id === "indeed") url.pathname = "/viewjob";
  return url.href;
}

export function parseScrapedJobs(html: string, target: ScrapeTarget): { jobs: ScrapedJob[]; status: string } {
  if (!safeUrl(target.url, target)) throw new Error("Unsupported search target");
  const $ = load(html);
  const pageTitle = $("title").text();
  if (/access denied|just a moment|verify (?:you are|your identity)|captcha|security check/i.test(pageTitle)
    || $("#challenge-form, #captcha, .g-recaptcha, iframe[src*='captcha']").length) {
    return { jobs: [], status: "Portal returned an access challenge; no listings imported" };
  }
  const jobs = new Map<string, ScrapedJob>();
  const text = (value: unknown) => typeof value === "string" ? load(value).text().replace(/\s+/g, " ").trim() : "";
  function add(title: unknown, company: unknown, location: unknown, href: unknown, description: unknown) {
    if (jobs.size >= 50 || typeof href !== "string") return;
    const url = postingUrl(href, target), name = text(title).slice(0, 200);
    if (!url || name.length < 3 || /^(apply|view job|see details|learn more)$/i.test(name)) return;
    const existing = jobs.get(url);
    const detail = text(description).slice(0, 18000);
    jobs.set(url, { id: createHash("sha256").update(url).digest("hex").slice(0, 24), title: name,
      company: text(company).slice(0, 200) || existing?.company || "Company unspecified",
      location: text(location).slice(0, 200) || existing?.location || "Location unspecified", url,
      description: detail || existing?.description || "" });
  }
  // Schema.org JobPosting records can appear in arrays, graphs and item lists.
  function walk(value: unknown, depth = 0) {
    if (depth > 12 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.slice(0, 500).forEach(item => walk(item, depth + 1)); return; }
    const node = value as Record<string, unknown>;
    const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
    if (types.includes("JobPosting")) {
      const employer = node.hiringOrganization as { name?: string } | undefined;
      const locations = (Array.isArray(node.jobLocation) ? node.jobLocation : [node.jobLocation]) as ({ address?: Record<string, unknown> } | undefined)[];
      const place = locations.map(item => item?.address).filter(Boolean).map(address => [address?.addressLocality, address?.addressRegion, address?.addressCountry].filter(item => typeof item === "string").join(", ")).filter(Boolean).join(" · ");
      const remote = node.jobLocationType === "TELECOMMUTE" ? "Remote" : "";
      add(node.title, employer?.name, [place, remote].filter(Boolean).join(" · "), node.url ?? node["@id"], node.description);
    }
    Object.values(node).forEach(item => walk(item, depth + 1));
  }
  $("script[type='application/ld+json']").slice(0, 30).each((_, element) => {
    try { walk(JSON.parse($(element).text())); } catch { /* Ignore malformed structured data. */ }
  });
  const cards = target.id === "naukri" ? ".srp-jobtuple-wrapper, .jobTuple, article.jobTuple" :
    target.id === "indeed" ? ".job_seen_beacon, .resultContent, .jobsearch-SerpJobCard" :
    target.id === "glassdoor" ? "[data-test='jobListing'], [data-test='jobListingItem']" :
    target.id === "foundit" ? ".srpResultCardContainer, .card-apply-content, .job-tittle" :
    "[data-testid='JobCard'], .job-card, .job-search-card";
  $(cards).slice(0, 100).each((_, element) => {
    const card = $(element);
    const link = card.find("a.title, h2 a, a[data-jk], a[data-test='job-link'], a[data-testid='job-title'], a[href*='job-listings-'], a[href*='/job/'], a[href*='/job-openings/']").first();
    const company = card.find(".comp-name, .companyName, [data-testid='company-name'], [data-test='employer-name'], .company-name").first().text();
    const location = card.find(".locWdth, .companyLocation, [data-testid='text-location'], [data-test='emp-location'], .job-location").first().text();
    // A short search-card excerpt is not a full requirements description.
    add(link.text(), company, location, link.attr("href"), "");
  });
  return { jobs: [...jobs.values()], status: jobs.size ? `${jobs.size} listings extracted; search-card requirements may be incomplete` : "No readable job listings; page may require JavaScript, sign-in, or updated parsing" };
}

const cache = new Map<string, { expires: number; result: Promise<ScrapeResult> }>();
export async function scrapeJobSearch(target: ScrapeTarget, reserve: () => Promise<boolean> = async () => true): Promise<ScrapeResult> {
  const key = process.env.SCRAPESTACK_ACCESS_KEY?.trim();
  const result = (status: string, jobs: ScrapedJob[] = []): ScrapeResult => ({ portal: target.id, configured: Boolean(key), status, jobs });
  if (!key) return result("Scrapestack key not configured");
  if (!safeUrl(target.url, target)) return result("Unsupported search target");
  const cacheKey = createHash("sha256").update(key + target.url).digest("hex");
  const saved = cache.get(cacheKey);
  if (saved && saved.expires > Date.now()) return saved.result;
  async function request(): Promise<ScrapeResult> {
    if (!(await reserve().catch(() => false))) return result("Scraper search limit reached; try again later");
    const endpoint = new URL("https://api.scrapestack.com/scrape");
    endpoint.searchParams.set("access_key", key!); endpoint.searchParams.set("url", target.url);
    try {
      const response = await fetch(endpoint, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(25000) });
      const body = await response.text();
      if (body.length > 5_000_000) return result("Scraped page exceeds the supported size");
      let payload: { success?: boolean; error?: { code?: number; type?: string } } | undefined;
      try { payload = JSON.parse(body); } catch { /* Successful scrapes return HTML. */ }
      if (payload?.error || payload?.success === false) {
        const type = payload?.error?.type ?? "";
        const status = payload?.error?.code === 101 || /access_key/.test(type) ? "Scrapestack rejected the key; update server configuration" :
          payload?.error?.code === 104 || /usage_limit/.test(type) ? "Scrapestack quota exhausted" :
          /function_access|https_access|inactive_user/.test(type) ? "Scrapestack account or plan does not allow this request" : "Scrapestack could not retrieve this page";
        return result(status);
      }
      if (!response.ok) return result(`Scrapestack request failed (HTTP ${response.status})`);
      if (payload || !/<(?:!doctype|html|head|body|script|div|article)\b/i.test(body)) return result("Scrapestack returned an unsupported response");
      const parsed = parseScrapedJobs(body, target);
      return result(parsed.status, parsed.jobs);
    } catch { return result("Scrapestack request timed out or is unavailable"); }
  }
  if (cache.size >= 100) cache.delete(cache.keys().next().value!);
  const pending = request();
  cache.set(cacheKey, { expires: Date.now() + 15 * 60 * 1000, result: pending });
  return pending;
}
