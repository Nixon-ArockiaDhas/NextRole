// Automatic local discovery while this process runs. Ctrl+C stops it.
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFile } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(path.join(root, '.env.local'));
const interval = 6 * 60 * 60 * 1000;
function search() {
  return new Promise(resolve => {
    const child = execFile(process.env.PYTHON_EXECUTABLE || 'python3', [path.join(root, 'agent/worker.py')], { cwd: root, timeout: 180000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      try { const result = JSON.parse(stdout); console.log(new Date().toISOString(), result.error || `Collected ${result.jobs.length} matching jobs; ${result.added} new.`); }
      catch { console.error('Search failed; retry at the next interval.'); }
      resolve();
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ action: 'search' }));
  });
}
for (;;) {
  await search();
  // Poll existing asynchronous provider runs once, without starting duplicate runs.
  await new Promise(resolve => setTimeout(resolve, 150000));
  await search();
  await new Promise(resolve => setTimeout(resolve, interval));
}
