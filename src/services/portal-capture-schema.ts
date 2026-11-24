import { z } from "zod";

export function portalPosting(value: string): { portal: string; url: string } | null {
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname;
  const isHost = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  let portal: string;
  if (isHost("linkedin.com")) {
    const id = url.pathname.match(/^\/jobs\/view\/(?:[^/]+-)?(\d{1,20})\/?$/)?.[1];
    if (!id) return null;
    return { portal: "LinkedIn", url: `https://www.linkedin.com/jobs/view/${id}/` };
  }
  if (isHost("naukri.com")) {
    if (!/^\/job-listings-[^/]+-\d{6,}\/?$/i.test(url.pathname)) return null;
    portal = "Naukri";
  } else if (isHost("foundit.in")) {
    if (!/^\/(?:job|job-detail)\/[^/]+\/?$/i.test(url.pathname)) return null;
    portal = "Foundit";
  } else if (isHost("monster.com")) {
    if (!/^\/(?:job|job-openings)\/[^/]+\/?$/i.test(url.pathname)) return null;
    portal = "Monster Jobs";
  } else return null;
  url.search = ""; url.hash = "";
  return { portal, url: url.href };
}

export const portalCaptureSchema = z.array(z.object({
  title: z.string().trim().min(3).max(200), company: z.string().trim().max(200),
  location: z.string().trim().min(1).max(200), description: z.string().trim().max(2000).default(""),
  url: z.string().max(2000).refine(value => portalPosting(value) !== null, "Choose a direct posting on LinkedIn, Naukri, Monster or Foundit."),
})).min(1).max(20);
export type PortalCapture = z.infer<typeof portalCaptureSchema>[number];

export function canonicalCaptures(rows: PortalCapture[]) {
  return [...new Map(rows.map(row => {
    const posting = portalPosting(row.url)!;
    return [posting.url, { ...row, ...posting }];
  })).values()];
}
