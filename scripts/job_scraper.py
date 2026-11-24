#!/usr/bin/env python3
"""Public job discovery and profile matching, with optional browser rendering."""
import argparse
import concurrent.futures
import hashlib
import html
from html.parser import HTMLParser
import json
import os
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urljoin, urlsplit, urlunsplit, parse_qs
from urllib.request import Request, build_opener, HTTPRedirectHandler

MAX_BYTES = 4_000_000
STOP = {'senior', 'junior', 'lead', 'staff', 'principal', 'and', 'with', 'the'}


def words(value):
    return re.findall(r'[a-z0-9+#]+', str(value).lower())


def plain(value):
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', html.unescape(str(value or '')))).strip()


def safe_url(value, base=None):
    if not isinstance(value, str):
        return None
    try:
        url = urlsplit(urljoin(base or '', value))
        if url.scheme != 'https' or not url.hostname or url.username or url.password or url.port:
            return None
        host = url.hostname.lower()
        if host in ('localhost', '0.0.0.0', '127.0.0.1', '::1') or re.fullmatch(r'[\d.]+', host):
            return None
        query = parse_qs(url.query)
        keep = {key: query[key][0] for key in ('jk', 'jl', 'jobListingId', 'gh_jid') if key in query}
        path = '/viewjob' if on_host(host, 'indeed.com') and 'jk' in keep else url.path
        if on_host(host, 'linkedin.com'):
            identifier = re.match(r'^/jobs/view/(?:[^/]+-)?(\d+)/?$', path)
            if identifier:
                path = '/jobs/view/' + identifier.group(1) + '/'
        return urlunsplit(('https', url.netloc, path, urlencode(keep), ''))
    except ValueError:
        return None


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch(url):
    # URLs are built by the source adapters, never taken from descriptions or profile fields.
    request = Request(url, headers={'User-Agent': 'NextRoleJobSearch/1.0', 'Accept': 'application/json,text/html'})
    with build_opener(NoRedirect).open(request, timeout=7) as response:
        body = response.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise ValueError('Response exceeds supported size')
        return body.decode('utf-8', errors='replace')


class BrowserSourceError(Exception):
    pass


def fetch_browser(url):
    """Render a public search page in an isolated browser; stop at access challenges."""
    try:
        from playwright.sync_api import sync_playwright, TimeoutError as BrowserTimeout
    except ImportError:
        raise BrowserSourceError('Browser rendering is not installed; run the scraper setup')
    hostname = urlsplit(url).hostname or ''
    if not any(on_host(hostname, domain) for domain in ('linkedin.com', 'indeed.com', 'naukri.com', 'google.com')):
        raise BrowserSourceError('Unsupported browser source')
    domain = next(domain for domain in ('linkedin.com', 'indeed.com', 'naukri.com', 'google.com') if on_host(hostname, domain))
    executable = os.environ.get('PYTHON_BROWSER_EXECUTABLE')
    options = {'headless': True, 'timeout': 10000}
    if executable:
        options['executable_path'] = executable
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(**options)
            try:
                context = browser.new_context()
                def route(request_route):
                    request = request_route.request
                    parsed = urlsplit(request.url)
                    if request.resource_type in ('image', 'media', 'font') or parsed.scheme not in ('https', 'data') or parsed.hostname in ('localhost', '127.0.0.1', '169.254.169.254', '::1'):
                        request_route.abort()
                    elif request.is_navigation_request() and request.frame == page.main_frame and not on_host(parsed.hostname or '', domain):
                        request_route.abort()
                    else:
                        request_route.continue_()
                page = context.new_page()
                page.route('**/*', route)
                response = page.goto(url, wait_until='domcontentloaded', timeout=18000)
                if response and response.status in (401, 403, 429, 999):
                    raise BrowserSourceError(f'HTTP {response.status}; portal restricted public browser access')
                title = page.title()
                if re.search(r'access denied|just a moment|captcha|verify (?:you are|your identity)|security check', title, re.I):
                    raise BrowserSourceError('Portal returned an access challenge; sign-in or human action may be required')
                try:
                    page.wait_for_selector("h3, a[href*='job-listings-'], [data-jk], a[href*='/jobs/view/'], [data-testid='jobsearch-ResultsList']", state='attached', timeout=6000)
                except BrowserTimeout:
                    pass
                content = page.content()
                if len(content) > MAX_BYTES:
                    raise BrowserSourceError('Rendered page exceeds supported size')
                return content
            finally:
                browser.close()
    except BrowserSourceError:
        raise
    except Exception as error:
        # Do not return browser internals, cookies or environment data to the app.
        raise BrowserSourceError('Browser navigation failed or timed out') from error


