import assert from 'node:assert/strict';
import test from 'node:test';
import { assessJobFit, defaultSearchRole } from '../src/services/job-fit.ts';

const profile = { title: 'Senior UI/UX Designer | Frontend Developer', technicalSkills: 'Figma, Prototyping, React', targetTitles: 'Senior Product Designer, UI/UX Designer', notice: '60 days' };
const job = { title: 'Senior Product Designer', company: 'Example', location: 'Chennai', description: 'Use Figma and prototyping to design enterprise workflows.', minimumYears: 5, remote: false, salary: null };

test('search prefers the chosen role and avoids a combined resume headline', () => {
  assert.equal(defaultSearchRole(profile), 'Senior Product Designer');
  assert.equal(defaultSearchRole({ title: profile.title }), 'Senior UI/UX Designer');
});
test('relevant design role ranks above development with overlapping skills', () => {
  const design = assessJobFit(job, profile, 'UI/UX Designer', 6);
  const development = assessJobFit({ ...job, title: 'Senior Frontend Developer', description: 'React, Figma, prototyping' }, profile, 'UI/UX Designer', 6);
  assert.equal(design.priority, 'Review first');
  assert.equal(development.priority, 'Lower priority');
  assert.ok(design.rank > development.rank);
});
test('missing descriptions never receive top priority', () => {
  const result = assessJobFit({ ...job, description: '' }, profile, 'Product Designer', 6);
  assert.equal(result.priority, 'Needs details');
  assert.equal(result.strengths.some(text => text.includes('Resume skills')), false);
});
test('experience gaps are explicit and lower priority', () => {
  const result = assessJobFit({ ...job, minimumYears: 10 }, profile, 'Product Designer', 6);
  assert.equal(result.priority, 'Lower priority');
  assert.ok(result.gaps.some(text => text.includes('10+ years')));
});
test('unknown salary and notice requirements are not presented as matches', () => {
  const result = assessJobFit(job, profile, 'Product Designer', 6);
  assert.ok(result.unknowns.some(text => text.includes('Salary not supplied')));
  assert.ok(result.unknowns.some(text => text.includes('60 days')));
  assert.equal(result.strengths.some(text => /salary|notice/i.test(text)), false);
});
test('unknown experience cannot get top priority', () => {
  assert.equal(assessJobFit(job, profile, 'Product Designer', null).priority, 'Worth exploring');
  assert.equal(assessJobFit({ ...job, minimumYears: null }, profile, 'Product Designer', 6).priority, 'Worth exploring');
});
test('skill matches use boundaries and remote eligibility remains unverified', () => {
  const result = assessJobFit({ ...job, remote: true, description: 'We use reactive systems and Figma.' }, { technicalSkills: 'React' }, 'Product Designer', 6);
  assert.equal(result.strengths.some(text => text.includes('Resume skills')), false);
  assert.ok(result.unknowns.some(text => text.includes('country restrictions')));
});

test('unconfirmed location or remote preferences prevent top priority', () => {
  const elsewhere = assessJobFit(job, { ...profile, targetLocations: 'Bengaluru' }, 'Product Designer', 6);
  const remote = assessJobFit(job, { ...profile, workMode: 'Remote' }, 'Product Designer', 6);
  const local = assessJobFit(job, { ...profile, targetLocations: 'Chennai' }, 'Product Designer', 6);
  assert.equal(elsewhere.priority, 'Worth exploring');
  assert.equal(remote.priority, 'Worth exploring');
  assert.equal(local.priority, 'Review first');
});

test('fresher listings do not become top recommendations for a senior candidate', () => {
  const result = assessJobFit({ ...job, title: 'UI/UX Designer - Fresher', minimumYears: 0 }, profile, 'Senior Product Designer', 6);
  assert.equal(result.priority, 'Lower priority');
  assert.ok(result.gaps.some(text => text.includes('entry-level')));
});

test('experience uses relevant years then explicit summary without inventing dates', async () => {
  const { profileExperienceYears } = await import('../src/services/job-fit.ts');
  assert.equal(profileExperienceYears({ relevantExperience: '6+ years', experience: '8' }), 6);
  assert.equal(profileExperienceYears({ summary: 'Senior UI/UX designer with over six years of product and interface design experience.' }), 6);
  assert.equal(profileExperienceYears({ pastRoles: 'Designer 2020–Present' }), null);
});
test('senior candidate does not receive a junior range as a suitable match', () => {
  assert.equal(assessJobFit({ ...job, title: 'UX Designer', description: 'Figma and prototyping. 0-2 years of experience.', minimumYears: 0 }, profile, 'Senior UX Designer', 6).priority, 'Lower priority');
});
