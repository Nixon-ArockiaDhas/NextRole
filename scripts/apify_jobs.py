"""Automatic, capped Chennai searches in the three user-selected Apify actors."""
import copy
import hashlib
import fcntl
import json
import os
from pathlib import Path
import re
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError

ACTORS = {
    'linkedin': ('vIGxjRrHqDTPuE6M4', 'LinkedIn · Fantastic.jobs', {
        'timeRange': '6m', 'limit': 20, 'titleSearch': ['UX Designer', 'UI Designer', 'Product Designer', 'Experience Designer', 'Interaction Designer'],
        'locationSearch': ['Chennai, Tamil Nadu, India'], 'descriptionType': 'text', 'recruiterOnly': False}),
    'naukri': ('alpcnRV9YI9lYVPWk', 'Naukri · Apify', {
        'jobBoard': 'naukri', 'keyword': 'ui ux designer', 'cities': ['183'], 'maxJobs': 50, 'fetchDetails': True, 'sortBy': 'date'}),
    'indeed': ('MXLpngmVpE8WTESQr', 'Indeed · Apify', {
        'country': 'in', 'query': 'UI UX Designer', 'location': 'Chennai, Tamil Nadu', 'maxRows': 10,
        'radius': '0', 'sort': 'date', 'enableUniqueJobs': True, 'includeSimilarJobs': False}),
}
ROOT = Path(__file__).resolve().parent.parent / '.local' / 'apify-jobs'