def job_record(title, company, location, url, description='', source=''):
    canonical = safe_url(url)
    if not canonical or not isinstance(title, str) or len(plain(title)) < 3:
        return None
    return {'id': hashlib.sha256(canonical.encode()).hexdigest()[:24],
            'title': plain(title)[:300], 'company': plain(company)[:200] or 'Company unspecified',
            'location': plain(location)[:200] or 'Location unspecified', 'url': canonical,
            'description': plain(description)[:18000], 'source': source}


class Node:
    def __init__(self, tag='', attrs=None, parent=None):
        self.tag, self.attrs, self.parent, self.children, self.data = tag, dict(attrs or []), parent, [], []

    def text(self):
        return plain(' '.join(self.data + [child.text() for child in self.children]))

    def descend(self):
        for child in self.children:
            yield child
            yield from child.descend()


class Page(HTMLParser):
    def __init__(self, content):
        super().__init__(convert_charrefs=True)
        self.root = self.current = Node()
        self.feed(content)

    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs, self.current)
        self.current.children.append(node)
        if tag not in ('br', 'img', 'meta', 'link', 'input', 'hr', 'source', 'wbr', 'area', 'embed', 'param', 'col', 'base'):
            self.current = node

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if self.current.tag == tag:
            self.current = self.current.parent

    def handle_endtag(self, tag):
        node = self.current
        while node.parent:
            if node.tag == tag:
                self.current = node.parent
                return
            node = node.parent

    def handle_data(self, data):
        self.current.data.append(data)


def on_host(host, domain):
    return host == domain or host.endswith('.' + domain)


def posting_link(url, domain, base):
    canonical = safe_url(url, base)
    if not canonical or not on_host(urlsplit(canonical).hostname, domain):
        return None
    parsed = urlsplit(canonical)
    path, query = parsed.path, parse_qs(parsed.query)
    valid = ((domain == 'linkedin.com' and re.match(r'^/jobs/view/(?:[^/]+-)?\d+/?$', path)) or
             (domain == 'naukri.com' and re.match(r'^/job-listings-[^/]+-\d{6,}/?$', path)) or
             (domain == 'indeed.com' and path == '/viewjob' and query.get('jk')) or
             (domain == 'glassdoor.co.in' and re.match(r'^/(?:job-listing/[^/]+|partner/jobListing.htm)/?$', path) and (query.get('jl') or query.get('jobListingId'))) or
             (domain == 'foundit.in' and re.match(r'^/(?:job|job-detail)/[^/]+/?$', path)) or
             (domain == 'monster.com' and re.match(r'^/(?:job|job-openings)/[^/]+/?$', path)) or
             (domain == 'uxhack.co' and re.fullmatch(r'/company/[^/]+/jobs/[^/]+', path)))
    return canonical if valid else None


