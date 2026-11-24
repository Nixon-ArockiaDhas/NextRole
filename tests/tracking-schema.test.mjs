import test from 'node:test';
import assert from 'node:assert/strict';
import { trackedJobInput, trackingUpdate } from '../src/services/tracking-schema.ts';
const job = { title:'UX Designer', company:'Example', url:'https://in.indeed.com/viewjob?jk=abc' };
test('tracker accepts real job portals and rejects spoofed hosts and unsafe links', () => {
 assert.equal(trackedJobInput.safeParse(job).success,true);
 for (const url of ['https://indeed.com.evil.example/viewjob','javascript:alert(1)','https://user:pass@linkedin.com/jobs/view/1']) assert.equal(trackedJobInput.safeParse({...job,url}).success,false);
});
test('interview status requires a level while applied can be updated later', () => {
 const base={sourceId:'a'.repeat(64),status:'In interview'};
 assert.equal(trackingUpdate.safeParse(base).success,false);
 assert.equal(trackingUpdate.safeParse({...base,interviewLevel:'Round 2 – Technical'}).success,true);
 assert.equal(trackingUpdate.safeParse({...base,status:'Applied'}).success,true);
 assert.equal(trackingUpdate.safeParse({...base,status:'HR discussion'}).success,true);
});
