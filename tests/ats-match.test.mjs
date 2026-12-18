import test from 'node:test';
import assert from 'node:assert/strict';
import {atsMatch,jobMetadata} from '../src/services/ats-match.ts';
test('ATS coverage is based on supplied resume evidence and returns actionable JD terms',()=>{
 const jd='We require Figma, accessibility, prototyping and research. Figma and accessibility are important. Research and prototyping help build accessible products.';
 const low=atsMatch('Candidate uses Figma.',jd),higher=atsMatch('Candidate uses Figma, accessibility, research and prototyping.',jd);
 assert.ok(higher.score>low.score);assert.ok(low.missing.includes('accessibility'));assert.ok(!low.missing.includes('figma'));assert.equal(atsMatch('','').score,null);assert.equal(atsMatch('Figma','Short JD').score,null);assert.deepEqual(jobMetadata('Hybrid part-time contract role','Chennai').mode,'Hybrid');
});

test('ATS excludes URL and markup artifacts',()=>{const result=atsMatch('Figma research','<div>Figma research accessibility prototyping research accessibility prototyping https://example.com/hdbsp <a href="https://example.com">Portfolio</a></div>');assert.ok(!result.terms.some(term=>['https','href','div','hdbsp'].includes(term)));});