def parse_page(content, base, domain, source):
    page = Page(content)
    nodes = list(page.root.descend())
    titles = ' '.join(node.text() for node in nodes if node.tag == 'title')
    if re.search(r'access denied|just a moment|captcha|verify (?:you are|your identity)|security check', titles, re.I) or any(node.attrs.get('id') in ('challenge-form', 'captcha') for node in nodes):
        return [], 'Access challenge; no bypass attempted'
    jobs = {}

    def put(title, company, location, url, description=''):
        link = posting_link(url, domain, base)
        job = job_record(title, company, location, link, description, source) if link else None
        if job and len(jobs) < 100:
            if job['url'] not in jobs or len(job['description']) > len(jobs[job['url']]['description']):
                jobs[job['url']] = job

    def walk(value, depth=0):
        if depth > 12:
            return
        if isinstance(value, list):
            for item in value[:500]:
                walk(item, depth + 1)
        elif isinstance(value, dict):
            types = value.get('@type', [])
            if isinstance(types, str):
                types = [types]
            if 'JobPosting' in types:
                company = value.get('hiringOrganization') or {}
                locations = value.get('jobLocation') or []
                if not isinstance(locations, list):
                    locations = [locations]
                places = []
                for place in locations:
                    address = place.get('address', {}) if isinstance(place, dict) else {}
                    if isinstance(address, dict):
                        places.append(', '.join(str(address[key]) for key in ('addressLocality', 'addressRegion', 'addressCountry') if isinstance(address.get(key), str)))
                if value.get('jobLocationType') == 'TELECOMMUTE':
                    places.append('Remote')
                put(value.get('title'), company.get('name') if isinstance(company, dict) else '', ' · '.join(places), value.get('url') or value.get('@id'), value.get('description'))
            for item in value.values():
                if isinstance(item, (dict, list)):
                    walk(item, depth + 1)

    for node in nodes:
        if node.tag == 'script' and node.attrs.get('type') == 'application/ld+json':
            try:
                walk(json.loads(''.join(node.data)))
            except (ValueError, TypeError):
                pass
    # Extract known card fields; never treat a short card excerpt as complete requirements.
    for node in nodes:
        if node.tag != 'a' or not posting_link(node.attrs.get('href'), domain, base):
            continue
        card = node.parent
        for _ in range(4):
            if not card or not card.parent:
                break
            marker = ' '.join([card.attrs.get('class', ''), card.attrs.get('data-test', ''), card.attrs.get('data-testid', '')])
            if re.search(r'job.?card|job.?tuple|job.?listing|job_seen_beacon|base.?card|result.?card', marker, re.I):
                break
            card = card.parent
        if not card:
            continue
        descendants = list(card.descend())
        def field(pattern):
            return next((item.text() for item in descendants if re.search(pattern, ' '.join([item.attrs.get('class', ''), item.attrs.get('data-test', ''), item.attrs.get('data-testid', '')]), re.I)), '')
        title = field(r'base-search-card__title|job.?title') or node.text()
        put(title, field(r'comp-name|companyName|company-name|employer-name|base-search-card__subtitle'),
            field(r'locWdth|companyLocation|text-location|emp-location|job-search-card__location|job.?location'), node.attrs.get('href'))
    return list(jobs.values()), 'Available' if jobs else 'No readable listings; page may need JavaScript or sign-in'


