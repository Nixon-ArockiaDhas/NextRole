"""Opt-in, bounded LinkedIn database search. No resume is sent to Apify."""
import fcntl
import json
import os
from pathlib import Path
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

SOURCE = 'LinkedIn · Fantastic.jobs'
INPUT = {
    'timeRange': '6m', 'limit': 50,
    'titleSearch': ['UX Designer', 'UI Designer', 'UI UX Designer', 'Product Designer', 'Experience Designer', 'Interaction Designer'],
    'locationSearch': ['Chennai, Tamil Nadu, India'],
    'descriptionType': 'text', 'recruiterOnly': False,
}


def load_rows():
    if os.environ.get('APIFY_LINKEDIN_ENABLED') != 'true':
        return [], 'Automatic LinkedIn search needs Apify setup; no paid requests enabled'
    token = os.environ.get('APIFY_API_TOKEN', '').strip()
    try:
        budget = float(os.environ.get('APIFY_LINKEDIN_MAX_CHARGE_USD', '0'))
        if not 0 < budget <= 1:
            raise ValueError()
    except ValueError:
        return [], 'Set an approved per-run budget between $0 and $1'
    if not token:
        return [], 'Add APIFY_API_TOKEN on the server to enable automatic LinkedIn jobs'
    folder = Path(__file__).resolve().parent.parent / '.local' / 'apify-linkedin'
    folder.mkdir(parents=True, exist_ok=True)
    # One shared Chennai design search, independent of user profiles and filters.
    # Lock plus a pre-request marker prevents duplicate charges and timeout retries.
    with (folder / 'search.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return [], 'Automatic LinkedIn refresh is already running; retry shortly'
        cache = folder / 'design-chennai-v1.json'
        try:
            saved = json.loads(cache.read_text())
        except (OSError, ValueError):
            saved = {}
        if time.time() - saved.get('at', 0) < 86400:
            return saved.get('rows', []), saved.get('status', 'Cached LinkedIn jobs')
        marker = {'at': time.time(), 'rows': [], 'status': 'LinkedIn refresh did not complete; next automatic attempt in 24 hours'}
        cache.write_text(json.dumps(marker))
        query = urlencode({'timeout': 35, 'maxTotalChargeUsd': budget, 'restartOnError': 'false', 'format': 'json', 'limit': 50})
        request = Request('https://api.apify.com/v2/actors/fantastic-jobs~advanced-linkedin-job-search-api/run-sync-get-dataset-items?' + query,
                          data=json.dumps(INPUT).encode(), headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
        try:
            with urlopen(request, timeout=40) as response:
                raw = response.read(4_000_001)
            if len(raw) > 4_000_000:
                raise ValueError()
            rows = json.loads(raw)
            if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
                raise ValueError()
            marker.update(rows=rows[:50], status='Automatic database search · refreshed ' + time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime()))
        except Exception:
            # Never expose provider bodies, authorization headers or tokens.
            marker['status'] = 'LinkedIn provider request failed; check Apify run history and account access. Automatic retry held for 24 hours'
        cache.write_text(json.dumps(marker))
        return marker['rows'], marker['status']


def normalize(rows, job_record, posting_link):
    jobs = []
    for row in rows:
        url = row.get('url')
        if not isinstance(url, str) or not posting_link(url, 'linkedin.com', url):
            continue
        locations = row.get('locations_derived') or []
        # Reject unknown country/city and avoid reading company headquarters as job location.
        if not isinstance(locations, list):
            continue
        chennai_text = any(isinstance(loc, str) and loc.lower() == 'chennai, tamil nadu, india' for loc in locations)
        chennai = [loc for loc in locations if isinstance(loc, dict)
                   and str(loc.get('city', '')).lower() in ('chennai', 'madras')
                   and str(loc.get('country', '')).lower() in ('india', 'in')]
        if not chennai and not chennai_text:
            continue
        job = job_record(row.get('title'), row.get('organization'), 'Chennai, Tamil Nadu, India', url,
                         row.get('description_text') or '', SOURCE)
        if job:
            jobs.append(job)
    return jobs
