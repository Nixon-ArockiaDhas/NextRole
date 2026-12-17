import test from 'node:test';
import assert from 'node:assert/strict';
import {ollamaConfig,ollamaJson,ollamaEmbeddings,cosineSimilarity,ollamaRequest} from '../src/services/ai/ollama.ts';

test('remote engine rejects missing secrets, HTTP, credentials and redirects',async()=>{
 const saved={...process.env},originalFetch=global.fetch;
 try {
  process.env.OLLAMA_BASE_URL='http://localhost:11434';process.env.AI_ENGINE_TOKEN='synthetic-test-key';
  assert.throws(()=>ollamaConfig(),/HTTPS/);
  process.env.OLLAMA_BASE_URL='https://example.test/';delete process.env.AI_ENGINE_TOKEN;
  assert.throws(()=>ollamaConfig(),/secret/);
  process.env.AI_ENGINE_TOKEN='synthetic-test-key';process.env.HF_TOKEN='synthetic-hf-key';
  global.fetch=async(url,options)=>{
   assert.equal(url,'https://example.test/api/chat');
   assert.equal(options.headers.Authorization,'Bearer synthetic-hf-key');
   assert.equal(options.headers['X-Engine-Key'],'synthetic-test-key');
   assert.equal(options.redirect,'error');
   const payload=JSON.parse(options.body);
   assert.equal(payload.keep_alive,0);assert.equal(payload.stream,false);assert.equal(payload.format,'json');
   assert.equal(payload.model,'qwen2.5vl:7b');
   return Response.json({done:true,message:{content:'{"fact":"from resume"}'}});
  };
  assert.deepEqual(await ollamaJson('Extract facts',{resume:'Test'}),{fact:'from resume'});
  global.fetch=async()=>new Response(null,{status:503});
  await assert.rejects(()=>ollamaRequest('/api/tags'),/warming up/);
 }finally{global.fetch=originalFetch;process.env=saved}
});

test('embeddings validate count and dimensions, similarity handles zero vectors',async()=>{
 const saved={...process.env},originalFetch=global.fetch;
 try {
  process.env.OLLAMA_BASE_URL='https://example.test/';process.env.AI_ENGINE_TOKEN='synthetic-test-key';
  global.fetch=async()=>Response.json({embeddings:[[1,0],[0,1]]});
  assert.deepEqual(await ollamaEmbeddings(['a','b']),[[1,0],[0,1]]);
  global.fetch=async()=>Response.json({embeddings:[[1]]});
  await assert.rejects(()=>ollamaEmbeddings(['a','b']),/dimensions/);
  global.fetch=async()=>Response.json({embeddings:[[1,0],[1]]});
  await assert.rejects(()=>ollamaEmbeddings(['a','b']),/dimensions/);
  assert.equal(cosineSimilarity([1,0],[1,0]),1);
  assert.equal(cosineSimilarity([0,0],[1,0]),0);
  assert.equal(cosineSimilarity([1,0],[0,1]),0);
  assert.throws(()=>cosineSimilarity([1],[1,2]),/dimensions/);
 }finally{global.fetch=originalFetch;process.env=saved}
});

test('embedding cache is private per user and invalidates when candidate text changes',async()=>{
 const {semanticScores}=await import('../src/services/ai/semantic.ts');
 const saved={...process.env},originalFetch=global.fetch;
 try {
  process.env.OLLAMA_BASE_URL='https://example.test/';process.env.AI_ENGINE_TOKEN='synthetic-test-key';
  const rows=[];let calls=0;
  const db={collection:()=>({find:query=>({toArray:async()=>rows.filter(row=>row.userId===query.userId&&query.key.$in.includes(row.key))}),bulkWrite:async changes=>{
   for(const {updateOne:change}of changes)rows.push({...change.filter,...change.update.$set});
  }})};
  global.fetch=async(_url,options)=>{calls++;const {input}=JSON.parse(options.body);return Response.json({embeddings:input.map(()=>[1,0])})};
  const jobs=[{title:'Designer',description:'Research',url:'https://example.test/job'}];
  await semanticScores(db,'user-one','Figma',jobs);
  assert.equal(calls,1);
  await semanticScores(db,'user-one','Figma',jobs);assert.equal(calls,1);
  await semanticScores(db,'user-two','Figma',jobs);assert.equal(calls,2);
  await semanticScores(db,'user-one','Research skills',jobs);assert.equal(calls,3);
 } finally {global.fetch=originalFetch;process.env=saved}
});