def parse_google_results(content, base, domain, source):
    """Discover indexed posting links, not verified vacancies or full descriptions."""
    page = Page(content)
    nodes = list(page.root.descend())
    visible = ' '.join(node.text() for node in nodes if node.tag in ('body', 'title'))
    if re.search(r'unusual traffic|automated queries|not a robot|recaptcha|verify (?:you are|your identity)|access denied', visible, re.I) or any('captcha' in node.attrs.get('src', '').lower() or node.attrs.get('id') == 'captcha-form' for node in nodes):
        return [], 'Google returned an automated-traffic challenge; no results imported'
    if 'Before you continue to Google' in visible:
        return [], 'Google requires a consent choice in a normal browser'
    jobs = {}
    for heading in nodes:
        if heading.tag != 'h3':
            continue
        link = heading.parent
        for _ in range(4):
            if not link or link.tag == 'a':
                break
            link = link.parent
        if not link or link.tag != 'a':
            continue
        href = link.attrs.get('href', '')
        parsed = urlsplit(urljoin(base, href))
        if on_host(parsed.hostname or '', 'google.com') and parsed.path == '/url':
            query = parse_qs(parsed.query)
            href = (query.get('q') or query.get('url') or [''])[0]
        posting = posting_link(href, domain, base)
        if not posting:
            continue
        card = link
        for _ in range(6):
            parent = card.parent
            if not parent or parent.tag in ('body', 'html'):
                break
            headings = sum(node.tag == 'h3' for node in parent.descend())
            if headings != 1 or len(parent.text()) > 5000 or any(item.tag in ('form', 'input', 'header') for item in parent.descend()):
                break
            card = parent
            if set(card.attrs.get('class', '').split()).intersection(('g', 'MjjYud')):
                break
        snippet = card.text()
        # Evidence must come from this result, never from the Google query or page header.
        if not location_matches(snippet, 'Chennai, India'):
            continue
        title = heading.text()
        company = ''
        hiring = re.match(r'^(.+?)\s+hiring\s+(.+?)\s+in\s+Chennai\b', title, re.I)
        at_company = re.match(r'^(.+?)\s+at\s+(.+?)(?:\s+[—|]\s+|$)', title, re.I)
        if hiring:
            company, title = hiring.group(1), hiring.group(2)
        elif at_company:
            title, company = at_company.group(1), at_company.group(2)
        title = re.sub(r'\s*[-|]\s*(?:LinkedIn(?: Jobs)?|Indeed(?:\.com)?|Naukri(?:\.com)?)\s*$', '', title, flags=re.I)
        place = re.search(r'\b(?:Greater\s+)?Chennai(?:\s+Area|(?:,?\s+Tamil\s*Nadu)?(?:,?\s+India)?)', snippet, re.I)
        job = job_record(title, company, place.group(0) if place else 'Chennai', posting, '', source)
        if job:
            job.update({'searchSnippet': snippet[:1200], 'discovery': 'google', 'discoveryUrl': base})
            jobs[job['url']] = job
    return list(jobs.values())[:10], 'Available' if jobs else 'No readable indexed Chennai posting links; this does not prove there are no vacancies'


def location_matches(location, requested='Chennai, India'):
    text = str(location or '').lower()
    if re.search(r'\b(chennai|madras)\b', requested, re.I):
        if not re.search(r'\b(chennai|madras)\b', text):
            return False
        india = re.search(r'\b(india|in|tamil\s*nadu|tamilnadu)\b', text)
        foreign = re.search(r'\b(united states|usa|us|united kingdom|uk|canada|germany|australia|singapore|tennessee)\b', text)
        return bool(india or not foreign)
    terms = [part.strip().lower() for part in requested.split(',') if part.strip() and part.strip().lower() != 'india']
    return bool(terms and all(re.search(r'\b' + re.escape(term) + r'\b', text) for term in terms))


def parse_uxhack(content, base):
    """Read public rendered listing data as JSON, without executing page scripts."""
    page = Page(content)
    nodes = list(page.root.descend())
    links = {}
    for node in nodes:
        if node.tag != 'a':
            continue
        url = safe_url(node.attrs.get('href'), base)
        if url and on_host(urlsplit(url).hostname, 'uxhack.co') and re.fullmatch(r'/company/[^/]+/jobs/[^/]+', urlsplit(url).path):
            links[urlsplit(url).path.split('/')[-1]] = url
    decoder = json.JSONDecoder()
    jobs = {}
    for node in nodes:
        if node.tag != 'script':
            continue
        script = ''.join(node.data)
        for marker in re.finditer(r'self\.__next_f\.push\(', script):
            try:
                chunk, _ = decoder.raw_decode(script[marker.end():])
            except ValueError:
                continue
            if not isinstance(chunk, list) or len(chunk) < 2 or not isinstance(chunk[1], str):
                continue
            for item in re.finditer(r'\{"id":\s*"[^\"]+",\s*"job_designation":', chunk[1]):
                try:
                    row, _ = decoder.raw_decode(chunk[1][item.start():])
                except ValueError:
                    continue
                if row.get('job_status') != 1 or row.get('slug') not in links:
                    continue
                company = row.get('company') or {}
                job = job_record(row.get('job_designation'), company.get('company_name') if isinstance(company, dict) else '', row.get('job_location'), links[row['slug']], '', 'UXHack Chennai')
                if job:
                    jobs[job['url']] = job
    return list(jobs.values()), 'Available' if jobs else 'No readable active listings; page structure may have changed'


