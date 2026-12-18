import assert from 'node:assert/strict';
import test from 'node:test';
import { portalSearchLinks } from '../src/connectors/portal-search-links.ts';

test('untrusted search text cannot change portal origins or inject parameters', () => {
  const links = portalSearchLinks('UI/UX & React?next=https://example.org', 'Chennai&admin=true');
  const allowed = new Set(['www.naukri.com', 'in.indeed.com', 'www.glassdoor.co.in', 'www.monster.com', 'www.foundit.in']);
  assert.equal(links.length, 5);
  for (const link of links) {
    const url = new URL(link.url);
    assert.equal(url.protocol, 'https:');
    assert.ok(allowed.has(url.hostname));
    assert.equal(url.searchParams.has('admin'), false);
    assert.equal(url.searchParams.has('next'), false);
  }
});
test('search preserves punctuation in keyword queries and keeps Monster and Foundit separate', () => {
  const links = portalSearchLinks('C++ UI/UX', 'Chennai, India');
  const indeed = new URL(links.find(link => link.id === 'indeed').url);
  assert.equal(indeed.searchParams.get('q'), 'C++ UI/UX');
  assert.equal(indeed.searchParams.get('l'), 'Chennai, India');
  assert.notEqual(new URL(links.find(link => link.id === 'monster').url).hostname, new URL(links.find(link => link.id === 'foundit').url).hostname);
});
test('country-specific boards and domains follow search region',()=>{
 const us=portalSearchLinks('Designer','New York','US');
 assert.ok(!us.some(link=>['naukri','foundit'].includes(link.id)));
 assert.equal(new URL(us.find(link=>link.id==='indeed').url).hostname,'www.indeed.com');
 assert.equal(new URL(portalSearchLinks('Designer','London','GB').find(link=>link.id==='indeed').url).hostname,'uk.indeed.com');
 assert.ok(portalSearchLinks('Designer','Chennai','IN').some(link=>link.id==='naukri'));
});
