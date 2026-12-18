import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProfileOutput } from '../src/services/ai/profile-output.ts';
test('profile conversion keeps supplied facts while handling model lists and numbers', () => {
 assert.deepEqual(normalizeProfileOutput({name:' Candidate ',experience:0,technicalSkills:['Figma','Research'],education:[{degree:'BSc',institution:'Example College'}],salary:null,unknown:'discard'}, ['name','experience','technicalSkills','education','salary']), {name:'Candidate',experience:'0',technicalSkills:'Figma, Research',education:'BSc · Example College'});
 assert.throws(()=>normalizeProfileOutput({},['name']),/No profile facts/);
 assert.throws(()=>normalizeProfileOutput([],['name']),/Invalid/);
 assert.equal(normalizeProfileOutput({summary:'a'.repeat(3000)},['summary']).summary.length,2000);
 assert.deepEqual(normalizeProfileOutput({name:'Candidate'},['name','salary']),{name:'Candidate'});
});
test('profile extraction excludes placeholders and unsupported preferences', () => {
 const values={name:'Candidate',location:'Not specified',targetCompanies:'Past Employer',targetTitles:'Designer',salary:'100000',notice:'30 days'};
 assert.deepEqual(normalizeProfileOutput(values,Object.keys(values),'Designer at Past Employer.'),{name:'Candidate'});
 assert.deepEqual(normalizeProfileOutput(values,Object.keys(values),'Preferred companies: Past Employer. Expected salary: 100000. Notice period: 30 days.'),{name:'Candidate',targetCompanies:'Past Employer',salary:'100000',notice:'30 days'});
});