def api(path, token, body=None):
    request = Request('https://api.apify.com/v2/' + path, data=json.dumps(body).encode() if body is not None else None,
                      headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    with urlopen(request, timeout=12) as response:
        raw = response.read(4_000_001)
    if len(raw) > 4_000_000:
        raise ValueError('Response too large')
    return json.loads(raw)


def search_input(portal, profile=None):
    body = copy.deepcopy(ACTORS[portal][2])
    if not profile:
        return body, portal
    role = profile.get('role', '').strip()[:150]
    location = profile.get('location', '').strip()[:100] or 'Chennai, India'
    city = location.split(',')[0].strip()
    # Reuse the initial design dataset for the original Chennai design search.
    if city.lower() in ('chennai', 'madras') and re.fullmatch(r'(senior\s+)?ui[ /]*ux designer', role, re.I):
        return body, portal
    if portal == 'linkedin':
        body.update(titleSearch=[role], locationSearch=[location])
    elif portal == 'indeed':
        body.update(query=role, location=location)
    else:
        slug = lambda value: re.sub(r'[^a-z0-9]+', '-', value.lower()).strip('-')
        body.pop('cities', None)
        body.update(keyword=role, searchUrl='https://www.naukri.com/' + slug(role) + '-jobs-in-' + slug(city))
    key = portal + '-' + hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()[:16]
    return body, key


def load_rows(portal, profile=None):
    body, cache_key = search_input(portal, profile)
    if os.environ.get('APIFY_JOBS_ENABLED') != 'true':
        return [], 'Automatic search is not configured'
    token = os.environ.get('APIFY_API_TOKEN', '').strip()
    try:
        budget = float(os.environ.get('APIFY_JOBS_MAX_CHARGE_USD', '0'))
        if not token or not 0 < budget <= 0.10:
            raise ValueError()
    except ValueError:
        return [], 'Automatic search needs a server token and a per-run cap up to $0.10'
    ROOT.mkdir(parents=True, exist_ok=True)
    with (ROOT / 'refresh.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            try:
                current = json.loads((ROOT / (cache_key + '.json')).read_text())
                return current.get('rows', []), current.get('status', 'Refreshing')
            except (OSError, ValueError):
                return [], 'Another source is refreshing; refresh this page shortly'
        cache = ROOT / (cache_key + '.json')
        try:
            saved = json.loads(cache.read_text())
        except (OSError, ValueError):
            saved = {}
        now = time.time()
        rows = saved.get('rows', [])
        pending = saved.get('runId')
        if not pending and now - saved.get('at', 0) < 86400:
            return rows, saved.get('status', 'Cached jobs')
        try:
            if not pending:
                # Reserve worst-case spending before starting, including uncertain network outcomes.
                ledger_path = ROOT / ('budget-' + time.strftime('%Y-%m', time.gmtime()) + '.json')
                try:
                    spent = float(json.loads(ledger_path.read_text())['reserved'])
                except (OSError, ValueError, KeyError):
                    spent = 0
                if spent + budget > 4.50 + 0.00001:
                    return rows, 'Monthly $4.50 app cap reached; cached jobs retained'
                ledger_path.write_text(json.dumps({'reserved': round(spent + budget, 4)}))
                saved.update(at=now, status='Refresh starting; no automatic retry for 24 hours')
                cache.write_text(json.dumps(saved))
                actor = ACTORS[portal][0]
                query = urlencode({'timeout': 120, 'maxTotalChargeUsd': budget, 'restartOnError': 'false'})
                run = api('acts/' + actor + '/runs?' + query, token, body)['data']
                saved['runId'] = run['id']
                saved['status'] = 'Automatic search is running; refresh shortly'
                cache.write_text(json.dumps(saved))
            else:
                run = api('actor-runs/' + pending, token)['data']
            if run['status'] in ('SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT') and run.get('defaultDatasetId'):
                dataset = api('datasets/' + run['defaultDatasetId'] + '/items?clean=true&format=json&limit=50', token)
                if not isinstance(dataset, list) or any(not isinstance(row, dict) for row in dataset):
                    raise ValueError('Invalid dataset')
                # Save only public listing fields used by the matcher, not recruiter contact data.
                allowed = {'date_posted','datePublished','createdDate','title','organization','url','description_text','locations_derived','jobTitle','companyName','company','location','locations','jobUrl','jobLink','link','description','jobDescription','jobDetails','titleText','jobKey','descriptionText','jobkey','jdURL','placeholders','staticUrl','staticCompanyName','companyDetail'}
                cleaned = []
                for row in dataset:
                    details = row.get('jobDetails') if isinstance(row.get('jobDetails'), dict) else row
                    item = {k:v for k,v in details.items() if k in allowed and k != 'companyDetail'}
                    if isinstance(details.get('companyDetail'), dict):
                        item['companyName'] = details['companyDetail'].get('name', '')
                    cleaned.append(item)
                saved.update(rows=cleaned,
                             at=now, status='Automatic search refreshed ' + time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime()))
                if run['status'] != 'SUCCEEDED':
                    saved['status'] += '; partial results, provider stopped at its run limit'
                saved.pop('runId', None)
            elif run['status'] in ('FAILED', 'ABORTED', 'TIMED-OUT'):
                saved.pop('runId', None)
                saved.update(at=now, status='Provider run ' + run['status'].lower() + '; cached jobs retained, next attempt in 24 hours')
        except HTTPError as error:
            saved['status'] = 'Apify HTTP ' + str(error.code) + '; check actor access, credits and input. Cached jobs retained'
        except Exception:
            saved['status'] = 'Provider connection failed; cached jobs retained. Check source status on your next visit'
        cache.write_text(json.dumps(saved))
        return saved.get('rows', []), saved.get('status', 'Refresh pending')


def normalize(portal, rows, job_record, posting_link, requested="Chennai, India"):
    jobs = []
    for row in rows:
        if isinstance(row.get('jobDetails'), dict):
            row = row['jobDetails']
        url = row.get('url') or row.get('jobUrl') or row.get('jobLink') or row.get('link') or row.get('jdURL') or row.get('staticUrl')
        if isinstance(url, str) and url.startswith('/') and portal == 'naukri':
            url = 'https://www.naukri.com' + url
        if not url and portal == 'indeed' and (row.get('jobKey') or row.get('jobkey')):
            url = 'https://in.indeed.com/viewjob?' + urlencode({'jk': row.get('jobKey') or row.get('jobkey')})
        domain = {'linkedin': 'linkedin.com', 'naukri': 'naukri.com', 'indeed': 'indeed.com'}[portal]
        if not isinstance(url, str) or not posting_link(url, domain, url):
            continue
        if portal == 'linkedin':
            locations = row.get('locations_derived') or []
            labels = []
            for loc in locations:
                if isinstance(loc, str):
                    labels.append(loc)
                elif isinstance(loc, dict):
                    labels.append(', '.join(str(loc.get(k, '')) for k in ('city', 'admin', 'country') if loc.get(k)))
            place = '; '.join(labels)
        else:
            place = row.get('location') or row.get('locations') or ''
            if isinstance(place, dict):
                place = place.get('formattedAddress') or place.get('formattedAddressLong') or place.get('fullAddress') or place.get('city') or ''
            if isinstance(place, list):
                place = ', '.join(p if isinstance(p, str) else str(p.get('label', '')) for p in place if isinstance(p, (str, dict)))
            if not isinstance(place, str):
                continue
        terms = [part.strip().lower() for part in requested.split(",") if part.strip()]
        if not place or not all(re.search(r"\b" + re.escape(term) + r"\b", place, re.I) for term in terms if term != "india"):
            continue
        company = row.get('organization') or row.get('companyName') or row.get('company') or row.get('staticCompanyName') or row.get('companyDetail') or ''
        if isinstance(company, dict):
            company = company.get('name', '')
        job = job_record(row.get('title') or row.get('jobTitle') or row.get('titleText'), company, place, url,
                         row.get('description_text') or row.get('descriptionText') or row.get('description') or row.get('jobDescription') or '', ACTORS[portal][1])
        if job:
            from datetime import datetime, timezone
            value = row.get('date_posted') or row.get('datePublished') or row.get('createdDate')
            try:
                if isinstance(value, (int, float)) or (isinstance(value, str) and value.isdigit()):
                    stamp = float(value)
                    date = datetime.fromtimestamp(stamp / 1000 if stamp > 100000000000 else stamp, timezone.utc)
                else:
                    date = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
                    if date.tzinfo is None:
                        date = date.replace(tzinfo=timezone.utc)
                job['postedAt'] = date.isoformat()
            except (ValueError, TypeError, OverflowError, OSError):
                job['postedAt'] = None
            jobs.append(job)
    return jobs