def assess(job, profile):
    if not location_matches(job.get('location'), profile.get('location') or 'Chennai, India'):
        return None
    target = ' '.join(words(profile.get('role', '')))
    title = ' '.join(words(job['title']))
    terms = set(words(target)) - STOP
    overlap = terms.intersection(words(title))
    design_pattern = r'\b(?:ui|ux|interaction|visual|user experience|experience)\b.*\bdesign(?:er)?\b|\bproduct\s+design(?:er)?\b'
    design = bool(re.search(design_pattern, target))
    title_design = bool(re.search(design_pattern, title)) and not re.search(r'\b(?:people partners?|recruit|talent|sales|industrial|mechanical|fashion)\b', title)
    wrong_family = design and not title_design
    skills = [item.strip() for item in re.split(r'[,;|\n]', profile.get('skills', '')) if 2 <= len(item.strip()) <= 60][:80]
    body = ' ' + ' '.join(words(job['description'])) + ' '
    matched = [skill for skill in skills if ' ' + ' '.join(words(skill)) + ' ' in body]
    if wrong_family or not (overlap or (design and title_design) or len(matched) >= 2):
        return None
    # Decimal/range boundaries prevent 2.8 years from being read as 8 years.
    number = r'(?<![\d.])(\d{1,2}(?:\.\d+)?)'
    patterns = [number + r'(?:\s*[-–]\s*\d{1,2}(?:\.\d+)?)?\+?\s+years?\s+(?:of\s+)?(?:[\w-]+\s+){0,4}experience\b',
                r'\bexperience\s*[:–-]\s*' + number + r'(?:\s*[-–]\s*\d{1,2}(?:\.\d+)?)?\+?\s+years?\b']
    minimum = [float(value) for pattern in patterns for value in re.findall(pattern, job['description'], re.I)]
    required = max(minimum) if minimum else None
    years = profile.get('years')
    years = years if isinstance(years, (int, float)) and not isinstance(years, bool) and 0 <= years <= 99 else None
    gaps = []
    if re.search(r'\b(senior|lead|staff|principal)\b', target) and re.search(r'\b(freshers?|junior|intern|entry level)\b', title):
        gaps.append('Posting targets a more junior role')
    if years is not None and required is not None and required > years:
        gaps.append(f'Posting asks for {required}+ years; profile states {years}')
    unknowns = ['Salary and joining timeline need verification']
    if not job['description']:
        unknowns.append('Full requirements not supplied')
    if required is None or years is None:
        unknowns.append('Experience comparison is incomplete')
    location = profile.get('location', '').strip()
    location_match = location_matches(job['location'], location or 'Chennai, India')
    if location and not location_match:
        unknowns.append('Location eligibility is not confirmed')
    priority = 'Lower priority' if gaps else 'Needs details' if not job['description'] else 'Review first' if len(matched) >= 2 and years is not None and required is not None and (not location or location_match) else 'Worth exploring'
    rank = {'Review first': 300, 'Worth exploring': 200, 'Needs details': 100, 'Lower priority': 0}[priority] + len(matched) + (15 if location_match else 0)
    return {**job, 'minimumYears': required, 'matchingSkills': matched, 'score': rank,
            'match': {'priority': priority, 'reasons': ([f'Title overlaps your target role: {profile.get("role", "")}'] if overlap or title_design else []) + ([f'Skills mentioned: {", ".join(matched[:5])}'] if matched else []), 'gaps': gaps, 'unknowns': unknowns}}


