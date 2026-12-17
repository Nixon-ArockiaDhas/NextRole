import test from 'node:test';
import assert from 'node:assert/strict';
import { extractJobKeywords, offlineTailorResume } from '../src/services/offline-resume-nlp.ts';

test('extractJobKeywords extracts technical terms and noun phrases from JD', () => {
  const keywords = extractJobKeywords(
    'Senior TypeScript Backend Engineer',
    'We are looking for a backend engineer with strong TypeScript, Node.js, MongoDB, and distributed systems experience. Kubernetes and Redis are a plus.',
  );
  assert.ok(keywords.some((k) => k.includes('typescript')));
  assert.ok(keywords.some((k) => k.includes('mongodb')));
});

test('offlineTailorResume prioritizes JD-matching skills and experience bullets without inventing facts', () => {
  const masterResumeText = `Jane Doe
jane@example.com | Bengaluru

Professional Summary
Software engineer with 5 years of experience in web applications and backend APIs.

Skills
Photoshop, WordPress, TypeScript, MongoDB, Node.js, Python

Experience
Senior Engineer at BetaTech (2022–Present)
- Organized weekly team social events and office lunches.
- Built distributed TypeScript and Node.js microservices backed by MongoDB.
- Maintained legacy WordPress marketing pages.

Education
B.Tech in Computer Science, NIT
`;

  const result = offlineTailorResume({
    jobTitle: 'Backend Engineer',
    company: 'Acme Cloud',
    jobDescription: 'Seeking a Backend Engineer skilled in TypeScript, Node.js, MongoDB, and distributed microservices. Experience with Redis is a bonus.',
    masterResumeText,
  });

  assert.match(result.tailoringNotes, /Offline NLP tailoring \(0 API calls\)/);
  assert.match(result.tailoringNotes, /Missing JD terms.*redis/i);

  // TypeScript / MongoDB / Node.js should be ranked before Photoshop / WordPress
  const skillsLine = result.tailoredMarkdown.split('\n').find((l) => l.includes('TypeScript')) || '';
  assert.ok(skillsLine.indexOf('TypeScript') < skillsLine.indexOf('Photoshop'));

  // The TypeScript/Node.js/MongoDB bullet should be ranked first in Experience
  const expIdx = result.tailoredMarkdown.indexOf('## Experience');
  const expSection = result.tailoredMarkdown.slice(expIdx);
  const tsBulletIdx = expSection.indexOf('Built distributed TypeScript');
  const lunchBulletIdx = expSection.indexOf('Organized weekly team social');
  assert.ok(tsBulletIdx > -1 && lunchBulletIdx > -1 && tsBulletIdx < lunchBulletIdx);
});
