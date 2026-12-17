import type { Profile } from "./resumes";

export type FitJob = {
  title: string; company: string; location: string; description: string;
  minimumYears: number | null; remote: boolean;
  salary: { currency: string; minimum: number; maximum: number } | null;
};
export type FitAssessment = {
  priority: "Review first" | "Worth exploring" | "Lower priority" | "Needs details";
  rank: number; roleMatch: boolean; matchedSkills: string[]; strengths: string[]; gaps: string[]; unknowns: string[];
};

export const preferenceItems = (value = "") => value.split(/[,;|\n]/).map(item => item.trim()).filter(Boolean);
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").trim();
const contains = (text: string, phrase: string) => (` ${normalize(text).replace(/\.(?=\s|$)/g, "")} `).includes(` ${normalize(phrase)} `);
const families = [
  { pattern: /\b(?:ui|ux|product|interaction|visual)\b.*\bdesign(?:er)?\b|\bdesign(?:er)?\b.*\b(?:ui|ux|product)\b/i, name: "design" },
  { pattern: /\b(?:front\s*end|full\s*stack|software|web|react)\b.*\b(?:engineer|developer)\b/i, name: "development" },
];
const roleWords = (text: string) => normalize(text).split(" ").filter(word => word.length > 2 && !["senior", "junior", "lead", "staff", "principal", "and", "with"].includes(word));

export function defaultSearchRole(profile: Profile): string {
  return preferenceItems(profile.targetTitles)[0] || (profile.title ?? "").split(/[|;]/)[0].trim();
}

// Prefer explicit relevant experience; use a stated summary total only as a fallback.
export function profileExperienceYears(profile: Profile): number | null {
  for (const value of [profile.relevantExperience, profile.experience]) {
    const match = value?.trim().match(/^(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?)?$/i);
    if (match && Number(match[1]) <= 99) return Number(match[1]);
  }
  const summary = profile.summary || "";
  const stated = summary.match(/\b(?:over|more than|about|approximately)?\s*(\d{1,2}(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)\s*\+?\s+years?\s+of\s+(?:professional\s+)?(?:experience|product|design|ui|ux|work)/i);
  if (!stated) return null;
  const numbers: Record<string, number> = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10 };
  return numbers[stated[1].toLowerCase()] ?? Number(stated[1]);
}

// A transparent triage aid, not an interview probability or a claim of eligibility.
export function assessJobFit(job: FitJob, profile: Profile, targetRole: string, years: number | null): FitAssessment {
  const strengths: string[] = [], gaps: string[] = [], unknowns: string[] = [];
  const title = normalize(job.title), target = normalize(targetRole);
  const desiredFamilies = families.filter(family => family.pattern.test(target));
  const actualFamilies = families.filter(family => family.pattern.test(title));
  const familyMismatch = desiredFamilies.length > 0 && actualFamilies.length > 0 && !desiredFamilies.some(a => actualFamilies.some(b => a.name === b.name));
  const seniorityMismatch = /\b(?:senior|lead|staff|principal)\b/i.test(targetRole) && /\b(?:freshers?|junior|intern(?:ship)?|entry[ -]level|graduate trainee)\b/i.test(job.title);
  if (seniorityMismatch) gaps.push("The posting targets an entry-level role rather than your chosen seniority.");
  const unrelatedDesign = /\b(?:graphic|interior|industrial|fashion|mechanical|civil|mep|electrical|architectural)\b/i.test(job.title) && !/\b(?:ui|ux|user experience|product design|interaction)\b/i.test(job.title);
  const roleMatch = !unrelatedDesign && !familyMismatch && (desiredFamilies.some(a => actualFamilies.some(b => a.name === b.name)) || roleWords(target).filter(word => contains(title, word)).length >= Math.min(2, roleWords(target).length || 2));
  if (roleMatch) strengths.push(`Title aligns with your search for ${targetRole}.`);
  else gaps.push(familyMismatch ? "This title targets a different discipline from your chosen role." : "The title is not a close match to your chosen role.");

  const skills = preferenceItems(profile.technicalSkills).filter(skill => skill.length >= 2 && skill.length <= 60);
  const matched = skills.filter(skill => contains(job.description, skill));
  if (matched.length) strengths.push(`Resume skills mentioned: ${matched.slice(0, 5).join(", ")}.`);
  if (!skills.length) unknowns.push("Add structured skills to your profile to compare skills.");
  if (!job.description.trim()) unknowns.push("No job description supplied; skills and requirements are unverified.");
  else if (skills.length && !matched.length) gaps.push("No explicit overlap found with your listed skills; review the requirements.");

  const juniorRange = [...job.description.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s+years?\s+(?:of\s+)?experience/gi)].some(match => Number(match[2]) <= 2);
  const belowExperience = years !== null && years >= 5 && juniorRange && !/\b(?:senior|lead|staff|principal)\b/i.test(job.title);
  if (belowExperience) gaps.push("The stated experience range targets an earlier career level.");
  const experienceGap = years !== null && job.minimumYears !== null && years < job.minimumYears;
  if (experienceGap) gaps.push(`Posting lists ${job.minimumYears}+ years; you provided ${years}.`);
  else if (years !== null && job.minimumYears !== null) strengths.push(`Your ${years} years meet the listed ${job.minimumYears}+ years threshold.`);
  else unknowns.push(job.minimumYears === null ? "Experience requirement not supplied." : "Add your years of experience to compare the requirement.");

  const preferredLocations = preferenceItems(profile.targetLocations);
  const locationMatch = preferredLocations.some(place => contains(job.location, place));
  if (preferredLocations.length && locationMatch) strengths.push("Location matches a saved preference.");
  else if (preferredLocations.length) unknowns.push("Location differs from your preferences; confirm relocation or remote eligibility.");
  if (job.remote || /\bremote\b/i.test(job.location)) unknowns.push("Remote work may have country restrictions; verify eligibility.");
  const mode = normalize(profile.workMode ?? "");
  const remoteUnconfirmed = mode === "remote" && !job.remote && !/\bremote\b/i.test(job.location);
  if (remoteUnconfirmed) unknowns.push("Your remote preference is not confirmed by this listing.");
  unknowns.push(job.salary ? `Listed annual pay: ${job.salary.currency} ${job.salary.minimum.toLocaleString("en-IN")}–${job.salary.maximum.toLocaleString("en-IN")}${profile.salary ? `; compare with your expectation: ${profile.salary}` : ""}.` : "Salary not supplied; compensation fit is unknown.");
  unknowns.push(profile.notice ? `Your notice period: ${profile.notice}. Confirm the employer's joining timeline.` : "Add your notice period; the employer's joining timeline is unverified.");

  const priority = !roleMatch || experienceGap || seniorityMismatch || belowExperience ? "Lower priority" : !job.description.trim() ? "Needs details" : matched.length >= 2 && years !== null && job.minimumYears !== null && (!preferredLocations.length || locationMatch) && !remoteUnconfirmed ? "Review first" : "Worth exploring";
  const rank = ({ "Review first": 300, "Worth exploring": 200, "Needs details": 100, "Lower priority": 0 }[priority]) + Math.min(matched.length, 10) + (locationMatch ? 15 : 0);
  return { priority, rank, roleMatch, matchedSkills: matched, strengths, gaps, unknowns };
}
