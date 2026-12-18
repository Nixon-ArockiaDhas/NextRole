#!/usr/bin/env python3
"""Independent local job agent. JSON commands on stdin; JSON responses on stdout."""
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts import job_scraper

STATUSES = ('Opened', 'Applied', 'In interview', 'Interview closed', 'HR discussion', 'Closed', 'Not interested')
DATA = Path(os.environ.get('NEXTROLE_AGENT_DATA', ROOT / '.local' / 'job-agent'))


def now():
    return datetime.now(timezone.utc).isoformat()


def connect():
    DATA.mkdir(parents=True, exist_ok=True, mode=0o700)
    db = sqlite3.connect(DATA / 'agent.sqlite', timeout=30)
    db.row_factory = sqlite3.Row
    db.executescript('''
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, url TEXT UNIQUE NOT NULL, data TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Discovered', level TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      updated TEXT NOT NULL, seen TEXT NOT NULL, removed INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, job_id TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL);
    ''')
    return db


def profile_valid(value):
    if not isinstance(value, dict):
        raise ValueError('Provide a profile object')
    role, skills = value.get('role', '').strip(), value.get('skills', '').strip()
    years = value.get('years')
    if not role or len(role) > 150 or not skills or len(skills) > 2000:
        raise ValueError('Set a target role and comma-separated skills')
    if isinstance(years, bool) or not isinstance(years, (int, float)) or not 0 <= years <= 60:
        raise ValueError('Set your confirmed relevant years of experience (0–60)')
    return {'role': role, 'skills': skills, 'years': years, 'location': 'Chennai, India', 'portal': 'local'}


def setting(db, key):
    row = db.execute('SELECT value FROM settings WHERE key=?', (key,)).fetchone()
    return json.loads(row['value']) if row else None


def list_jobs(db, status=None):
    rows = db.execute('SELECT * FROM jobs WHERE removed=0 ORDER BY updated DESC').fetchall()
    result = []
    for row in rows:
        if status and row['status'] != status:
            continue
        result.append({**json.loads(row['data']), 'id': row['id'], 'status': row['status'],
                       'interviewLevel': row['level'], 'notes': row['notes'], 'lastSeen': row['seen']})
    return result


def dispatch(db, command):
    action = command.get('action')
    if action == 'profile':
        if command.get('profile') is not None:
            profile = profile_valid(command['profile'])
            with db:
                db.execute('INSERT OR REPLACE INTO settings VALUES (?,?)', ('profile', json.dumps(profile)))
        return {'profile': setting(db, 'profile')}
    if action == 'search':
        profile = setting(db, 'profile')
        if not profile:
            raise ValueError('Set your profile before searching')
        # A new search can update evidence, never overwrite application progress or restore removed jobs.
        result = job_scraper.search(profile)
        added = 0
        with db:
            for raw in result['jobs']:
                job = job_scraper.assess(raw, profile)
                if not job or job['match']['gaps'] or len(job['matchingSkills']) < 2 or not job['description']:
                    continue
                if not job_scraper.location_matches(job['location'], 'Chennai, India'):
                    continue
                url = job_scraper.safe_url(job['url'])
                if not url:
                    continue
                identity = hashlib.sha256(url.encode()).hexdigest()
                existing = db.execute('SELECT id FROM jobs WHERE id=?', (identity,)).fetchone()
                added += not bool(existing)
                db.execute('''INSERT INTO jobs(id,url,data,updated,seen) VALUES(?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET data=excluded.data,seen=excluded.seen''',
                           (identity, url, json.dumps(job), now(), now()))
            report = {'at': now(), 'added': added, 'sources': result['sources']}
            db.execute('INSERT OR REPLACE INTO settings VALUES (?,?)', ('lastSearch', json.dumps(report)))
        return {**report, 'jobs': list_jobs(db)}
    if action == 'list':
        return {'jobs': list_jobs(db, command.get('status')), 'lastSearch': setting(db, 'lastSearch')}
    if action in ('status', 'history'):
        identity = command.get('id', '')
        row = db.execute('SELECT * FROM jobs WHERE id=?', (identity,)).fetchone()
        if not row:
            raise ValueError('Job not found; use its id from list_jobs')
        if action == 'history':
            return {'events': [json.loads(r['data']) for r in db.execute('SELECT data FROM events WHERE job_id=? ORDER BY id', (identity,))]}
        status, level = command.get('status'), str(command.get('interviewLevel', '')).strip()
        notes = str(command.get('notes', '')).strip()
        if status not in STATUSES or len(level) > 80 or len(notes) > 2000:
            raise ValueError('Choose a valid status, short interview level and notes under 2000 characters')
        if status == 'In interview' and not level:
            raise ValueError('Which interview round or level?')
        event = {'at': now(), 'previousStatus': row['status'], 'status': status, 'interviewLevel': level, 'notes': notes}
        with db:
            db.execute('UPDATE jobs SET status=?,level=?,notes=?,removed=?,updated=? WHERE id=?',
                       (status, level if status == 'In interview' else '', notes, status == 'Not interested', now(), identity))
            db.execute('INSERT INTO events(job_id,at,data) VALUES(?,?,?)', (identity, event['at'], json.dumps(event)))
        return {'updated': identity, **event, 'url': row['url']}
    raise ValueError('Unknown action')


def main():
    os.umask(0o077)
    try:
        command = json.loads(sys.stdin.read(16000))
        with connect() as db:
            result = dispatch(db, command)
        print(json.dumps(result))
    except Exception as error:
        message = str(error) if isinstance(error, ValueError) else 'Agent operation failed; check local storage and provider setup'
        print(json.dumps({'error': message}))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
