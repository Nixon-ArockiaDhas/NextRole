# NextRole

NextRole helps candidates find roles that fit their experience and decide where to focus application effort. It combines private resume/profile storage, job discovery, explained shortlist priorities, and application tracking.

## Optional Qwen cloud engine

The deployable engine and configuration are in [deploy/job-ai-engine](deploy/job-ai-engine/README.md).
It supports Qwen2.5-VL 7B chat and mxbai-embed-large embeddings over authenticated
REST calls. Resume analysis and explicit Cloud AI rewrites use account-scoped
background tasks with a shared engine lease. Settings shows recent task outcomes.
Qwen is the only cloud provider. Cloud inference stays disabled until its host is connected.
The requested models have been tested on a remote Lightning free CPU Studio. Restart and authenticated temporary endpoint setup are documented in `deploy/job-ai-engine/README.md`. Free Studio sessions stop; this is not an always-on service.

## Vercel deployment

Configure production with a dedicated MongoDB Atlas database user, `MONGODB_URI`, `CRON_SECRET` and a separate `SIGNUP_CODE`. Give only the invitation code to new members. Existing members can still sign in by email. New accounts use unique lowercase usernames and email addresses. Passwords are bcrypt hashes.

The daily job at 02:00 UTC scans accounts in batches of three. Matching records expire after seven days and are checked against current preferences when displayed. Application records remain separate. Configure the remote Qwen host to enable cloud tailoring. This sends extracted resume text, profile fields and job details to the provider. Keyword tailoring is the fallback.

Original files are stored as Base64 with their account ID, alongside extracted text for search. Base64 is an encoding and provides no confidentiality. Protect database access and use owner-scoped routes for downloads. Older BSON resume files and text-only letters remain readable. Saving an edited cover letter without an upload replaces its original with a UTF-8 TXT file.

After a production build, `node tests/workspace-isolation.cjs` exercises ten accounts against an isolated temporary database on a local replica set and queries public job feeds.

## Start locally

1. Install dependencies with `npm ci`.
2. Configure `.env.local` from `.env.example`. Use a MongoDB replica set or Atlas deployment with access to the app database. The deployment must allow connections from the host.
3. Run `npm run dev` and open `http://localhost:3000`. The origin in `APP_URL` must match the address in the browser.
4. Create an account and use Resume Studio to upload a PDF, DOCX, or UTF-8 TXT original up to 4 MB.
5. Set `AI_API_KEY` and an accessible `AI_MODEL` to extract a professional profile. Resume text is sent to the configured provider during extraction. Existing profile fields take precedence. Set `SMTP_URL` and `MAIL_FROM` to enable reset emails.

## Phase 1 implementation

