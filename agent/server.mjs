// Standalone assistant tool server. No Next.js server or MongoDB is required.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(path.join(root, '.env.local'))) loadEnvFile(path.join(root, '.env.local'));
const python = process.env.PYTHON_EXECUTABLE || 'python3';
async function run(input) {
  return new Promise(resolve => {
    const child = execFile(python, [path.join(root, 'agent/worker.py')], { cwd: root, timeout: 180000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      try {
        const result = JSON.parse(stdout);
        resolve({ content: [{ type: 'text', text: JSON.stringify(result) }], isError: Boolean(result.error) });
      } catch { resolve({ content: [{ type: 'text', text: error ? 'Agent operation failed; check the local setup.' : 'Invalid agent response' }], isError: true }); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
}
const server = new McpServer({ name: 'nextrole-job-agent', version: '1.0.0' });
server.registerTool('get_profile', { description: 'Read the independent job agent profile.' }, () => run({ action: 'profile' }));
server.registerTool('set_profile', {
  description: 'Save user-confirmed role, skills and relevant experience. Search location is Chennai, India.',
  inputSchema: { role: z.string().min(1).max(150), skills: z.string().min(1).max(2000), years: z.number().min(0).max(60) },
}, input => run({ action: 'profile', profile: input }));
server.registerTool('find_jobs', { description: 'Search configured providers for Chennai jobs and match locally. May consume configured Apify credits within existing caps. Returns source failures explicitly. Pending provider runs are polled on the next search.' }, () => run({ action: 'search' }));
server.registerTool('list_jobs', { description: 'List collected jobs, application status and most recent search report.', inputSchema: { status: z.string().optional() } }, input => run({ action: 'list', ...input }));
server.registerTool('update_job_status', {
  description: 'Record status explicitly reported by the user. Never assume applying or interview outcomes. Not interested removes a job from active tracking. Opened records viewing only.',
  inputSchema: { id: z.string().regex(/^[a-f0-9]{64}$/), status: z.enum(['Opened', 'Applied', 'In interview', 'Interview closed', 'HR discussion', 'Closed', 'Not interested']), interviewLevel: z.string().max(80).optional(), notes: z.string().max(2000).optional() },
}, input => run({ action: 'status', ...input }));
server.registerTool('job_history', { description: 'Read status history for a job.', inputSchema: { id: z.string().regex(/^[a-f0-9]{64}$/) } }, input => run({ action: 'history', ...input }));
await server.connect(new StdioServerTransport());
