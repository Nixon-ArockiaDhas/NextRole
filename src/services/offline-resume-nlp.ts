// Avoid loading unrelated sentiment models and their ESM-only dependencies.
import { WordTokenizer } from "natural/lib/natural/tokenizers/regexp_tokenizer.js";
import PorterStemmer from "natural/lib/natural/stemmers/porter_stemmer.js";
import TfIdf from "natural/lib/natural/tfidf/tfidf.js";
import nlp from "compromise";
import type { Profile } from "./resumes";

const STOP_TERMS = new Set([
  "job", "role", "position", "company", "team", "work", "working", "experience", "years", "year",
  "required", "requirements", "preferred", "qualifications", "responsibilities", "skills", "skill",
  "ability", "strong", "excellent", "good", "great", "including", "using", "build", "building",
  "develop", "developing", "design", "designing", "support", "manage", "managing", "collaborate",
  "cross", "functional", "opportunity", "equal", "employer", "benefits", "salary", "location",
  "remote", "hybrid", "full", "time", "part", "candidate", "candidates", "will", "must", "should",
  "have", "with", "that", "this", "from", "they", "their", "them", "your", "you", "our", "about",
  "more", "than", "also", "such", "well", "into", "over", "across", "within", "through", "between",
  "high", "level", "best", "practices", "solutions", "systems", "business", "product", "products",
  "services", "service", "application", "applications", "software", "engineer", "engineering",
  "senior", "junior", "lead", "staff", "manager", "bachelor", "master", "degree", "computer",
  "science", "related", "field", "equivalent", "proven", "track", "record", "environment",
]);

const SECTION_PATTERNS: Array<{ key: string; regex: RegExp }> = [
  { key: "summary", regex: /^(?:professional\s+summary|summary|profile|objective|about\s+me)$/i },
  { key: "skills", regex: /^(?:skills|technical\s+skills|core\s+competencies|technologies|tech\s+stack|tools)$/i },
  { key: "experience", regex: /^(?:experience|work\s+experience|professional\s+experience|employment(?:\s+history)?|career\s+history)$/i },
  { key: "projects", regex: /^(?:projects|key\s+projects|selected\s+projects|personal\s+projects)$/i },
  { key: "education", regex: /^(?:education|academic\s+background|qualifications)$/i },
  { key: "certifications", regex: /^(?:certifications|certificates|licenses|awards|publications)$/i },
];

function stemTokens(text: string): Set<string> {
  const tokenizer = new WordTokenizer();
  const tokens = tokenizer.tokenize(text.toLowerCase()) || [];
  const stemmed = new Set<string>();
  for (const token of tokens) {
    if (token.length < 2) continue;
    stemmed.add(PorterStemmer.stem(token));
    stemmed.add(token);
  }
  return stemmed;
}

export function extractJobKeywords(jobTitle: string, jobDescription: string, limit = 22): string[] {
  const combined = `${jobTitle}\n${jobDescription}`;
  const tfidf = new TfIdf();
  tfidf.addDocument(combined.toLowerCase());

  const scored = new Map<string, number>();

  // 1. TF-IDF unigrams
  for (const item of tfidf.listTerms(0)) {
    const term = item.term.replace(/[^a-z0-9.+#/-]/g, "").toLowerCase();
    if (term.length < 2 || /^\d+$/.test(term) || STOP_TERMS.has(term)) continue;
    scored.set(term, (scored.get(term) || 0) + item.tfidf);
  }

  // 2. Compromise noun phrases (multi-word tech/domain phrases)
  try {
    const doc = nlp(combined);
    const nouns = doc.nouns().out("array") as string[];
    for (const raw of nouns) {
      const phrase = raw.trim().toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9+#]+$/g, "");
      const words = phrase.split(/\s+/);
      if (words.length < 2 || words.length > 3) continue;
      if (words.every((w) => STOP_TERMS.has(w))) continue;
      if (phrase.length < 4 || phrase.length > 40) continue;
      scored.set(phrase, (scored.get(phrase) || 0) + 2.5);
    }
  } catch {
    // Fallback to TF-IDF only if compromise fails on unusual input
  }

  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([term]) => term);
}

function scoreLineRelevance(line: string, jdKeywords: string[], jdStems: Set<string>): number {
  const lower = line.toLowerCase();
  const lineStems = stemTokens(line);
  let score = 0;
  for (const kw of jdKeywords) {
    if (kw.includes(" ")) {
      if (lower.includes(kw)) score += 3;
    } else {
      const stem = PorterStemmer.stem(kw);
      if (lower.includes(kw) || (jdStems.has(stem) && lineStems.has(stem))) {
        score += 2;
      }
    }
  }
  return score;
}

function splitResumeSections(text: string): { header: string[]; sections: Record<string, string[]> } {
  const lines = text.replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd());
  const header: string[] = [];
  const sections: Record<string, string[]> = {};
  let currentKey = "";

  for (const raw of lines) {
    const clean = raw.trim().replace(/^#+\s*/, "").replace(/:$/, "");
    const matched = SECTION_PATTERNS.find((p) => p.regex.test(clean));
    if (matched) {
      currentKey = matched.key;
      sections[currentKey] ??= [];
      continue;
    }
    if (!currentKey) {
      if (raw.trim()) header.push(raw.trim());
    } else {
      sections[currentKey].push(raw);
    }
  }

  return { header, sections };
}

function reorderBulletsInSection(lines: string[], jdKeywords: string[], jdStems: Set<string>): string[] {
  // Group lines into blocks: non-bullet header lines followed by bullet lines
  const result: string[] = [];
  let bulletBuffer: string[] = [];

  const flushBullets = () => {
    if (!bulletBuffer.length) return;
    const ranked = bulletBuffer
      .map((line, index) => ({
        line,
        index,
        score: scoreLineRelevance(line, jdKeywords, jdStems),
      }))
      .sort((a, b) => b.score - a.score || a.index - b.index);
    for (const item of ranked) {
      const text = item.line.trim().replace(/^[-*•]\s*/, "");
      result.push(`- ${text}`);
    }
    bulletBuffer = [];
  };

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      flushBullets();
      continue;
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      bulletBuffer.push(trimmed);
    } else {
      flushBullets();
      if (result.length > 0) result.push("");
      result.push(`### ${trimmed}`);
    }
  }
  flushBullets();
  return result;
}