- App pages and forms live in `src/app` and `src/components`. Protected views and private file downloads resolve the member identity from the session cookie.
- `src/services` contains MongoDB access, opaque expiring sessions, bcrypt password hashing, reset tokens, resume extraction, and append-only audit writes. Session and reset tokens are hashed at rest. Updates that require an audit record use a transaction.
- Collections include users, sessions, resetTokens, rateLimits, userProfiles, masterResumes, userPreferences and auditLogs. Users have unique email addresses. Session, reset and rate limit records have expiry indexes. Profile and preferences use the tenant ID as the primary key. Master resumes are separate insert-only records with a SHA-256 digest.
- POST routes under `/api/workspace` handle register, login, logout, forgot, reset, profile, upload, and automation. GET `/api/workspace/download/:id` serves original bytes to the owner. The automation route saves the job-search preference.
- `src/connectors/registry.ts` describes the five portals and direct links. LinkedIn and Indeed support OAuth account linking. Synchronization, recruiter tracking, and submission require separate integrations. [LinkedIn Apply Connect](https://learn.microsoft.com/en-us/linkedin/talent/apply-connect) and [Indeed Job Sync](https://docs.indeed.com/job-sync-api/integrate-with-job-sync-api) describe partner integrations.

## Link portal accounts

Create a LinkedIn developer app with the Sign In with LinkedIn using OpenID Connect product, or obtain an Indeed Partner Console app with job-seeker OAuth access. Add its client ID and secret to `.env.local` using the variables in `.env.example`. Register the exact callback with each provider:

- LinkedIn: `APP_URL/api/portals/linkedin/callback`
- Indeed: `APP_URL/api/portals/indeed/callback`

Replace `APP_URL` above with the NextRole origin accepted by the provider, then restart NextRole. Sign in to NextRole, open Job Portals, choose **Connect account**, and approve the request on the provider's site. NextRole stores the confirmed account identifier and discards provider tokens after retrieving it. **Unlink account** removes the association in NextRole. Naukri, Glassdoor, and Monster are available through direct portal links.

## Remaining milestones

1. Obtain authorized portal access. Extend the registry with independent adapters for authentication, search, normalization, and application operations. Each operation reports a supported, unavailable or user-action-required capability. Scope encrypted credentials and sync history to the user and portal. Use separate retry schedules and rate limits per connector.
2. Run discovery in a persistent worker. Use unique portal source references, canonical job IDs and user-specific match records. Store matching explanations and notify users of eligible results.
3. Store generated resumes and cover letters separately with source resume IDs, job IDs, version IDs and change summaries. Validate generated claims against original evidence.
4. Use persistent queue records for the application workflow. A match can enter awaiting response with a due time two hours after notification. A worker atomically claims the task and rechecks preferences, job availability, score, duplicate submissions and approval. Outcomes include cancelled, ready for user action, confirmed submitted or failed. Use an idempotency key per application and reconcile uncertain submissions before retrying.
5. Add notification delivery, recruiter timelines, history filters, and the advanced intelligence features in the brief. Complete production hardening, including abuse protection, account deletion, comprehensive audit coverage, and deployment verification.

Run `npm run typecheck` and `npm run build` to validate the project.

## Save a LinkedIn posting from Brave

1. In Brave, open `brave://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the `browser-connector` directory in this checkout.
3. Sign in to NextRole. Open a LinkedIn job posting, select **Save to NextRole** from Brave's extensions menu, and click **Open in NextRole**.
4. Enter the title and company in Discover Jobs and click **Save job**.

The extension uses temporary access to the active tab after you invoke it. It reads the posting ID from the page URL and passes it to the NextRole instance at `http://localhost:3000`. It requires no OAuth configuration and works one posting at a time.

## Server-side LinkedIn job search

For a deployment with authorized LinkedIn job-search access, configure `LINKEDIN_SEARCH_CLIENT_ID` and `LINKEDIN_SEARCH_CLIENT_SECRET` server-side and restart NextRole. Use a LinkedIn application approved for the client credentials grant and `GET https://api.linkedin.com/v2/jobs/search`. This endpoint matches the public reference repository's implementation. Verify access and the returned format with your LinkedIn integration agreement before deploying.

Signed-in members search in Discover Jobs through `POST /api/portals/linkedin/search` with JSON fields `keywords` and optional `location`. Set `APP_URL` to the deployment's exact public origin. NextRole shares the application's provider authorization, keeps credentials on the server, rate limits each user and the deployment, and keeps a member's saved jobs private. Account identity linking uses separate configuration. The search connector does not retrieve personal recommendations or saved jobs from LinkedIn.

## Qwen resume parsing

Configure the remote Qwen host using the engine deployment guide. Uploading a
resume queues extraction. Original documents remain available while processing.
Existing profile fields are preserved. Cloud inference is disabled until a host
and gateway secret are configured.

## LinkedIn MCP transport

Set LINKEDIN_MCP_URL to a trusted Streamable HTTP MCP endpoint and optionally LINKEDIN_MCP_TOKEN to its server credential. NextRole calls search-jobs with keywords and location and validates the returned elements array. This route supports app-level public listings. A server carrying one person's LinkedIn session requires per-user authorization before sharing it with other NextRole users.

The felipfr reference uses stdio and LinkedIn API credentials. A running HTTP MCP deployment or an explicit stdio adapter is required to use it with this connector. No live LinkedIn MCP endpoint is configured or verified yet.

### Connect LinkedIn through Composio

Set COMPOSIO_API_KEY to a project key and COMPOSIO_LINKEDIN_AUTH_CONFIG_ID to the project's managed LinkedIn OAuth config. In the Composio project settings, enable callback identity verification and set its public HTTPS URL to the NextRole origin followed by /api/composio/linkedin/callback. Set APP_URL to that same HTTPS origin. The callback uses the signed-in NextRole session to verify that the return belongs to the user who started the connection.

Open Manage LinkedIn under Job Portals, then choose Connect with Composio. After authorizing, use Verify LinkedIn profile to read the connected account name. Composio manages the OAuth tokens. This flow uses Composio's hosted authorization and direct execution API for its read-only identity tool.

## Additional recommendation sources

Recommended Jobs searches public SmartRecruiters postings from Freshworks, Bosch, and Sutherland alongside the Greenhouse employer boards. The SmartRecruiters search uses up to 100 postings per employer per search. Results are labeled with their source.

For an authorized external feed, set the portal’s `*_JOBS_FEED_URL` and optional `*_JOBS_FEED_TOKEN` from .env.example. NextRole sends GET requests with keywords and optional location query parameters and expects an object with a jobs array. Each job has string fields `id`, `title`, `company`, `location`, and `url`, with an optional `description`. Return up to 500 jobs per request. Include the description to enable Qwen resume matching. The endpoint and posting links use HTTPS. Configure only gateways that are authorized to supply listings. Recommended Jobs uses the configured LinkedIn feed when present. Otherwise it uses the existing LinkedIn search connector.

### Local public LinkedIn experiment

Set `LINKEDIN_PUBLIC_JOBS_LOCAL=true` and `APP_URL=http://localhost:3000` in .env.local, then restart NextRole. Recommended Jobs uses the linkedin-jobs-api npm package to request up to 25 listings from LinkedIn’s unofficial guest endpoint using the resume role or search override and selected location. A configured `LINKEDIN_JOBS_FEED_URL` takes precedence. The experiment uses an anonymous request and shows its status in **Sources searched**. The package can return an empty array after a request failure, so an empty response cannot establish that there are no matching jobs. For match analysis, NextRole requests the public job description when you click **Analyze resume match**. LinkedIn may restrict anonymous access. Check LinkedIn's User Agreement before enabling this mode.

### Import job alerts

In Recommended Jobs, expand **Import job alert** and upload a downloaded .eml email or paste the alert or its direct job links. NextRole recognizes LinkedIn, Indeed, Naukri, Glassdoor, Monster Jobs, and Foundit links, removes tracking parameters where possible, and deduplicates listings within your workspace. It stores extracted listing fields and an import audit event. Alerts with tracking redirects can be imported by pasting the direct posting links. Only listing details supplied by the alert are available for matching and filtering.

## Explained job shortlist

Open **My Job Shortlist** after uploading a resume or adding a target role and skills in **My Profile**. The first comma-separated preferred title is the default search, rather than a combined design/development headline. Non-empty reviewed profile fields override extracted fields. Excluded companies/categories are case-insensitive substring filters on company and title.

Every discovered job receives a local, deterministic review priority, strengths, possible gaps, and checks before applying. Different role disciplines and stated experience shortfalls lower priority; missing descriptions require details. Top priority requires title alignment, at least two explicitly mentioned profile skills, a known experience threshold that the candidate meets, and no unconfirmed saved location/remote preference. Preferred location matches improve ordering within a priority. This is simple triage, not semantic qualification verification or interview probability. No AI key is required for this layer.

Experience informs ranking without silently hiding stretch roles. Search filters remain explicit and temporary; strict salary, visa, and workplace filters can exclude unknown values. Location/work arrangement preferences inform explanations; free-text salary expectations and notice periods are displayed for verification rather than treated as satisfied requirements. Summary counts reflect the current search filters before the priority filter.

The optional Qwen deep review compares the original resume with the job description and saved target/location/work/salary/notice preferences, returning evidence coverage, priority, unknowns, and concrete preparation steps. It requires a connected Qwen host and a readable resume. Live provider/source availability is separate from local matching.

Matching regression checks (Node.js 22.18+): `node --experimental-strip-types --test tests/job-fit.test.mjs`.

## Naukri, Indeed, Glassdoor, Monster and Foundit access

The shortlist includes profile-based external search links and an **Import job links or an email alert** form. Import accepts one pasted alert/direct-link list or one .eml file, and saved listings now load into the shortlist alongside live jobs. Imports are scoped to the signed-in user. Incomplete listings remain marked as needing details; strict location, salary, experience-listed or visa filters may hide them. A live feed result takes precedence over a duplicate imported URL.

Automatic portal retrieval is **not enabled by external search links or account sign-in**. Each portal still needs an actual job-data provider returning the documented JSON format. Set its server-only `NAUKRI_JOBS_FEED_URL`, `INDEED_JOBS_FEED_URL`, `GLASSDOOR_JOBS_FEED_URL`, `MONSTER_JOBS_FEED_URL` or `FOUNDIT_JOBS_FEED_URL`, plus its corresponding `_TOKEN` if needed, then restart NextRole. Do not use the portal homepage as a feed URL. No provider credentials or endpoints have been invented or populated.

Monster.com and Foundit (formerly Monster India) are separate choices. Portal cards show whether an endpoint is configured; the shortlist's source status shows whether the latest request succeeded. The adapter sends GET with `keywords` and optional `location`, and expects `{ "jobs": [{ "id": "source-id", "title": "Job title", "company": "Employer", "location": "City", "url": "https://example.com/posting", "description": "Optional job description" }] }`. It supports up to 500 listings per response and Bearer tokens. Provider provisioning and access verification remain required before claiming automatic search works.

## IndianAPI Jobs provider

Configure `INDIANAPI_JOBS_KEY` in ignored `.env.local` and restart the app. This is a server-only `x-api-key` credential sent exclusively to `https://jobs.indianapi.in/jobs?limit=100`; redirects are rejected. Never place it in a `NEXT_PUBLIC_` variable. Provider docs: https://indianapi.in/documentation/jobs-api.

The adapter validates the provider's array response, rejects unsafe application URLs, deduplicates by application URL, combines job description/responsibilities/skills, and preserves explicit experience requirements. It filters the fetched batch locally by title or at least two skill phrases, then feeds those listings into the existing fit ranking. Only `limit` is a confirmed query parameter, so this integration does not assume title/location filtering or full pagination support. The batch is limited to 100 and Next.js caches successful fetches for 15 minutes. A zero-result batch does not establish that no relevant openings exist.

Jobs are labeled **IndianAPI**, not relabeled as Naukri/Indeed/Glassdoor/Monster. The provider aggregates internet listings; specific portal coverage and freshness are not verified. Source status differentiates missing configuration, rejected access, request limits, unsupported responses, and available listings. Portal cards separately report direct feed configuration. Senior searches demote postings explicitly marked fresher, junior or intern.

Adapter checks: `node --experimental-strip-types --test tests/indianapi-jobs.test.mjs`.

## Scrapestack job scraper

Set server-only `SCRAPESTACK_ACCESS_KEY` in ignored `.env.local`. In **My Job Shortlist**, choose **Search with scraper**. It requests one public search-results page for each of Naukri, Indeed, Glassdoor, Monster and Foundit using the selected role and location (or the first saved preferred location). Normal shortlist visits do not initiate scrapes; subsequent filters/pagination preserve scraper mode and reuse cached pages.

The connector calls `https://api.scrapestack.com/scrape` using the documented `access_key` and `url` parameters. It uses standard HTML retrieval, no premium proxy or JavaScript-rendering add-ons. References: https://docs.apilayer.com/scrapestack/docs/getting-started and https://docs.apilayer.com/scrapestack/docs/api-features.

Extraction supports Schema.org JobPosting data (including graphs/item lists) and known portal search-card selectors. Only HTTPS posting links on the selected portal are accepted. Tracking parameters are removed, duplicate URLs are merged, missing fields stay unspecified, and search-card excerpts are not presented as full job requirements. Listings enter the normal ranking under labels such as **Naukri · Scrapestack**. Portal HTML can change; this integration does not guarantee successful extraction from all five sites.

Results, including errors, are cached for 15 minutes in a bounded, per-process cache that coalesces simultaneous requests. Cache keys hash the provider credential and target URL, so replacing the key bypasses stale authentication failures. New page requests are limited to 15 per member and 60 per deployment in each 15-minute window. Separate server instances may each fetch a page; persistent shared caching is not implemented. Requests time out after 25 seconds; there are no automatic retries or detail-page crawls. Source status reports rejected keys, quota/plan failures, challenges, unreadable markup and extracted listing counts separately. Challenge pages are not retried with bypass options.

Verification: `node --experimental-strip-types --test tests/*.test.mjs`. Live setup check on 2026-11-23 reached the product endpoint, which rejected the supplied key with `invalid_access_key` (101). The connector is implemented and tested with fixtures; real listing extraction needs a valid provider key and accessible portal responses. Credentials and raw provider errors are not logged or returned to the browser.

## Local database on this Mac

This checkout can use a local MongoDB replica set so account creation, sessions, resume uploads and audited transactions do not depend on Atlas network access. Private data, binaries and logs live in ignored `.local/mongodb/`. The server binds only to `127.0.0.1:27017` and persists data between app restarts. This is local development storage, not shared cloud storage.

1. Run `npm run db:local` to install/start the pinned, SHA-256-verified MongoDB Community build. Automatic installation supports macOS Apple Silicon; on another platform set `MONGOD_BINARY` to an installed MongoDB executable.
2. Set `MONGODB_URI=mongodb://127.0.0.1:27017/nextrole?replicaSet=nextrole-local` and `APP_URL=http://localhost:3000` in ignored `.env.local`. Preserve the original cloud URI as `MONGODB_ATLAS_URI` if needed.
3. Run `npm run dev -- --webpack`. The predev hook ensures the local replica set is ready when the URI selects local storage; it leaves Atlas configurations alone.
4. Open `/register` and choose your email and password. Local accounts and resumes are separate from Atlas.

The startup script is idempotent and refuses to reconfigure an unrelated replica set on port 27017. It starts a single-node replica set to support the app's existing transactions. To switch back to Atlas, restore `MONGODB_URI` from `MONGODB_ATLAS_URI` and restart NextRole. Local records are not automatically copied to Atlas.

## Python public job search and profile matching

`python3 scripts/job_scraper.py --profile /absolute/path/profile.json` runs public discovery without a scraping-provider key. It uses Python 3.8+ and the standard library only. The profile JSON has `role`, `skills` (comma-separated text), `location`, and optional numeric `years`. The same JSON can be supplied on stdin. Results are JSON containing deduplicated jobs, evidence-based match priorities/reasons/gaps/unknowns, and per-source status/counts. Stdout contains only JSON.

The app runs this worker automatically in **My Job Shortlist**, passing only search role, skills, location and years—not contact details, resume text, database credentials or provider keys. Configure `PYTHON_EXECUTABLE` if Python is not on the server's PATH; set `PYTHON_JOB_SEARCH_ENABLED=false` to disable it. This needs a server capable of running a Python subprocess; it is intended for the local app and suitably provisioned Node servers, not an Edge deployment. Public source failures leave other sources available.

Sources include public LinkedIn, Naukri, Indeed, Glassdoor, Foundit and Monster search pages, selected Greenhouse employer boards, and Freshworks/Bosch/Sutherland public SmartRecruiters postings. Only fixed adapter-built destinations are fetched. The worker does not sign in, execute website JavaScript, retry challenges or use proxy services. Some portals return blocked or unreadable pages; those are reported explicitly and do not establish that there are no openings.

Matching restricts design searches to relevant digital design titles, uses skill phrases with word boundaries, demotes junior/experience mismatches, and keeps unknown location eligibility/salary/notice details unverified. Listings with no full description require more details. Search results are not interview probabilities. At most 100 matched listings are returned; this is bounded discovery rather than exhaustive market coverage. Strict UI location filters still apply, so overseas results do not satisfy a Chennai search.

The worker uses six threads, seven-second request timeouts, bounded response sizes and limited description enrichment. SmartRecruiters uses its documented public `q` search and detail endpoints: https://developers.smartrecruiters.com/docs/endpoints. Greenhouse listings are fetched without large descriptions, then at most one relevant description is fetched per board; SmartRecruiters enriches at most two relevant descriptions per employer. The app caches by search profile for 15 minutes in a bounded process-local cache and limits new worker searches to six per member and 30 per deployment per 15 minutes. The subprocess has a 45-second timeout and receives a minimal environment.

Run `python3 -B -m unittest discover -s tests -p 'test_*.py'` for extraction, safe-link, matching, blocked-source and deduplication regression checks. The local verification files in `.local/` are ignored and contain no contact details.

## Current focus: Python-only discovery

**This section supersedes the earlier multi-provider discovery setup.** My Job Shortlist now calls only `searchPythonJobs` and local match ranking. IndianAPI, Scrapestack, the JavaScript public LinkedIn scraper, LinkedIn search/MCP, JavaScript Greenhouse/Lever/SmartRecruiters discovery, imported-alert recommendations, and AI match reviews do not run in this flow. The Python worker still reads its own public portal pages and public employer career feeds. No paid scraping or AI service is used by it.

`NEXTROLE_EXTERNAL_INTEGRATIONS=paused` is configured locally and is the default. Portal search/authentication routes reject external work while paused, and AI configuration supplies no provider key so resume extraction stays local. UI entries for the paused services link back to Python search. Credentials and saved data remain intact. Email/account infrastructure and the local database are not job-data providers and remain available.

Legacy `?scrape=yes` query strings have no effect on discovery; the Scrapestack button and paid-provider statuses have been removed from the shortlist. The earlier multi-provider code remains in the repository for future work, but restoring integrations to the shortlist would require an explicit code change; toggling credentials alone cannot resume them. `NEXTROLE_EXTERNAL_INTEGRATIONS=enabled` is an explicit opt-in for the retained portal/AI entry points, not a switch back to multi-provider recommendations.

## Current search area: Chennai, India

The shortlist is temporarily scoped to **Chennai, India**, as requested. The location field is read-only; blank or stale `place` URL parameters cannot widen the search. Both the Python matcher and the app reject overseas, other-city and unspecified-location listings. Chennai/Madras and Greater Chennai Area are recognised; remote-in-India alone does not establish a Chennai opening.

The earlier worldwide results came from a blank UI location plus globally focused career boards, with location treated only as a ranking signal inside Python. Those global Greenhouse sources are now removed from the active Python source list. Naukri and Foundit receive the city token rather than a malformed `chennai-india` slug. SmartRecruiters sources use explicit `city=Chennai` and `country=in` filters. Blocked portals remain clearly reported.

The Python worker now also reads the public Chennai jobs page at `https://uxhack.co/jobs/l/chennai`. It decodes public JSON listing data without executing scripts, requires an active listing flag and a visible canonical job link, then fetches at most five relevant job detail pages using three threads. Details come from public Schema.org JobPosting records. These are third-party listing reports, not employer-confirmed availability; users should verify the source before applying. No job records or company names are seeded as results.

Live verification on 2026-11-23 returned five Chennai design-related listings from that source; the other readable local career feeds returned no role matches. A past zero-result sample was a coverage limitation, not proof that Chennai had no openings. Both Python and TypeScript tests cover strict Chennai filtering and blank-location behavior.

## Direct LinkedIn, Indeed and Naukri browser searches

The Python worker now supports normal JavaScript-rendered public search pages on LinkedIn, Indeed and Naukri. Use **Job source** in the shortlist filters to choose one site; a selected site is searched alone, with no substitute-source listings. `All public sources` retains the working Chennai sources as well. The portal choice is part of the cache key and pagination/filter URLs. Chennai scope remains enforced.

Install the optional browser dependency into a local environment: `python3 -m venv .local/scraper-venv`, then `.local/scraper-venv/bin/python -m pip install -r scripts/requirements-scraper.txt`. Set `PYTHON_EXECUTABLE=.local/scraper-venv/bin/python`, `PYTHON_JOB_BROWSER_ENABLED=true`, and optionally `PYTHON_BROWSER_EXECUTABLE` to an installed Chromium-compatible browser. This Mac uses the installed Brave executable. If no executable is supplied, install Chromium using `.local/scraper-venv/bin/python -m playwright install chromium`. Browser compatibility depends on the installed version; the default Playwright Chromium build is the supported baseline.

Rendering runs in fresh, isolated sessions without saved browser logins or cookies. It uses no stealth patches, proxy services, challenge solving or premium providers. Navigation is restricted to the selected portal's domain, heavy media assets are skipped, waits are bounded, and the browser closes after each attempt. HTTP 401/403/429/999 and challenge pages stop extraction. Search card and Schema.org parsing still validates posting domains, retains necessary job identifiers and deduplicates tracking links.

Live verification on 2026-11-23: Naukri and Indeed both returned HTTP 403 in normal browser rendering; LinkedIn navigation failed/timed out. No successful direct listings from those sites were claimed. Selecting these sources can therefore return zero with an explicit access error. Browser rendering fixes missing JavaScript support but does not guarantee portal access. Other scraping services and AI integrations remain paused.

## Google-indexed portal discovery (current)

LinkedIn, Indeed and Naukri discovery now uses Google result pages with site-restricted queries for Chennai design postings. The selected portal determines which Google query runs. The worker no longer attempts to fetch those blocked portal search pages in this mode. Other accessible Chennai sources remain under `All public sources`; external provider APIs and AI stay paused.

The parser accepts only recognised direct posting URLs for the selected portal, unwraps Google's `/url` links, rejects aggregate search pages and wrong-domain links, and requires Chennai evidence within the individual result block. Page-wide search text cannot establish a job's city. Extracted records carry `discovery=google`, the Google query URL and a search snippet. Full description stays empty, company is unspecified unless the result title clearly states it, and local matching assigns **Needs details**. Cards label these as **Google result · vacancy not verified**, not employer-confirmed openings.

Google queries run serially, at most one page per selected portal, and are cached by the app for 15 minutes. A Google challenge, consent screen or HTTP 403/429 stops subsequent Google queries in that run. No CAPTCHA solving, proxy service or challenge retries are implemented. The subprocess timeout is 60 seconds. Live verification on 2026-11-23 encountered a Google automated-traffic challenge; no live Google job results were claimed. Basic Google HTML also lacked readable result headings. Parser behavior is covered by fixture tests; successful ongoing discovery still depends on Google allowing access.

## Default discovery now skips blocked searches

The default `portal=local` mode searches the working Chennai board and the three city/country-filtered company career feeds. It does not visit Google or the blocked portal pages. This is now the default in both the Python command and the app. Choose **Chennai boards & company careers** in the source filter. Google-based portal discovery remains an optional explicit selection; `All sources, including Google` also opts into it. Other provider integrations remain paused.

## Portal results collected from your normal Brave session

For LinkedIn, Naukri, Monster.com and Foundit, the app now supports user-invoked collection from job results that are actually visible in Brave. This addresses the fact that unauthenticated automated sessions were blocked. It does not claim that server-side scraping has started working.

1. Open `brave://extensions`, enable Developer mode, choose **Load unpacked**, and select this project's `browser-connector` folder. If already loaded, reload the extension after this update.
2. Sign in to NextRole. Open a portal's Chennai job search in Brave using your normal portal session.
3. Click **Save to NextRole → Collect jobs**. The extension reads only rendered job cards currently in the viewport (up to 20), or the current individual posting. It does not collect cookies, passwords, private messages or full-page HTML.
4. A NextRole review page opens. Check the title, company, actual location and posting link, remove unwanted records, then import. Pending data travels in a URL fragment and stays in this tab's session storage until submission; it is not saved to the database before your confirmation.
5. Use the source filter to view **LinkedIn**, **Naukri**, **Monster Jobs**, or **Foundit**. These selected views use your reviewed imports and make no new portal/Google requests. The Python worker matches the actual captured records to your role/skills/experience and still excludes non-Chennai jobs. Default local discovery also includes matching reviewed imports.

The extension requests `activeTab` and `scripting`, invoked only after your click; it has no broad host permissions or background crawler. Missing card locations remain unspecified and need review, rather than being invented from the search query. The import route validates direct posting domains/IDs, canonicalises links, deduplicates per account, and records an audit event. Stored captures are private to the signed-in user; the worker loads up to 60 captures from the preceding 30 days. Imports retain their original portal label and are marked as browser-collected. Availability and requirements still need verification.

`/portal-import` provides the review and setup instructions. Replacing a browser extension requires the user's one-time browser action. Automatic bulk crawling of authenticated pages is not implemented. Direct Google discovery remains optional only for Indeed/All sources; the four portal-specific views above focus on genuine reviewed portal data.

### Automatic LinkedIn database discovery (Fantastic.jobs)

The Python shortlist now supports `fantastic-jobs/advanced-linkedin-job-search-api` independently of the paused legacy integrations. Configure server-only `APIFY_API_TOKEN`, an approved `APIFY_LINKEDIN_MAX_CHARGE_USD` greater than zero and at most 1, and `APIFY_LINKEDIN_ENABLED=true`. No token is bundled with the browser collector. No paid request runs with the default configuration.

Opening the default Chennai shortlist or selecting LinkedIn triggers a shared search for up to 50 Chennai UI/UX/product/experience design jobs across the active six-month database. The response is cached under ignored `.local/apify-linkedin` for 24 hours; this is refresh-on-visit, not an independent background schedule. No resumes, private profile fields, or recruiter-only add-on are sent. Python applies the existing profile matcher locally, requires a normalized Chennai/India job location, and validates LinkedIn posting URLs. Naukri and Foundit are not covered by this Actor.

A process lock and pre-request timestamp prevent concurrent/repeated paid requests; failed requests also wait 24 hours before retrying. Each run passes the approved maximum charge to Apify with automatic restarts disabled. Review Apify account spending limits as well. A timed-out run may have incurred charges; inspect its run history before manually clearing the cache. Provider availability, current prices and actual Chennai coverage require a live test with an authorized account.

### Current automatic sources: LinkedIn, Naukri and Indeed

The three user-selected actors are now integrated through `scripts/apify_jobs.py`: `vIGxjRrHqDTPuE6M4` (Fantastic.jobs LinkedIn database), `alpcnRV9YI9lYVPWk` (Muhammet Akkurt Naukri), and `MXLpngmVpE8WTESQr` (borderline Indeed). The third actor is Indeed, not Foundit. This supersedes the LinkedIn-only adapter described above.

Configure `APIFY_JOBS_ENABLED=true`, server-only `APIFY_API_TOKEN`, and `APIFY_JOBS_MAX_CHARGE_USD=0.10`. Other legacy integrations remain paused. Opening the default shortlist refreshes all three sources; choosing a portal refreshes that source. Runs start asynchronously and are polled on later visits; no manual import is needed. Successful results remain cached for 24h. Failed/aborted runs can supply partial results; failure statuses remain visible. A shared lock prevents simultaneous duplicate starts and monthly worst-case reservations cap this installation at $4.50/month. This cap does not cover other Apify usage, and deleting the ignored `.local/apify-jobs` directory resets the ledger. Use Apify Free and account limits as the account-wide safeguard.

Searches currently target Chennai UI/UX/product design roles; matching uses the signed-in user's local profile, with no resume sent to Apify. The worker validates posting domains and actual job locations and discards unrelated roles. These are refresh-on-visit searches, not an OS background schedule. Unknown location results are excluded. A ₹/salary field is not fabricated when missing.

### Client state and request security

Redux Toolkit manages transient notifications and RTK Query caches AI connection
status. The client provider creates a separate store per server request and browser
session; it does not persist resumes, credentials, or authentication tokens in Redux
or local storage. Connection checks reuse results briefly and share in-flight requests.

`src/proxy.ts` uses the Next.js 16 Proxy convention (the replacement for middleware).
It checks browser mutation origins and rejects missing or malformed session cookies
before private routes render. Route handlers still validate sessions against MongoDB
and enforce ownership. Private responses disable shared caching; static assets bypass
Proxy. Signed-out visitors are redirected to login before the workspace overview renders.

### Local redesign (not deployed)

- Job matching serves a private per-user snapshot immediately and refreshes providers
  after the response. Filters only use published metadata; missing salary/dates are
  not guessed. ATS match is weighted JD-keyword coverage against the saved resume,
  not an employer's proprietary ATS result. The JD dialog shows missing terms.
- Profile opens in view mode. `?edit=1` opens the existing save form; the Resumes tab
  previews owner-scoped PDF/image originals through a private inline endpoint.
- Kanban uses the original application states and scrape-by-URL form. Drag/drop and
  the accessible status selector persist through an authenticated, owner-scoped API.
- PDF resume processing renders up to six pages to bounded image payloads and lets
  Qwen perform all reading and field extraction. No `getText` or heuristic resume
  field pass runs on PDF uploads. Existing originals remain available. New DOCX
  resumes must be exported to PDF first; TXT and PNG/JPEG/WebP are supported.
- The purple top bar and streaming skeletons provide immediate navigation feedback.

Kanban integration check (isolated data): start the production build on port 3001
with `MONGODB_URI=mongodb://127.0.0.1:27017/?replicaSet=nextrole-local`,
`MONGODB_DB=nextrole_ui_verify`, `APP_URL=http://127.0.0.1:3001`, and
`SIGNUP_CODE=Spacebar`, then run `node tests/kanban-flow.cjs`. The script requires
an empty dedicated database, verifies status persistence and access controls, then
removes only that disposable database. No real user applications are used.

Country-aware local discovery now uses separate per-user search caches and passes submitted titles and locations to public sources. Naukri/Foundit are India-specific; Indeed and Glassdoor links use regional domains. We Work Remotely RSS is attributed and linked to the original posting. Restricted portals require a configured feed or browser import; direct search links are not imported results. Ollama embedding ranking is attempted during refresh and reports a fallback if the remote engine is unavailable. Lightning Always on is deliberately disabled because it requires a paid Studio. AventIQ's resume NER model requires text input and has not replaced image-based Qwen parsing.
