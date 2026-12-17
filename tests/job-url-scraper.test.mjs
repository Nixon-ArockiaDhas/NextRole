import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJobHtml, validateJobUrl } from '../src/services/job-url-scraper.ts';

test('validateJobUrl accepts public https/http URLs and rejects SSRF targets', () => {
  assert.ok(validateJobUrl('https://boards.greenhouse.io/acme/jobs/12345'));
  assert.equal(validateJobUrl('http://localhost:3000/job'), null);
  assert.equal(validateJobUrl('http://127.0.0.1:8080/job'), null);
  assert.equal(validateJobUrl('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(validateJobUrl('http://192.168.1.10/internal'), null);
  assert.equal(validateJobUrl('http://10.0.0.5/internal'), null);
  assert.equal(validateJobUrl('javascript:alert(1)'), null);
  assert.equal(validateJobUrl('https://user:pass@example.com/job'), null);
});

test('parseJobHtml extracts JSON-LD JobPosting metadata and clean description', () => {
  const html = `
    <html><head>
      <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@type": "JobPosting",
          "title": "Senior Backend Engineer",
          "hiringOrganization": { "@type": "Organization", "name": "Acme Corp" },
          "jobLocation": { "@type": "Place", "address": { "addressLocality": "Bengaluru", "addressCountry": "IN" } },
          "description": "<p>Build scalable APIs.</p><ul><li>Node.js and TypeScript</li><li>MongoDB</li></ul>"
        }
      </script>
    </head><body></body></html>
  `;
  const parsed = parseJobHtml('https://example.com/jobs/1', html);
  assert.equal(parsed.title, 'Senior Backend Engineer');
  assert.equal(parsed.company, 'Acme Corp');
  assert.equal(parsed.location, 'Bengaluru, IN');
  assert.match(parsed.description, /Build scalable APIs\./);
  assert.match(parsed.description, /Node\.js and TypeScript/);
});

test('parseJobHtml falls back to OpenGraph and main content when JSON-LD is absent', () => {
  const html = `
    <html><head>
      <meta property="og:site_name" content="Example Studio" />
    </head><body>
      <main>
        <h1>Product Designer</h1>
        <p>Design end-to-end workflows for enterprise web applications and collaborate with engineering.</p>
      </main>
    </body></html>
  `;
  const parsed = parseJobHtml('https://careers.example.com/roles/42', html);
  assert.equal(parsed.title, 'Product Designer');
  assert.equal(parsed.company, 'Example Studio');
  assert.match(parsed.description, /Design end-to-end workflows/);
});
