"""Authenticated, bounded Ollama gateway. Never exposes model-management APIs."""
import hmac
import json
import os
import threading
import time
import uuid
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

SLOT = threading.BoundedSemaphore(1)
MAX_BODY = 4_000_000
CHAT_MODEL = os.environ.get('AI_PRIMARY_MODEL', 'qwen2.5vl:7b')
EMBED_MODEL = os.environ.get('AI_EMBEDDING_MODEL', 'mxbai-embed-large')
JOBS = {}
JOBS_LOCK = threading.Lock()


def prune_jobs():
    for key, job in list(JOBS.items()):
        if time.monotonic() - job['created'] > 900:
            del JOBS[key]


def run_job(job_id, payload):
    try:
        request = Request('http://127.0.0.1:11434/api/chat', data=payload,
                          headers={'Content-Type': 'application/json'})
        with urlopen(request, timeout=600) as response:
            result = json.load(response)
        with JOBS_LOCK:
            if job_id in JOBS:
                JOBS[job_id].update(state='completed', result=result)
    except Exception:
        with JOBS_LOCK:
            if job_id in JOBS:
                JOBS[job_id].update(state='failed', error='Model request could not finish')
    finally:
        SLOT.release()


def prepare(path, data):
    if path == '/api/chat':
        if data.get('model') != CHAT_MODEL:
            raise ValueError('Unsupported model')
        messages = data.get('messages')
        if not isinstance(messages, list) or not 1 <= len(messages) <= 8:
            raise ValueError('Invalid messages')
        for message in messages:
            if message.get('role') not in ('system', 'user', 'assistant') or not isinstance(message.get('content'), str):
                raise ValueError('Invalid message')
        return dict(model=CHAT_MODEL, messages=messages, format='json', stream=False,
                    keep_alive=0, options=dict(num_ctx=8192, num_predict=3000, num_thread=3, temperature=0.1))
    if path == '/api/embed':
        inputs = data.get('input')
        if data.get('model') != EMBED_MODEL or not isinstance(inputs, list) or not 1 <= len(inputs) <= 24:
            raise ValueError('Invalid embeddings request')
        if any(not isinstance(text, str) or len(text) > 6000 for text in inputs):
            raise ValueError('Input too long')
        return dict(model=EMBED_MODEL, input=inputs, truncate=True, keep_alive=0)
    raise ValueError('Unsupported endpoint')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass  # Do not log prompts, credentials or document content.

    def reply(self, status, value):
        data = json.dumps(value).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.handle_request()

    def do_POST(self):
        self.handle_request()

    def handle_request(self):
        if self.path == '/' and self.command == 'GET':
            return self.reply(200, dict(status='ready' if os.path.exists('/tmp/models-ready') else 'starting'))
        secret = os.environ.get('AI_ENGINE_TOKEN', '')
        if not secret or not hmac.compare_digest(self.headers.get('X-Engine-Key', ''), secret):
            return self.reply(401, dict(error='Unauthorized'))
        if self.path.startswith('/api/jobs/') and self.command == 'GET':
            job_id = self.path[len('/api/jobs/'):]
            if not re.fullmatch(r'[a-f0-9-]{36}', job_id):
                return self.reply(404, dict(error='Unknown task'))
            with JOBS_LOCK:
                prune_jobs()
                job = JOBS.get(job_id)
                value = {k: v for k, v in job.items() if k != 'created'} if job else None
            return self.reply(200 if value else 404, value or dict(error='Task expired'))
        if self.path not in ('/api/chat', '/api/embed', '/api/tags', '/api/jobs'):
            return self.reply(404, dict(error='Unknown endpoint'))
        if (self.path == '/api/tags') != (self.command == 'GET'):
            return self.reply(405, dict(error='Method not allowed'))
        if not os.path.exists('/tmp/models-ready'):
            return self.reply(503, dict(error='Models are warming up'))
        payload = None
        if self.command == 'POST':
            try:
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= MAX_BODY:
                    return self.reply(413, dict(error='Body too large'))
                self.connection.settimeout(20)
                payload = json.dumps(prepare('/api/chat' if self.path == '/api/jobs' else self.path, json.loads(self.rfile.read(size)))).encode()
            except (ValueError, TypeError, AttributeError):
                return self.reply(400, dict(error='Invalid request'))
        # Listing installed models does not load a model and must remain available
        # while CPU inference holds the single inference slot.
        inference = self.path != '/api/tags'
        if inference and not SLOT.acquire(blocking=False):
            return self.reply(503, dict(error='Engine busy'))
        if self.path == '/api/jobs':
            job_id = str(uuid.uuid4())
            with JOBS_LOCK:
                prune_jobs()
                if len(JOBS) >= 8:
                    SLOT.release()
                    return self.reply(503, dict(error='Task storage is full'))
                JOBS[job_id] = dict(created=time.monotonic(), state='processing')
            threading.Thread(target=run_job, args=(job_id, payload), daemon=True).start()
            return self.reply(202, dict(jobId=job_id))
        try:
            request = Request('http://127.0.0.1:11434'+self.path, data=payload,
                              headers={'Content-Type': 'application/json'})
            with urlopen(request, timeout=235) as response:
                self.reply(200, json.load(response))
        except (HTTPError, URLError, TimeoutError, ValueError):
            self.reply(502, dict(error='Model request could not finish'))
        finally:
            if inference:
                SLOT.release()


if __name__ == '__main__':
    if len(os.environ.get('AI_ENGINE_TOKEN', '')) < 32:
        raise SystemExit('Set an AI_ENGINE_TOKEN of at least 32 characters')
    ThreadingHTTPServer(('0.0.0.0', 7860), Handler).serve_forever()
