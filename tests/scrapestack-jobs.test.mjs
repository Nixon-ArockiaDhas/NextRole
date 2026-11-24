import assert from 'node:assert/strict';
import test from 'node:test';
import { parseScrapedJobs, scrapeJobSearch } from '../src/connectors/scrapestack-jobs.ts';
const target = { id: 'naukri', name: 'Naukri', url: 'https://www.naukri.com/ui-ux-designer-jobs-in-chennai' };
const posting = { '@type': 'JobPosting', title: 'Senior UI/UX Designer', hiringOrganization: { name: 'Example' }, jobLocation: { address: { addressLocality: 'Chennai', addressCountry: 'India' } }, url: 'https://www.naukri.com/job-listings-designer-example-123456789?utm_source=email', description: '<p>Figma and interaction design. 5 years experience.</p>' };
const html = value => `<html><head><script type="application/ld+json">${JSON.stringify(value)}</script></head><body></body></html>`;

test('extracts graph and item-list JobPosting evidence and canonicalizes URLs', () => {
  const parsed = parseScrapedJobs(html({ '@graph': [{ itemListElement: [{ item: posting }, { item: posting }] }] }), target);
  assert.equal(parsed.jobs.length, 1);
  assert.equal(parsed.jobs[0].company, 'Example');
  assert.equal(parsed.jobs[0].location, 'Chennai, India');
  assert.match(parsed.jobs[0].description, /5 years experience/);
  assert.equal(parsed.jobs[0].url.includes('utm_source'), false);
});
test('rejects unsafe, foreign and non-posting links in structured data', () => {
  const parsed = parseScrapedJobs(html([posting, ...['https://evil.example/job-listings-a-123456', 'https://naukri.com.evil.example/job-listings-a-123456', 'javascript:alert(1)', 'https://user:pass@naukri.com/job-listings-a-123456', 'https://www.naukri.com/search-jobs'].map(url => ({ ...posting, url }))]), target);
  assert.equal(parsed.jobs.length, 1);
});
test('extracts search cards without inventing full requirements', () => {
  const parsed = parseScrapedJobs('<html><article class="srp-jobtuple-wrapper"><a class="title" href="/job-listings-designer-example-123456789">UI/UX Designer</a><span class="comp-name">Example</span><span class="locWdth">Chennai</span><div class="job-desc">A short excerpt</div></article></html>', target);
  assert.equal(parsed.jobs.length, 1);
  assert.equal(parsed.jobs[0].description, '');
  assert.equal(parsed.jobs[0].company, 'Example');
});
test('challenge pages and changed markup do not masquerade as zero openings', () => {
  assert.match(parseScrapedJobs('<html><title>Just a moment...</title><form id="challenge-form"></form></html>', target).status, /access challenge/);
  assert.match(parseScrapedJobs('<html><body>Search shell</body></html>', target).status, /No readable/);
});
test('Indeed redirect URLs are canonicalized to direct postings', () => {
  const indeed = { id: 'indeed', name: 'Indeed', url: 'https://in.indeed.com/jobs?q=designer' };
  const result = parseScrapedJobs(html({ ...posting, url: 'https://in.indeed.com/rc/clk?jk=abcdef123456&utm_source=test' }), indeed);
  assert.equal(result.jobs[0].url, 'https://in.indeed.com/viewjob?jk=abcdef123456');
});
test('provider errors are safe, explicit and cached without repeated quota use', async () => {
  const oldFetch = globalThis.fetch, oldKey = process.env.SCRAPESTACK_ACCESS_KEY;
  process.env.SCRAPESTACK_ACCESS_KEY = 'unit-test-invalid-key';
  let calls = 0, reservations = 0;
  try {
    globalThis.fetch = async (value, options) => {
      calls++;
      const url = new URL(value);
      assert.equal(url.origin, 'https://api.scrapestack.com');
      assert.equal(url.searchParams.get('url'), target.url);
      assert.equal(url.searchParams.get('access_key'), 'unit-test-invalid-key');
      assert.equal(url.searchParams.has('premium_proxy'), false);
      assert.equal(options.redirect, 'error');
      return new Response(JSON.stringify({ success: false, error: { code: 101, type: 'invalid_access_key', info: 'unit-test-invalid-key' } }), { status: 200 });
    };
    const reserve = async () => { reservations++; return true; };
    const [first, second] = await Promise.all([scrapeJobSearch(target, reserve), scrapeJobSearch(target, reserve)]);
    assert.match(first.status, /rejected the key/);
    assert.equal(JSON.stringify(first).includes('unit-test-invalid-key'), false);
    assert.deepEqual(first, second);
    assert.equal(calls, 1); assert.equal(reservations, 1);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.SCRAPESTACK_ACCESS_KEY; else process.env.SCRAPESTACK_ACCESS_KEY = oldKey;
  }
});
test('scraper refuses unsupported destinations and respects usage reservation', async () => {
  const oldKey = process.env.SCRAPESTACK_ACCESS_KEY;
  process.env.SCRAPESTACK_ACCESS_KEY = 'unit-test-reservation';
  try {
    assert.match((await scrapeJobSearch({ ...target, url: 'https://localhost/private' })).status, /Unsupported/);
    assert.match((await scrapeJobSearch(target, async () => false)).status, /limit reached/);
  } finally {
    if (oldKey === undefined) delete process.env.SCRAPESTACK_ACCESS_KEY; else process.env.SCRAPESTACK_ACCESS_KEY = oldKey;
  }
});
