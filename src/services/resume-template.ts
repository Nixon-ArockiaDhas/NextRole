import type { Profile } from "./resumes";

export interface ResumeContactItem {
  kind: "phone" | "email" | "portfolio" | "linkedin" | "link" | "location";
  text: string;
  url?: string;
}

export interface ResumeExperienceItem {
  dates: string;
  role: string;
  company: string;
  bullets: string[];
}

export interface ResumeEducationItem {
  dates: string;
  degree: string;
  school: string;
}

export interface ResumeSkillGroup {
  category: string;
  items: string[];
}

export interface StructuredResume {
  name: string;
  designation: string;
  contacts: ResumeContactItem[];
  about: string;
  experience: ResumeExperienceItem[];
  education: ResumeEducationItem[];
  skillGroups: ResumeSkillGroup[];
  projects: ResumeExperienceItem[];
}

function stripMd(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/`(.+?)`/g, "$1")
    .replace(/\*\*/g, "")
    .trim();
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s|,)>\]]+/gi) || [];
  return [...new Set(matches.map((u) => u.replace(/[.,;]+$/, "")))];
}

function looksLikeContactLine(line: string): boolean {
  return /@|\+?\d{5,}|linkedin\.com|https?:\/\/|www\.|\.com\b|\.in\b|\.io\b|\.dev\b/i.test(line);
}

