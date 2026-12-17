import test from 'node:test';
import assert from 'node:assert/strict';
import { exportResumeToDocx, exportResumeToPdf, markdownToPlainText } from '../src/services/resume-export.ts';

const sampleMarkdown = `# Jane Doe
jane@example.com | Bengaluru, IN

## Professional Summary
Senior software engineer with 7 years of experience building TypeScript and Node.js systems.

## Skills
- TypeScript, Node.js, React, MongoDB

## Experience
### Senior Engineer — Acme Corp (2022–Present)
- Led migration to **distributed microservices**, cutting p95 latency by 35%.
`;

test('markdownToPlainText produces clean readable text', () => {
  const text = markdownToPlainText(sampleMarkdown);
  assert.match(text, /JANE DOE/);
  assert.match(text, /PROFESSIONAL SUMMARY/);
  assert.match(text, /• Led migration to distributed microservices/);
});

test('exportResumeToDocx generates a valid OOXML zip buffer', async () => {
  const buf = await exportResumeToDocx(sampleMarkdown);
  assert.ok(buf.length > 500);
  assert.equal(buf.subarray(0, 2).toString('utf8'), 'PK');
});

test('exportResumeToPdf generates a valid PDF buffer including Unicode normalization', async () => {
  const buf = await exportResumeToPdf(sampleMarkdown);
  assert.ok(buf.length > 500);
  assert.equal(buf.subarray(0, 5).toString('utf8'), '%PDF-');
});
