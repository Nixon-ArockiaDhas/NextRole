export function listingKey(value: string) {
  const url = new URL(value);
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.*|gh_src|trk|trackingId|refId)$/i.test(key))
      url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.href;
}

export function letterDraft(
  template: string,
  title: string,
  company: string,
  skills: string[],
) {
  const values: Record<string, string> = {
    title,
    company,
    skills: skills.slice(0, 5).join(", ") || "my professional experience",
  };
  const body = template.replace(
    /\{(title|company|skills)\}/g,
    (_, key) => values[key],
  );
  return template.includes("{title}") && template.includes("{company}")
    ? body
    : `Application for ${title} at ${company}\n\n${body}`;
}

export function letterOverlap(letter: string, description: string) {
  const words = (value: string) =>
    value.toLowerCase().match(/[\p{L}\p{N}+#]{4,}/gu) ?? [];
  const terms = new Set(words(description));
  const ignored = new Set(
    "with from have this that your role work team would skills company title experience about years their will more into been looking".split(
      " ",
    ),
  );
  return [...new Set(words(letter))]
    .filter((word) => !ignored.has(word) && terms.has(word))
    .slice(0, 5);
}
