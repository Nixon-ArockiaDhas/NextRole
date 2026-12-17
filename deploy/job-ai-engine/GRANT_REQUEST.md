NextRole compute grant request draft

I maintain NextRole, a job management application with a Next.js backend on
Vercel and private account and document storage in MongoDB Atlas.

I would like to host a private Docker Space named nixon57/job-ai-engine for
Qwen2.5-VL 7B and mxbai-embed-large using Ollama. The application would use the
models for resume extraction, job analysis, resume tailoring, cover letter
drafts, screenshot reading and semantic matching. Initial use is intended for
approximately ten or more users.

My account's creation form currently disables Docker and requires PRO even for
CPU Basic. My recurring budget is zero. Could a community compute grant enable
both Docker Space creation and suitable compute without a paid subscription?
A CPU Basic allocation could be evaluated first. Model feasibility and latency
on that hardware have not been validated, so I cannot claim it is sufficient.

The gateway authenticates requests, keeps credentials in server secrets, bounds
requests and output, and runs one inference at a time. Embeddings are cached per
user. Candidate documents would stay private. Testing can use synthetic
resumes without exposing real personal documents.

Application source is available at https://github.com/Nixon-ArockiaDhas/NextRole.
Deployment files are in deploy/job-ai-engine. I will not enable paid hardware or
a subscription automatically. Please advise if the grant requires a public demo,
a different SDK or any other change before I alter the application architecture.

This is a draft. It has not been sent or approved.