def sources(profile):
    role, location = profile.get('role', '')[:150], profile.get('location', '')[:100]
    city = 'Chennai' if re.search(r'\b(chennai|madras)\b', location, re.I) else location
    slug = lambda value: re.sub(r'[^a-z0-9]+', '-', value.lower()).strip('-')
    portal = profile.get('portal', 'local')
    if portal not in ('local', 'all', 'linkedin', 'indeed', 'naukri', 'monster', 'foundit'):
        raise ValueError('Unsupported portal selection')
    if portal in ('linkedin', 'naukri', 'monster', 'foundit') or (portal == 'indeed' and os.environ.get('APIFY_JOBS_ENABLED') == 'true'):
        return
    search_role = 'UI UX Designer' if re.search(r'\b(ui|ux)\b', role, re.I) else ' '.join(word for word in words(role) if word not in STOP)
    role_query = '("UI UX Designer" OR "UX Designer" OR "Product Designer")' if re.search(r'\b(ui|ux|design)\b', search_role, re.I) else '"' + search_role.replace('"', '') + '"'
    selected = [
        ('linkedin', 'LinkedIn', 'linkedin.com', 'site:linkedin.com/jobs/view/'),
        ('naukri', 'Naukri', 'naukri.com', 'site:naukri.com/job-listings-'),
        ('indeed', 'Indeed', 'indeed.com', 'site:indeed.com/viewjob'),
    ]
    for identifier, name, domain, site in selected:
        if (portal == 'all' or portal == identifier) and os.environ.get('APIFY_JOBS_ENABLED') != 'true':
            query = site + ' ' + role_query + ' "Chennai"'
            yield ('Google · ' + name, 'google', domain, 'https://www.google.com/search?' + urlencode({'q': query, 'num': 10}))
    if portal not in ('local', 'all'):
        return
    if portal == 'all':
        yield ('Glassdoor public', 'page', 'glassdoor.co.in', 'https://www.glassdoor.co.in/Job/jobs.htm?' + urlencode({'sc.keyword': role + ' ' + location}))
        yield ('Foundit public', 'page', 'foundit.in', 'https://www.foundit.in/srp/results?' + urlencode({'query': role, 'locations': city}))
    if not re.search(r'\b(chennai|madras)\b', location, re.I):
        return
    yield ('UXHack Chennai', 'uxhack', 'uxhack.co', 'https://uxhack.co/jobs/l/chennai')
    for board, company in [('Freshworks', 'Freshworks'), ('BoschGroup', 'Bosch'), ('Sutherland', 'Sutherland')]:
        query = 'design' if re.search(r'\b(?:ui|ux|product|interaction|visual)\b.*design', ' '.join(words(role))) else ' '.join(word for word in words(role) if word not in STOP)
        yield (company + ' careers', 'smart', company, f'https://api.smartrecruiters.com/v1/companies/{board}/postings?' + urlencode({'limit': 100, 'q': query, 'destination': 'PUBLIC', 'city': 'Chennai', 'country': 'in'}))