function reorderSkills(lines: string[], jdKeywords: string[], jdStems: Set<string>): string[] {
  const joined = lines.join(", ");
  const items = joined
    .split(/[,|•\n]+/)
    .map((s) => s.replace(/^[-*]\s*/, "").trim())
    .filter((s) => s.length > 0 && s.length < 80);
  const unique = [...new Set(items)];
  const ranked = unique
    .map((skill, index) => ({
      skill,
      index,
      score: scoreLineRelevance(skill, jdKeywords, jdStems),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  return ranked.length ? [`- ${ranked.map((r) => r.skill).join(", ")}`] : [];
}

export function offlineTailorResume(input: {
  jobTitle: string;
  company: string;
  jobDescription: string;
  masterResumeText: string;
  profile?: Profile;
}): { tailoringNotes: string; tailoredMarkdown: string } {
  const jdKeywords = extractJobKeywords(input.jobTitle, input.jobDescription, 20);
  const jdStems = stemTokens(`${input.jobTitle} ${input.jobDescription}`);
  const resumeStems = stemTokens(input.masterResumeText);
  const resumeLower = input.masterResumeText.toLowerCase();

  const matchedKeywords: string[] = [];
  const missingKeywords: string[] = [];

  for (const kw of jdKeywords) {
    const stem = PorterStemmer.stem(kw);
    const found = kw.includes(" ") ? resumeLower.includes(kw) : resumeLower.includes(kw) || resumeStems.has(stem);
    if (found) matchedKeywords.push(kw);
    else missingKeywords.push(kw);
  }

  const { header, sections } = splitResumeSections(input.masterResumeText);
  const name = input.profile?.name || header[0] || "Candidate Name";
  const designation = input.jobTitle || input.profile?.title || "Professional";
  const contactParts = [
    input.profile?.location,
    input.profile?.phone,
    input.profile?.email,
    input.profile?.portfolio,
    input.profile?.linkedin,
  ].filter(Boolean);
  const contactLine = contactParts.length ? contactParts.join(" | ") : header.slice(1, 3).join(" | ");

  const md: string[] = [`# ${name}`];
  if (designation) md.push(designation);
  if (contactLine) md.push(contactLine);

  const summaryLines = sections.summary?.filter((l) => l.trim()) || [];
  if (summaryLines.length || input.profile?.summary) {
    md.push("", "## Professional Summary");
    md.push(summaryLines.length ? summaryLines.join(" ").trim() : String(input.profile?.summary));
  }

  const skillLines = sections.skills?.filter((l) => l.trim()) || [];
  if (skillLines.length || input.profile?.technicalSkills) {
    md.push("", "## Key Skills");
    const sourceLines = skillLines.length ? skillLines : [String(input.profile?.technicalSkills)];
    md.push(...reorderSkills(sourceLines, jdKeywords, jdStems));
  }

  const expLines = sections.experience?.filter((l) => l.trim()) || [];
  if (expLines.length) {
    md.push("", "## Experience");
    md.push(...reorderBulletsInSection(expLines, jdKeywords, jdStems));
  }

  const projLines = sections.projects?.filter((l) => l.trim()) || [];
  if (projLines.length) {
    md.push("", "## Projects");
    md.push(...reorderBulletsInSection(projLines, jdKeywords, jdStems));
  }

  const eduLines = sections.education?.filter((l) => l.trim()) || [];
  if (eduLines.length || input.profile?.education) {
    md.push("", "## Education");
    md.push(eduLines.length ? eduLines.map((l) => l.trim()).join("\n") : String(input.profile?.education));
  }

  const certLines = sections.certifications?.filter((l) => l.trim()) || [];
  if (certLines.length || input.profile?.certifications) {
    md.push("", "## Certifications");
    md.push(certLines.length ? certLines.map((l) => l.trim()).join("\n") : String(input.profile?.certifications));
  }

  // Fallback if resume had no standard headings
  if (!expLines.length && !projLines.length && !skillLines.length) {
    md.push("", "## Resume Details");
    const bodyLines = input.masterResumeText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(header.length);
    md.push(...reorderBulletsInSection(bodyLines, jdKeywords, jdStems));
  }

  const matchPct = jdKeywords.length ? Math.round((matchedKeywords.length / jdKeywords.length) * 100) : 0;
  const notes = [
    `• Offline NLP tailoring (0 API calls) for ${input.jobTitle} at ${input.company}.`,
    `• JD keyword alignment: ${matchedKeywords.length}/${jdKeywords.length} top terms matched (${matchPct}%).`,
    matchedKeywords.length ? `• Matched & prioritized: ${matchedKeywords.slice(0, 12).join(", ")}.` : "",
    missingKeywords.length
      ? `• Missing JD terms to review (add only if you have real experience): ${missingKeywords.slice(0, 10).join(", ")}.`
      : "• Strong keyword coverage across the job description.",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    tailoringNotes: notes,
    tailoredMarkdown: md.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
  };
}
