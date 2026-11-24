// These open the portal's own search. They do not fetch or import results.
export function portalSearchLinks(role: string, location: string) {
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const naukriRole = slug(role), naukriLocation = slug(location);
  const indeed = new URL("https://in.indeed.com/jobs");
  indeed.searchParams.set("q", role);
  if (location) indeed.searchParams.set("l", location);
  const glassdoor = new URL("https://www.glassdoor.co.in/Job/jobs.htm");
  glassdoor.searchParams.set("sc.keyword", [role, location].filter(Boolean).join(" "));
  const foundit = new URL("https://www.foundit.in/srp/results");
  foundit.searchParams.set("query", role);
  if (location) foundit.searchParams.set("locations", location);
  const monster = new URL("https://www.monster.com/jobs/search");
  monster.searchParams.set("q", role);
  if (location) monster.searchParams.set("where", location);
  return [
    { id: "naukri", name: "Naukri", url: naukriRole ? `https://www.naukri.com/${naukriRole}-jobs${naukriLocation ? `-in-${naukriLocation}` : ""}` : "https://www.naukri.com/" },
    { id: "indeed", name: "Indeed", url: indeed.href },
    { id: "glassdoor", name: "Glassdoor", url: glassdoor.href },
    { id: "monster", name: "Monster", url: monster.href },
    { id: "foundit", name: "Foundit (formerly Monster India)", url: foundit.href },
  ];
}
