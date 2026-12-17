import { createHash } from "node:crypto";
import * as cheerio from "cheerio";

export interface ScrapedJobDetails {
  url: string;
  sourceId: string;
  title: string;
  company: string;
  location: string;
  description: string;
  scrapedOk: boolean;
  scrapeNote?: string;
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "::1" ||
    host === "0.0.0.0"
  ) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) {
    return true;
  }
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (/^(fc|fd)[0-9a-f]{2}:/i.test(host) || /^fe80:/i.test(host)) {
    return true;
  }
  return false;
}

export function validateJobUrl(raw: string): URL | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    if (!url.hostname || !url.hostname.includes(".")) return null;
    if (isPrivateHost(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

export function jobSourceId(url: string): string {
  return createHash("sha256").update(url).digest("hex");
}

function cleanText(input: string): string {
  return input
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function htmlToReadableText(html: string): string {
  if (!html) return "";
  const $ = cheerio.load(html);
  $("script, style, noscript, svg").remove();
  $("br").replaceWith("\n");
  $("li").each((_, el) => {
    $(el).prepend("\n• ");
  });
  $("p, div, h1, h2, h3, h4, h5, h6, tr, section, article").each((_, el) => {
    $(el).append("\n");
  });
  return cleanText($.text());
}

function findJobPostingJsonLd(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findJobPostingJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  const record = node as Record<string, unknown>;
  const type = record["@type"];
  if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) {
    return record;
  }
  if (Array.isArray(record["@graph"])) {
    return findJobPostingJsonLd(record["@graph"]);
  }
  return null;
}

function extractLocationFromJsonLd(loc: unknown): string {
  if (!loc) return "";
  if (typeof loc === "string") return cleanText(loc);
  if (Array.isArray(loc)) {
    return loc.map(extractLocationFromJsonLd).filter(Boolean).join(", ");
  }
  if (typeof loc === "object") {
    const obj = loc as Record<string, unknown>;
    if (obj.address && typeof obj.address === "object") {
      const addr = obj.address as Record<string, unknown>;
      return [addr.addressLocality, addr.addressRegion, addr.addressCountry]
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .join(", ");
    }
    if (typeof obj.name === "string") return cleanText(obj.name);
  }
  return "";
}

function fallbackCompanyFromHost(hostname: string): string {
  const parts = hostname.replace(/^www\./i, "").split(".");
  if (parts.length >= 2) {
    const base = parts[parts.length - 2];
    return base.charAt(0).toUpperCase() + base.slice(1);
  }
  return hostname;
}

export function parseJobHtml(url: string, html: string): Omit<ScrapedJobDetails, "url" | "sourceId" | "scrapedOk" | "scrapeNote"> {
  const $ = cheerio.load(html);
  let title = "";
  let company = "";
  let location = "";
  let description = "";

  // 1. JSON-LD JobPosting
  $('script[type="application/ld+json"]').each((_, el) => {
    if (title && description) return;
    const raw = $(el).html();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const posting = findJobPostingJsonLd(parsed);
      if (!posting) return;
      if (!title && typeof posting.title === "string") title = cleanText(posting.title);
      if (!company && posting.hiringOrganization && typeof posting.hiringOrganization === "object") {
        const org = posting.hiringOrganization as Record<string, unknown>;
        if (typeof org.name === "string") company = cleanText(org.name);
      }
      if (!location) {
        location = extractLocationFromJsonLd(posting.jobLocation);
        if (!location && posting.jobLocationType === "TELECOMMUTE") location = "Remote";
      }
      if (!description && typeof posting.description === "string") {
        description = htmlToReadableText(posting.description);
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  // 2. Meta tags / OpenGraph / Heading fallbacks
  const ogTitle = $('meta[property="og:title"]').attr("content") || $('meta[name="twitter:title"]').attr("content") || "";
  const ogSite = $('meta[property="og:site_name"]').attr("content") || "";
  const h1 = $("h1").first().text();
  const pageTitle = $("title").first().text();

  if (!title) {
    title = cleanText(h1 || ogTitle || pageTitle).slice(0, 200);
  }
  if (!company) {
    company = cleanText(ogSite).slice(0, 140);
  }
  if (!company) {
    try {
      company = fallbackCompanyFromHost(new URL(url).hostname);
    } catch {
      company = "Company";
    }
  }

  // 3. Description fallback from common job description containers or <main>
  if (!description || description.length < 120) {
    const selectors = [
      '[data-testid*="job-description"]',
      '[id*="job-description"]',
      '[class*="job-description"]',
      '[class*="description__text"]',
      '[class*="show-more-less-html"]',
      "main",
      "article",
    ];
    for (const sel of selectors) {
      const el = $(sel).first();
      if (el.length) {
        const candidate = htmlToReadableText(el.html() || "");
        if (candidate.length > description.length) {
          description = candidate;
        }
        if (description.length >= 250) break;
      }
    }
  }

  if (!description) {
    const metaDesc = $('meta[property="og:description"]').attr("content") || $('meta[name="description"]').attr("content") || "";
    description = cleanText(metaDesc);
  }

  return {
    title: (title || "Untitled Role").slice(0, 300),
    company: (company || "Unknown Company").slice(0, 200),
    location: location.slice(0, 160),
    description: description.slice(0, 25000),
  };
}

export async function scrapeJobFromUrl(rawUrl: string): Promise<ScrapedJobDetails | null> {
  const parsed = validateJobUrl(rawUrl);
  if (!parsed) return null;
  const canonicalUrl = parsed.toString();
  const sourceId = jobSourceId(canonicalUrl);

  try {
    const response = await fetch(canonicalUrl, {
      method: "GET",
      redirect: process.env.VERCEL ? "error" : "follow",
      signal: AbortSignal.timeout(12000),
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    if (!response.ok) {
      return {
        url: canonicalUrl,
        sourceId,
        title: "Untitled Role",
        company: fallbackCompanyFromHost(parsed.hostname),
        location: "",
        description: "",
        scrapedOk: false,
        scrapeNote: `Page returned HTTP ${response.status}. You can still paste or edit the job details manually below.`,
      };
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      return {
        url: canonicalUrl,
        sourceId,
        title: "Untitled Role",
        company: fallbackCompanyFromHost(parsed.hostname),
        location: "",
        description: "",
        scrapedOk: false,
        scrapeNote: "The URL did not return an HTML page. Paste or edit the job details manually.",
      };
    }
    const html = (await response.text()).slice(0, 2_000_000);
    const extracted = parseJobHtml(canonicalUrl, html);
    const hasUsefulContent = extracted.description.length >= 60;
    return {
      url: canonicalUrl,
      sourceId,
      ...extracted,
      scrapedOk: hasUsefulContent,
      scrapeNote: hasUsefulContent
        ? undefined
        : "Limited details were extracted (the site may require JavaScript or sign-in). Review and paste the full job description if needed.",
    };
  } catch {
    return {
      url: canonicalUrl,
      sourceId,
      title: "Untitled Role",
      company: fallbackCompanyFromHost(parsed.hostname),
      location: "",
      description: "",
      scrapedOk: false,
      scrapeNote: "Could not fetch the job page automatically. You can paste the job details manually below.",
    };
  }
}