def collect(source, profile):
    name, kind, context, url = source
    try:
        raw = fetch_browser(url) if kind == "browser" or (kind == "google" and os.environ.get("PYTHON_JOB_BROWSER_ENABLED") == "true") else fetch(url)
        if kind == 'google':
            jobs, status = parse_google_results(raw, url, context, name)
        elif kind == 'uxhack':
            jobs, status = parse_uxhack(raw, url)
        elif kind in ('page', 'browser'):
            jobs, status = parse_page(raw, url, context, name)
        else:
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError('Unsupported response')
            rows = data.get('jobs' if kind == 'greenhouse' else 'content')
            if not isinstance(rows, list):
                raise ValueError('Unsupported response')
            jobs = []
            for row in rows[:1000]:
                if not isinstance(row, dict):
                    continue
                loc = row.get('location') or {}
                if kind == 'greenhouse':
                    job = job_record(row.get('title'), context, loc.get('name', '') if isinstance(loc, dict) else '', row.get('absolute_url'), row.get('content'), name)
                else:
                    place = ', '.join(str(loc[key]) for key in ('city', 'region', 'country') if isinstance(loc, dict) and loc.get(key))
                    # Search endpoints do not supply complete descriptions.
                    job = job_record(row.get('name'), context, place, f'https://jobs.smartrecruiters.com/{url.split("/companies/")[1].split("/")[0]}/{row.get("id", "")}', '', name)
                if job:
                    job['postingId'] = str(row.get('id', ''))
                    jobs.append(job)
            status = 'Available'
        matches = [matched for job in jobs if (matched := assess(job, profile))]
        if kind == 'uxhack':
            def enrich(job):
                try:
                    detail, _ = parse_page(fetch(job['url']), job['url'], 'uxhack.co', name)
                    found = next((item for item in detail if item['url'] == job['url']), None)
                    return assess(found, profile) if found else job
                except (HTTPError, URLError, TimeoutError, OSError, ValueError, TypeError, RecursionError):
                    return job
            with concurrent.futures.ThreadPoolExecutor(max_workers=3) as details:
                enriched = list(details.map(enrich, matches[:5]))
            matches = [job for job in enriched if job] + matches[5:]
        if kind in ('smart', 'greenhouse'):
            # Enrich at most two relevant postings using the documented public detail endpoint.
            matches.sort(key=lambda job: profile.get('location', '').lower() not in job['location'].lower())
            for index, matched in enumerate(matches[:2 if kind == 'smart' else 1]):
                posting_id = matched.get('postingId', '')
                if not re.fullmatch(r'[a-zA-Z0-9-]{1,100}', posting_id):
                    continue
                try:
                    detail = json.loads(fetch(url.split('?')[0] + '/' + posting_id))
                    sections = detail.get('jobAd', {}).get('sections', {})
                    if kind == 'greenhouse':
                        description = detail.get('content', '')
                    elif isinstance(sections, dict):
                        description = ' '.join(section.get('text', '') for section in sections.values() if isinstance(section, dict) and isinstance(section.get('text'), str))
                    else:
                        description = ''
                    if description:
                        updated = assess({**matched, 'description': plain(description)[:18000]}, profile)
                        if updated:
                            matches[index] = updated
                except (HTTPError, URLError, TimeoutError, OSError, ValueError, TypeError, AttributeError):
                    pass
        return {'source': name, 'status': status, 'scanned': len(jobs), 'matched': len(matches)}, matches
    except BrowserSourceError as error:
        return {'source': name, 'status': str(error), 'scanned': 0, 'matched': 0}, []
    except HTTPError as error:
        return {'source': name, 'status': f'HTTP {error.code}; public access unavailable' if error.code in (401, 403, 429, 999) else f'HTTP {error.code}; source unavailable', 'scanned': 0, 'matched': 0}, []
    except (URLError, TimeoutError, OSError):
        return {'source': name, 'status': 'Connection failed or timed out', 'scanned': 0, 'matched': 0}, []
    except (ValueError, TypeError, RecursionError):
        return {'source': name, 'status': 'Unsupported source response', 'scanned': 0, 'matched': 0}, []


