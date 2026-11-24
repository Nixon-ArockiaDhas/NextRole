const status = document.querySelector("#status");
const button = document.querySelector("#collect");

function collectVisibleJobs() {
  const host = location.hostname;
  const onHost = domain => host === domain || host.endsWith(`.${domain}`);
  const portal = onHost("linkedin.com") ? "linkedin" : onHost("naukri.com") ? "naukri" : onHost("foundit.in") ? "foundit" : onHost("monster.com") ? "monster" : null;
  if (!portal) return [];
  const clean = element => (element?.innerText || element?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 200);
  const visible = element => { const rect = element.getBoundingClientRect(); return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight && getComputedStyle(element).visibility !== "hidden"; };
  function posting(value) {
    try {
      const url = new URL(value, location.href);
      if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
      const samePortal = portal === "linkedin" ? /(^|\.)linkedin\.com$/.test(url.hostname) : portal === "naukri" ? /(^|\.)naukri\.com$/.test(url.hostname) : portal === "foundit" ? /(^|\.)foundit\.in$/.test(url.hostname) : /(^|\.)monster\.com$/.test(url.hostname);
      if (!samePortal) return null;
      const valid = portal === "linkedin" ? /^\/jobs\/view\/(?:[^/]+-)?\d+\/?$/.test(url.pathname) : portal === "naukri" ? /^\/job-listings-[^/]+-\d{6,}\/?$/i.test(url.pathname) : portal === "foundit" ? /^\/(job|job-detail)\/[^/]+\/?$/.test(url.pathname) : /^\/(job|job-openings)\/[^/]+\/?$/.test(url.pathname);
      if (!valid) return null;
      url.search = ""; url.hash = ""; return url.href;
    } catch { return null; }
  }
  const cardSelector = portal === "linkedin" ? ".job-card-container, .jobs-search-results__list-item, .base-card" : portal === "naukri" ? ".srp-jobtuple-wrapper, .cust-job-tuple, .jobTuple" : portal === "foundit" ? ".srpResultCardContainer, .card-apply-content" : "[data-testid='JobCard'], .job-card, article";
  const jobs = new Map();
  for (const link of document.querySelectorAll("a[href]")) {
    const url = posting(link.href), card = link.closest(cardSelector);
    if (!url || !card || !visible(card) || jobs.size >= 20) continue;
    const title = clean(card.querySelector(".title, .job-card-list__title, .base-search-card__title, [data-testid='job-title'], h2, h3")) || clean(link);
    const company = clean(card.querySelector(".comp-name, .job-card-container__primary-description, .base-search-card__subtitle, [data-testid='company-name'], .company-name"));
    const place = clean(card.querySelector(".locWdth, .job-card-container__metadata-item, .job-search-card__location, .job-location, [data-testid='job-location']"));
    if (title.length >= 3) jobs.set(url, { title, company, location: place || "Location unspecified — confirm before importing", url, description: "" });
  }
  if (!jobs.size) {
    const url = posting(location.href);
    const heading = clean(document.querySelector("h1"));
    // LinkedIn’s newer posting layout uses plain text instead of an h1.
    const title = heading || (portal === "linkedin" ? document.title.split(" | ")[0].replace(/^\(\d+\)\s*/, "").trim().slice(0, 200) : "");
    if (url && title.length >= 3) jobs.set(url, { title, company: clean(document.querySelector(".job-details-jobs-unified-top-card__company-name, .topcard__org-name-link, .comp-name, .company-name, a[href*='/company/']")), location: clean(document.querySelector(".job-details-jobs-unified-top-card__tertiary-description-container, .topcard__flavor--bullet, .locWdth, .job-location")) || "Location unspecified — confirm before importing", url, description: "" });
  }
  return [...jobs.values()];
}

async function prepare() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https:\/\/(?:[^/]+\.)?(?:linkedin\.com|naukri\.com|monster\.com|foundit\.in)(?:\/|$)/i.test(tab.url || "")) {
    status.textContent = "Open a job results page or posting on LinkedIn, Naukri, Monster or Foundit.";
    return;
  }
  status.textContent = "Collect job cards currently visible on this page. Review their titles and locations in NextRole before importing.";
  button.disabled = false;
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectVisibleJobs });
      const jobs = results[0]?.result || [];
      if (!jobs.length) { status.textContent = "No visible job cards could be read. Open an individual posting or scroll to results and try again."; button.disabled = false; return; }
      const target = new URL("http://localhost:3000/portal-import");
      target.hash = new URLSearchParams({ jobs: JSON.stringify(jobs) }).toString();
      await chrome.tabs.create({ url: target.href });
      window.close();
    } catch { status.textContent = "The page could not be read. Refresh it and collect again."; button.disabled = false; }
  });
}
prepare().catch(() => { status.textContent = "The active page could not be read."; });
