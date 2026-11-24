// Current product scope: Chennai, India. Blank or stale URL parameters cannot widen it.
export const SEARCH_LOCATION = "Chennai, India";
export function isChennaiIndia(location: string) {
  const text = location.toLowerCase();
  if (!/\b(chennai|madras)\b/.test(text)) return false;
  const india = /\b(india|in|tamil\s*nadu|tamilnadu)\b/.test(text);
  const foreign = /\b(united states|usa|us|united kingdom|uk|canada|germany|australia|singapore|tennessee)\b/.test(text);
  return india || !foreign;
}

export function matchesSearchLocation(location: string, requested: string): boolean {
  if (/\b(chennai|madras)\b/i.test(requested)) return isChennaiIndia(location);
  const terms = requested.toLowerCase().split(",").map(value => value.trim()).filter(term => Boolean(term) && term !== "india");
  const text = location.toLowerCase();
  return terms.length > 0 && terms.every(term => new RegExp(`(?:^|[^a-z])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z])`).test(text));
}