function parseRoleHeader(raw: string): { dates: string; title: string; org: string } {
  const clean = stripMd(raw.replace(/^#+\s*/, ""));
  let dates = "";
  let rest = clean;

  const parenDate = rest.match(/\(([^)]*(?:19|20)\d{2}[^)]*|[^)]*present[^)]*)\)\s*$/i);
  if (parenDate) {
    dates = parenDate[1].trim();
    rest = rest.slice(0, parenDate.index).trim();
  } else {
    const leadDate = rest.match(
      /^((?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}\s*[-–—]\s*(?:Present|Current|(?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}))\s*[|—–-]\s*(.+)$/i,
    );
    if (leadDate) {
      dates = leadDate[1].trim();
      rest = leadDate[2].trim();
    }
  }

  const parts = rest.split(/\s*(?:—|–|\||@|\bat\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  const title = parts[0] || rest;
  const org = parts.slice(1).join(" · ");
  return { dates, title, org };
}

export function parseResumeForTemplate(markdown: string, profile?: Profile): StructuredResume {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");

  let name = profile?.name?.trim() || "Candidate Name";
  let designation = "";
  const rawContactTokens: string[] = [];

  type SectionKey = "about" | "experience" | "education" | "skills" | "projects" | "ignore";
  let currentSection: SectionKey | "" = "";
  let headerStage: "start" | "afterName" | "done" = "start";

  const aboutLines: string[] = [];
  const experience: ResumeExperienceItem[] = [];
  const education: ResumeEducationItem[] = [];
  const projects: ResumeExperienceItem[] = [];
  const skillGroups: ResumeSkillGroup[] = [];

  let activeExp: ResumeExperienceItem | null = null;
  let activeProj: ResumeExperienceItem | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("# ") && headerStage === "start") {
      name = stripMd(line.slice(2)) || name;
      headerStage = "afterName";
      continue;
    }

    if (line.startsWith("## ")) {
      headerStage = "done";
      activeExp = null;
      activeProj = null;
      const heading = stripMd(line.slice(3)).toLowerCase();
      if (/about|summary|profile|objective/.test(heading)) currentSection = "about";
      else if (/experience|employment|career/.test(heading)) currentSection = "experience";
      else if (/education|academic/.test(heading)) currentSection = "education";
      else if (/skill|expertise|competenc|technolog|tool/.test(heading)) currentSection = "skills";
      else if (/project/.test(heading)) currentSection = "projects";
      else if (/award|achievement|reference|certification/.test(heading)) currentSection = "ignore";
      else currentSection = "ignore";
      continue;
    }

    if (headerStage === "afterName" && !line.startsWith("##")) {
      if (!looksLikeContactLine(line) && !designation) {
        designation = stripMd(line);
        continue;
      }
      rawContactTokens.push(
        ...line
          .split(/\s*[|•]\s*/)
          .map((t) => t.trim())
          .filter(Boolean),
      );
      continue;
    }

    if (currentSection === "about") {
      aboutLines.push(stripMd(line.replace(/^[-*•]\s+/, "")));
      continue;
    }

    if (currentSection === "experience") {
      if (line.startsWith("### ") || (!/^[-*•]\s+/.test(line) && !activeExp)) {
        const parsed = parseRoleHeader(line);
        activeExp = { dates: parsed.dates, role: parsed.title, company: parsed.org, bullets: [] };
        experience.push(activeExp);
      } else if (/^[-*•]\s+/.test(line)) {
        const bullet = stripMd(line.replace(/^[-*•]\s+/, ""));
        if (activeExp) activeExp.bullets.push(bullet);
      } else if (activeExp) {
        activeExp.bullets.push(stripMd(line));
      }
      continue;
    }

    if (currentSection === "projects") {
      if (line.startsWith("### ") || (!/^[-*•]\s+/.test(line) && !activeProj)) {
        const parsed = parseRoleHeader(line);
        activeProj = { dates: parsed.dates, role: parsed.title, company: parsed.org, bullets: [] };
        projects.push(activeProj);
      } else if (/^[-*•]\s+/.test(line)) {
        const bullet = stripMd(line.replace(/^[-*•]\s+/, ""));
        if (activeProj) activeProj.bullets.push(bullet);
      } else if (activeProj) {
        activeProj.bullets.push(stripMd(line));
      }
      continue;
    }

    if (currentSection === "education") {
      const clean = stripMd(line.replace(/^[-*•]\s+/, ""));
      const parsed = parseRoleHeader(clean);
      education.push({
        dates: parsed.dates,
        degree: parsed.title,
        school: parsed.org,
      });
      continue;
    }

    if (currentSection === "skills") {
      const withoutBullet = line.replace(/^[-*•]\s+/, "").trim();
      const colonIdx = withoutBullet.indexOf(":");
      let category = "Core Skills";
      let rawSkillList = withoutBullet;
      if (colonIdx > 0 && colonIdx < 42) {
        category = stripMd(withoutBullet.slice(0, colonIdx)) || "Core Skills";
        rawSkillList = withoutBullet.slice(colonIdx + 1);
      }
      const items = stripMd(rawSkillList)
        .split(/[,;|•]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.length < 60);
      if (items.length) {
        const existing = skillGroups.find((g) => g.category.toLowerCase() === category.toLowerCase());
        if (existing) {
          for (const item of items) {
            if (!existing.items.includes(item)) existing.items.push(item);
          }
        } else {
          skillGroups.push({ category, items: [...new Set(items)] });
        }
      }
    }
  }

  // Contacts with portfolio & links attached
  const contacts: ResumeContactItem[] = [];
  const seenValues = new Set<string>();
  const pushContact = (kind: ResumeContactItem["kind"], text: string, url?: string) => {
    const norm = text.trim().toLowerCase();
    if (!norm || seenValues.has(norm)) return;
    seenValues.add(norm);
    contacts.push({ kind, text: text.trim(), url });
  };

  for (const token of rawContactTokens) {
    const clean = stripMd(token);
    if (!clean) continue;
    if (/@/.test(clean) && !clean.startsWith("http")) {
      pushContact("email", clean, `mailto:${clean}`);
    } else if (/^\+?[\d\s()-]{7,}$/.test(clean)) {
      pushContact("phone", clean);
    } else if (/linkedin\.com/i.test(token)) {
      const u = extractUrls(token)[0] || (token.startsWith("http") ? token : `https://${token}`);
      pushContact("linkedin", u.replace(/^https?:\/\/(www\.)?/i, ""), u);
    } else if (/http/i.test(token) || /portfolio/i.test(clean)) {
      const u = extractUrls(token)[0];
      if (u) pushContact("portfolio", u.replace(/^https?:\/\/(www\.)?/i, ""), u);
    } else if (/^linkedin$/i.test(clean)) {
      if (profile?.linkedin) {
        const u = profile.linkedin.startsWith("http") ? profile.linkedin : `https://${profile.linkedin}`;
        pushContact("linkedin", u.replace(/^https?:\/\/(www\.)?/i, ""), u);
      }
    } else {
      pushContact("location", clean);
    }
  }

  if (profile?.phone) pushContact("phone", profile.phone);
  if (profile?.email) pushContact("email", profile.email, `mailto:${profile.email}`);
  if (profile?.portfolio) {
    const url = profile.portfolio.startsWith("http") ? profile.portfolio : `https://${profile.portfolio}`;
    pushContact("portfolio", url.replace(/^https?:\/\/(www\.)?/i, ""), url);
  }
  if (profile?.linkedin) {
    const url = profile.linkedin.startsWith("http") ? profile.linkedin : `https://${profile.linkedin}`;
    pushContact("linkedin", url.replace(/^https?:\/\/(www\.)?/i, ""), url);
  }
  if (profile?.links) {
    for (const raw of profile.links.split(/[\s,;|]+/).filter(Boolean)) {
      const url = raw.startsWith("http") ? raw : `https://${raw}`;
      pushContact("link", url.replace(/^https?:\/\/(www\.)?/i, ""), url);
    }
  }
  if (profile?.location) pushContact("location", profile.location);

  return {
    name,
    designation: designation || profile?.title?.trim() || "Professional",
    contacts,
    about: aboutLines.join(" "),
    experience,
    education,
    skillGroups,
    projects,
  };
}