def search(profile):
    if not isinstance(profile, dict) or not isinstance(profile.get('role'), str) or not profile['role'].strip():
        raise ValueError('Provide a target role in the profile')
    for field in ('skills', 'location'):
        if not isinstance(profile.get(field, ''), str):
            raise ValueError(f'{field} must be text')
    profile = {**profile, 'location': profile.get('location', '').strip() or 'Chennai, India'}
    jobs, reports = {}, []
    captured = profile.get('capturedJobs') or []
    selected = profile.get('portal', 'local')
    names = {'linkedin': 'LinkedIn', 'naukri': 'Naukri', 'monster': 'Monster Jobs', 'foundit': 'Foundit'}
    groups = {name: [] for name in names.values()}
    for row in captured[:60] if isinstance(captured, list) else []:
        if not isinstance(row, dict):
            continue
        url = safe_url(row.get('url'))
        host = urlsplit(url).hostname if url else ''
        identifier = next((key for key, domain in [('linkedin', 'linkedin.com'), ('naukri', 'naukri.com'), ('monster', 'monster.com'), ('foundit', 'foundit.in')] if on_host(host or '', domain)), None)
        if not identifier or (selected not in ('local', 'all') and selected != identifier):
            continue
        domain = 'foundit.in' if identifier == 'foundit' else 'linkedin.com' if identifier == 'linkedin' else 'naukri.com' if identifier == 'naukri' else 'monster.com'
        if not posting_link(url, domain, url):
            continue
        job = job_record(row.get('title'), row.get('company'), row.get('location'), url, row.get('description'), names[identifier] + ' · your browser')
        if job:
            job['discovery'] = 'browser'
            groups[names[identifier]].append(job)
    for name, rows in groups.items():
        if not rows and (names.get(selected) != name or (selected in ('linkedin', 'naukri') and os.environ.get('APIFY_JOBS_ENABLED') == 'true')):
            continue
        matches = [matched for row in rows if (matched := assess(row, profile))]
        reports.append({'source': name + ' · your browser', 'status': 'Available' if rows else 'Collect visible jobs from this portal in Brave, then review and import them', 'scanned': len(rows), 'matched': len(matches)})
        for job in matches:
            jobs[job['url']] = job
    try:
        from scripts.apify_jobs import load_rows, normalize, ACTORS
    except ModuleNotFoundError:
        from apify_jobs import load_rows, normalize, ACTORS
    if os.environ.get('APIFY_JOBS_ENABLED') == 'true':
        for portal in ACTORS:
            if selected not in ('local', 'all', portal):
                continue
            rows, status = load_rows(portal, profile)
            matches = [matched for row in normalize(portal, rows, job_record, posting_link, profile["location"]) if (matched := assess(row, profile))]
            reports.append({'source': ACTORS[portal][1], 'status': status, 'scanned': len(rows), 'matched': len(matches)})
            for job in matches:
                jobs[job['url']] = job
    targets = list(sources(profile))
    results = []
    google_block = None
    for source in (source for source in targets if source[1] == 'google'):
        if google_block:
            results.append(({'source': source[0], 'status': google_block + '; additional query not attempted', 'scanned': 0, 'matched': 0}, []))
            continue
        result = collect(source, profile)
        results.append(result)
        if re.search(r'challenge|HTTP (?:403|429)|consent', result[0]['status'], re.I):
            google_block = result[0]['status']
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results.extend(pool.map(lambda source: collect(source, profile), [source for source in targets if source[1] != 'google']))
    for report, matches in results:
        reports.append(report)
        for job in matches:
            previous = jobs.get(job['url'])
            if not previous or len(job['description']) > len(previous['description']):
                jobs[job['url']] = job
    ordered = sorted(jobs.values(), key=lambda job: (-job['score'], job['title']))
    for job in ordered:
        job.pop('postingId', None)
    return {'jobs': ordered[:100], 'sources': reports, 'totalMatched': len(ordered)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profile', help='Path to a JSON profile; otherwise read JSON from stdin')
    args = parser.parse_args()
    try:
        if args.profile:
            with open(args.profile, encoding='utf-8') as handle:
                profile = json.load(handle)
        else:
            profile = json.loads(sys.stdin.read(500000))
        print(json.dumps(search(profile)))
    except (ValueError, OSError) as error:
        print(json.dumps({'error': str(error), 'jobs': [], 'sources': []}))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
