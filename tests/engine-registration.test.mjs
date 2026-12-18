import test from 'node:test';
import assert from 'node:assert/strict';
import {registeredEngineOrigin} from '../src/services/ai/registration.ts';
test('temporary engine registration accepts only the expected HTTPS tunnel provider',()=>{
 assert.equal(registeredEngineOrigin('https://example-engine.trycloudflare.com'),'https://example-engine.trycloudflare.com');
 for(const value of ['http://example-engine.trycloudflare.com','https://trycloudflare.com.evil.test','https://example-engine.trycloudflare.com@127.0.0.1','https://localhost','https://example-engine.trycloudflare.com/path','https://example-engine.trycloudflare.com?url=x'])assert.throws(()=>registeredEngineOrigin(value));
});
