import assert from 'node:assert/strict';
import test from 'node:test';
import { portalCaptureSchema, portalPosting, canonicalCaptures } from '../src/services/portal-capture-schema.ts';

test('posting identities come from trusted URLs, never client portal labels', () => {
  assert.equal(portalPosting('https://in.linkedin.com/jobs/view/designer-1234567?tracking=test').url, 'https://www.linkedin.com/jobs/view/1234567/');
  assert.equal(portalPosting('https://www.naukri.com/job-listings-designer-example-12345678').portal, 'Naukri');
  assert.equal(portalPosting('https://www.monster.com/job-openings/designer-example').portal, 'Monster Jobs');
  assert.equal(portalPosting('https://www.foundit.in/job/designer-example').portal, 'Foundit');
  for (const url of ['https://evil-linkedin.com/jobs/view/1234567', 'https://user:pass@linkedin.com/jobs/view/1234567', 'javascript:alert(1)', 'https://www.linkedin.com/jobs/search']) assert.equal(portalPosting(url), null);
});
test('capture validation bounds data and canonical duplicates merge', () => {
  const row = { title: 'Senior UX Designer', company: 'Example', location: 'Chennai', url: 'https://www.linkedin.com/jobs/view/1234567', description: '' };
  assert.equal(portalCaptureSchema.safeParse([row]).success, true);
  assert.equal(portalCaptureSchema.safeParse(Array(21).fill(row)).success, false);
  assert.equal(portalCaptureSchema.safeParse([{ ...row, description: 'a'.repeat(2001) }]).success, false);
  assert.equal(canonicalCaptures([row, { ...row, url: row.url + '?tracking=1' }]).length, 1);
});
