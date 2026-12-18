import test from 'node:test';
import assert from 'node:assert/strict';
import { applicationOrigin } from '../src/services/request-origin.ts';

test('local host aliases use the requested origin without loosening production checks', () => {
  const request = value => new Request(value);
  assert.equal(applicationOrigin(request('http://127.0.0.1:3000/api/workspace/login'), 'http://localhost:3000'), 'http://127.0.0.1:3000');
  assert.equal(applicationOrigin(request('http://localhost:3000/api/workspace/login'), 'http://127.0.0.1:3000'), 'http://localhost:3000');
  assert.equal(applicationOrigin(new Request('http://localhost:3000/api/workspace/login', {headers: {host: '127.0.0.1:3000'}}), 'http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
  assert.equal(applicationOrigin(request('http://evil.test:3000'), 'http://localhost:3000'), 'http://localhost:3000');
  assert.equal(applicationOrigin(request('http://localhost:3001'), 'http://localhost:3000'), 'http://localhost:3000');
  assert.equal(applicationOrigin(request('https://evil.test'), 'https://nextrole-nine.vercel.app'), 'https://nextrole-nine.vercel.app');
});
