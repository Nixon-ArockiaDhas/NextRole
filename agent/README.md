# Independent Chennai job agent

A separate local assistant backend based on NextRole's MVP. It keeps its own SQLite profile, collected jobs and status history in ignored `.local/job-agent`. It reuses the reference project's Python matching and configured job providers, so MongoDB and the Next.js server are not needed after profile import. It is not a new hosted chatbot or an installed Aster instance.

## Connect to your assistant

Start the tool server with `node /Users/Nixon/Documents/GitHub/NextRole/agent/server.mjs`. It uses the MCP stdio protocol supported by compatible assistant clients. Add this to your client's MCP configuration:

```json
{
  "mcpServers": {
    "nextrole-job-agent": {
      "command": "node",
      "args": ["/Users/Nixon/Documents/GitHub/NextRole/agent/server.mjs"]
    }
  }
}
```

Give the assistant the instructions in `agent/AGENT.md`. Available tools: `get_profile`, `set_profile`, `find_jobs`, `list_jobs`, `update_job_status`, `job_history`. The server loads the ignored root `.env.local`; never put keys into the client config. Node dependencies come from the reference project's `npm install`; Python uses standard-library SQLite and the existing discovery worker.

## Initial profile

Use `set_profile` with a target role, comma-separated skills and confirmed relevant years. Location is Chennai, India. Alternatively, `node agent/import-profile.mjs EMAIL` copies one NextRole account's saved preferences using read-only MongoDB access. Omit EMAIL only when there is exactly one local account. Application records in NextRole are not migrated or modified.

## Automatic discovery

Run `node agent/watch.mjs` in a terminal. It searches immediately, polls pending provider runs once after 150 seconds, then repeats approximately every six hours. It runs only while that process and Mac are awake; Ctrl+C stops it. There is no login-startup service installed. Search results remain available through `list_jobs`.

Existing Apify per-run, daily cache and monthly reservation caps remain shared with NextRole. Public company feeds run without Apify. Source failures and pending searches are returned explicitly; no coverage guarantee is implied. No job applications or messages are submitted. Viewing is Opened, not Applied. Application and interview status must come from the user. Choosing Not interested removes a job from active lists and later searches preserve that choice.

Readiness tests: `python3 -m unittest discover -s tests -p 'test_job_agent.py'`.
