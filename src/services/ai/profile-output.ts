// Convert extracted facts into the strings expected by the editable profile form.
// This does not infer missing facts or accept model-created field names.
export function normalizeProfileOutput(value: unknown, allowed: readonly string[], sourceText?: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid profile response");
  const result: Record<string, string> = {};
  const source = value as Record<string, unknown>;
  function text(item: unknown, depth = 0): string {
    if (typeof item === "string") return item.trim();
    if (typeof item === "number" && Number.isFinite(item)) return String(item);
    if (depth >= 3 || !item || typeof item !== "object") return "";
    if (Array.isArray(item)) return item.slice(0, 50).map(v => text(v, depth + 1)).filter(Boolean).join(", ");
    return Object.values(item).slice(0, 30).map(v => text(v, depth + 1)).filter(Boolean).join(" · ");
  }
  for (const key of allowed) {
    const field = text(source[key]).slice(0, 2000);
    if (field && !/^(unknown|not (stated|specified|provided|mentioned|applicable)|n\/?a|none|null|unspecified)$/i.test(field)) result[key] = field;
  }
  if (sourceText !== undefined) {
    // Past employers and a current title are not evidence of future preferences.
    const evidence: Record<string, RegExp> = {
      username:/\buser\s?name\b/i,
      targetTitles:/\b(preferred|desired|target|seeking|looking for)\b[^\n.]{0,100}\b(roles?|titles?|positions?)\b/i,
      targetCompanies:/\b(preferred|desired|target)\s+(companies|employers)\b/i,
      targetIndustries:/\b(preferred|desired|target)\s+(industries|industry|sectors?)\b/i,
      targetLocations:/\b(preferred|desired|target)\s+(locations?|cities)\b/i,
      targetExperience:/\b(preferred|desired|target)\s+experience\b/i,
      workMode:/\b(prefer|seeking|open to)\b[^\n.]{0,80}\b(remote|hybrid|on.?site)\b/i,
      employment:/\b(prefer|seeking|open to)\b[^\n.]{0,80}\b(full.?time|part.?time|contract|freelance)\b/i,
      notice:/\b(notice period|available to join|immediate joiner)\b/i,
      salary:/\b(expected salary|salary expectations?|expected (ctc|compensation))\b/i,
      exclusions:/\b(excluded|exclude|not interested in)\b/i,
    };
    for (const [key, pattern] of Object.entries(evidence)) if (!pattern.test(sourceText)) delete result[key];
  }
  if (!Object.keys(result).length) throw new Error("No profile facts extracted");
  return result;
}
