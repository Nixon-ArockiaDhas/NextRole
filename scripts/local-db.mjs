import { createHash } from 'node:crypto';
import { mkdir, writeFile, rm, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MongoClient } from 'mongodb';

const root = fileURLToPath(new URL('../', import.meta.url));
try { process.loadEnvFile(path.join(root, '.env.local')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
if (process.argv.includes('--if-configured') && !/^mongodb:\/\/(?:127\.0\.0\.1|localhost):27017(?:\/|\?)/.test(process.env.MONGODB_URI ?? '')) process.exit(0);
const runtime = path.join(root, '.local', 'mongodb');
const binary = process.env.MONGOD_BINARY || path.join(runtime, 'bin', 'mongod');
const uri = 'mongodb://127.0.0.1:27017/?directConnection=true';
const run = promisify(execFile);

async function ensureBinary() {
  try { await access(binary); return; } catch { /* Install the pinned official build. */ }
  if (process.env.MONGOD_BINARY || process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('Set MONGOD_BINARY to an installed mongod executable on this platform.');
  }
  await mkdir(runtime, { recursive: true, mode: 0o700 });
  const archive = path.join(runtime, 'mongodb.tgz');
  const url = 'https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.37.tgz';
  console.log('Downloading MongoDB Community 8.0.37 from MongoDB…');
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`MongoDB download failed (HTTP ${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const expected = 'c694a98c0df979f3f27220b5a7b40d3a28c6f8b67fd0a0de4153de659cdae69f';
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('MongoDB download checksum did not match.');
  await writeFile(archive, bytes, { mode: 0o600 });
  await run('tar', ['-xzf', archive, '-C', runtime, '--strip-components=1']);
  await rm(archive);
}

async function reachable() {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 1000 });
  try { await client.connect(); await client.db('admin').command({ ping: 1 }); return true; }
  catch { return false; }
  finally { await client.close(); }
}

async function main() {
  await mkdir(path.join(runtime, 'data'), { recursive: true, mode: 0o700 });
  if (!(await reachable())) {
    await ensureBinary();
    await run(binary, ['--dbpath', path.join(runtime, 'data'), '--logpath', path.join(runtime, 'mongod.log'), '--logappend',
      '--bind_ip', '127.0.0.1', '--port', '27017', '--replSet', 'nextrole-local', '--fork']);
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    const admin = client.db('admin');
    try {
      const config = await admin.command({ replSetGetConfig: 1 });
      if (config.config._id !== 'nextrole-local') throw new Error('Port 27017 belongs to a different replica set. No changes made.');
    } catch (error) {
      if (error.code !== 94) throw error;
      await admin.command({ replSetInitiate: { _id: 'nextrole-local', members: [{ _id: 0, host: '127.0.0.1:27017' }] } });
    }
    for (let attempt = 0; attempt < 40; attempt++) {
      if ((await admin.command({ hello: 1 })).isWritablePrimary) {
        console.log('NextRole local database is ready on 127.0.0.1:27017.');
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error('Local database did not become ready; check .local/mongodb/mongod.log.');
  } finally { await client.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
