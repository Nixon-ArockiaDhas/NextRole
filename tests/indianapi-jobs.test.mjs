import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeIndianApiListings, filterIndianApiJobs, searchIndianApiJobs } from '../src/connectors/indianapi-jobs.ts';
const row = { id: 1, title: 'Product Designer', company: 'Example', location: 'Chennai', experience: '5-8 years', apply_link: 'https://example.com/jobs/1', job_description: 'Design products', role_and_responsibility: 'Prototype in Figma', education_and_skills: 'Interaction design' };

test('provider records retain evidence and deduplicate application URLs', () => {
  const result = normalizeIndianApiListings([row, { ...row, id: 2 }]);
  assert.equal(result.scanned, 2);
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].minimumYears, 5);
  assert.ok(result.jobs[0].description.includes('Interaction design'));
});
test('unsafe and malformed rows are dropped without losing valid listings', () => {
  const result = normalizeIndianApiListings([row, { ...row, apply_link: 'javascript:alert(1)' }, { ...row, apply_link: 'https://user:pass@example.com/jobs/2' }, { title: 'Missing fields' }]);
  assert.equal(result.jobs.length, 1);
  assert.throws(() => normalizeIndianApiListings({ jobs: [row] }));
  assert.throws(() => normalizeIndianApiListings([{ title: 'Wrong format' }]));
});
test('ambiguous experience stays unknown and fresher is explicit zero', () => {
  assert.equal(normalizeIndianApiListings([{ ...row, experience: 'Experienced' }]).jobs[0].minimumYears, null);
  assert.equal(normalizeIndianApiListings([{ ...row, experience: 'Fresher' }]).jobs[0].minimumYears, 0);
});
test('irrelevant batch entries do not enter the shortlist', () => {
  const jobs = normalizeIndianApiListings([row, { ...row, id: 3, title: 'Accountant', apply_link: 'https://example.com/jobs/3', job_description: 'Finance role', role_and_responsibility: '', education_and_skills: '' }]).jobs;
  assert.equal(filterIndianApiJobs(jobs, 'Senior Product Designer', '').length, 1);
});
test('request uses provider authentication, bounded documented endpoint and distinct errors', async () => {
  const previousFetch = globalThis.fetch, previousKey = process.env.INDIANAPI_JOBS_KEY;
  process.env.INDIANAPI_JOBS_KEY = 'test-provider-key';
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://jobs.indianapi.in/jobs?limit=100');
      assert.equal(options.headers['x-api-key'], 'test-provider-key');
      assert.equal(options.redirect, 'error');
      return new Response(JSON.stringify([row]), { status: 200 });
    };
    const result = await searchIndianApiJobs('Product Designer', 'Figma');
    assert.equal(result.jobs.length, 1);
    assert.equal(result.provider, 'IndianAPI');
    globalThis.fetch = async () => new Response('', { status: 401 });
    assert.match((await searchIndianApiJobs('Designer', '')).status, /rejected access/);
    globalThis.fetch = async () => new Response('', { status: 429 });
    assert.match((await searchIndianApiJobs('Designer', '')).status, /limit reached/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.INDIANAPI_JOBS_KEY; else process.env.INDIANAPI_JOBS_KEY = previousKey;
  }
});
