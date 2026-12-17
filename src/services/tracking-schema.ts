import { z } from "zod";
export const trackingStatuses = ["Opened", "Applied", "In interview", "Interview closed", "HR discussion", "Offer", "Accepted", "Rejected", "Withdrawn", "Closed"] as const;
export const trackingId = z.string().regex(/^(?:\d{1,20}|[a-f0-9]{64})$/);
export const trackedJobInput = z.object({
  title: z.string().trim().min(1).max(300), company: z.string().trim().min(1).max(200),
  url: z.string().url().max(2048).refine(value => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      ["linkedin.com", "naukri.com", "indeed.com", "monster.com", "foundit.in", "uxhack.co", "smartrecruiters.com"].some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  }),
});
export const trackingUpdate = z.object({ sourceId: trackingId, status: z.enum(trackingStatuses), interviewLevel: z.string().trim().max(80).default("") }).refine(value => value.status !== "In interview" || value.interviewLevel.length > 0, { message: "Enter the interview round or level." });
