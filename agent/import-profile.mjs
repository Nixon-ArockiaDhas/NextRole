// Read the selected NextRole account only; never modify the application's database.
import { MongoClient } from 'mongodb';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(path.join(root, '.env.local'));
const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
try {
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'nextrole');
  const users = await db.collection('users').find(process.argv[2] ? { email: process.argv[2] } : {}).limit(2).toArray();
  if (users.length !== 1) throw new Error('Specify the NextRole account email: node agent/import-profile.mjs EMAIL');
  const saved = await db.collection('userProfiles').findOne({ userId: users[0]._id });
  const p = saved?.fields || {};
  const stated = String(p.relevantExperience || p.experience || '').match(/^(\d+(?:\.\d+)?)\s*\+?\s*(?:years?)?$/i);
  const summary = String(p.summary || '').match(/\b(\d+(?:\.\d+)?|six)\s*\+?\s+years?\s+of\s+(?:professional\s+)?(?:experience|product|design|ui|ux)/i);
  const value = stated?.[1] || summary?.[1];
  if (!value) throw new Error('Set confirmed relevant years of experience with the agent set_profile tool.');
  const profile = { role: String(p.targetTitles || p.title || '').split(/[,;|\n]/)[0].trim(), skills: p.technicalSkills || '', years: value.toLowerCase() === 'six' ? 6 : Number(value) };
  const output = execFileSync(process.env.PYTHON_EXECUTABLE || 'python3', [path.join(root, 'agent/worker.py')], { cwd: root, input: JSON.stringify({ action: 'profile', profile }), encoding: 'utf8' });
  if (JSON.parse(output).error) throw new Error(JSON.parse(output).error);
  console.log('Imported profile into the separate Chennai job agent. NextRole data was not changed.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { await client.close(); }
