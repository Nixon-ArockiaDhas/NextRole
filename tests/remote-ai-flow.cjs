// Synthetic integration test. No model downloads or real candidate data.
const { spawn, execFileSync } = require("node:child_process");
const { mkdtempSync, readFileSync } = require("node:fs");
const os = require("node:os"),
  path = require("node:path"),
  https = require("node:https");
const assert = require("node:assert/strict");
const { MongoClient } = require("mongodb");
const dir = mkdtempSync(path.join(os.tmpdir(), "nextrole-ai-"));
execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    dir + "/key.pem",
    "-out",
    dir + "/cert.pem",
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=DNS:localhost",
  ],
  { stdio: "ignore" },
);
const secret = "synthetic-test-gateway-key-at-least-32";
let active = 0,
  maxActive = 0;
const mock = https.createServer(
  {
    key: readFileSync(dir + "/key.pem"),
    cert: readFileSync(dir + "/cert.pem"),
  },
  async (req, res) => {
    assert.equal(req.headers["x-engine-key"], secret);
    active++;
    maxActive = Math.max(maxActive, active);
    if (req.url === "/api/tags") {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          models: [
            { name: "qwen2.5vl:7b" },
            { name: "mxbai-embed-large:latest" },
          ],
        }),
      );
      active--;
      return;
    }
    let body = "";
    for await (const data of req) body += data;
    const input = JSON.parse(body);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const prompt = input.messages?.[0]?.content || "";
    res.setHeader("Content-Type", "application/json");
    const content = prompt.includes("content string")
      ? { content: "Synthetic review from supplied facts" }
      : prompt.includes("ATS resume writer")
        ? {
            tailoringNotes: "Based only on source facts",
            tailoredMarkdown:
              "# Synthetic Candidate\n\nProduct designer with Figma and research experience.\n\nOriginal facts preserved.",
          }
        : { technicalSkills: "Figma, Research", title: "Product Designer" };
    res.end(
      JSON.stringify({
        done: true,
        message: { content: JSON.stringify(content) },
      }),
    );
    active--;
  },
);
const origin = "http://127.0.0.1:38172",
  name = "nextrole_ai_check_" + crypto.randomUUID().replaceAll("-", "");
const uri = "mongodb://127.0.0.1:27017/?directConnection=true";
const mongo = new MongoClient(uri);
let server;
async function post(route, fields, cookie = "") {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  const response = await fetch(origin + "/api/workspace/" + route, {
    method: "POST",
    headers: { origin, cookie },
    body,
    redirect: "manual",
  });
  assert.equal(response.status, 303);
  assert.ok(!response.headers.get("location").includes("error="));
  return response.headers.get("set-cookie")?.split(";")[0] || cookie;
}
async function run() {
  await new Promise((resolve) => mock.listen(38173, "127.0.0.1", resolve));
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "38172",
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_EXTRA_CA_CERTS: dir + "/cert.pem",
        VERCEL: "",
        MONGODB_URI: uri,
        MONGODB_DB: name,
        APP_URL: origin,
        AI_PROVIDER: "ollama",
        OLLAMA_BASE_URL: "https://localhost:38173",
        AI_ENGINE_TOKEN: secret,
      },
    },
  );
  await mongo.connect();
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const db = mongo.db(name);
  const cookie = await post("register", {
    name: "Synthetic Candidate",
    username: "candidate",
    email: "candidate@example.invalid",
    password: crypto.randomUUID(),
  });
  await post(
    "upload",
    {
      resume: new File(
        [
          "Synthetic Candidate\nProduct Designer\nSkills: Figma, Research\nExperience: Design systems and usability testing.",
        ],
        "resume.txt",
      ),
    },
    cookie,
  );
  const user = await db.collection("users").findOne({ username: "candidate" });
  const master = await db
    .collection("masterResumes")
    .findOne({ userId: user._id });
  const wait = async (id) => {
    for (let i = 0; i < 40; i++) {
      const response = await fetch(origin + "/api/ai/tasks/" + id, {
        headers: { cookie },
      });
      assert.equal(response.status, 200);
      const task = await response.json();
      if (["completed", "failed"].includes(task.state)) return task;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Task timeout");
  };
  await post(
    "upload",
    {
      resume: new File(
        [Buffer.from("89504e470d0a1a0a0000", "hex")],
        "image-resume.png",
        { type: "image/png" },
      ),
    },
    cookie,
  );
  const profile = await db
    .collection("aiTasks")
    .findOne({ userId: user._id, kind: "profile" });
  assert.equal((await wait(profile._id)).state, "completed");
  const imageTask = await db
    .collection("aiTasks")
    .findOne({
      userId: user._id,
      kind: "profile",
      resumeId: { $ne: master._id },
    });
  assert.equal((await wait(imageTask._id)).state, "completed");
  const imageResume = await db
    .collection("masterResumes")
    .findOne({ _id: imageTask.resumeId });
  assert.equal(imageResume.parseStatus, "parsed");
  assert.ok(imageResume.text.includes("Figma"));
  const health = await fetch(origin + "/api/ai/status", {
    headers: { cookie },
  });
  assert.equal(health.status, 200);
  const sourceId = "a".repeat(64);
  await db.collection("applications").insertOne({
    userId: user._id,
    sourceId,
    title: "Product Designer",
    company: "Synthetic Company",
    description:
      "Design products using Figma, research and documented design systems.",
  });
  const rewrite = async () => {
    const response = await fetch(
      origin + "/api/applications/" + sourceId + "/rewrite",
      {
        method: "POST",
        headers: { origin, cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "cloud-ai", masterResumeId: master._id }),
      },
    );
    assert.equal(response.status, 202);
    return (await response.json()).taskId;
  };
  const id = await rewrite();
  assert.equal((await wait(id)).state, "completed");
  assert.ok(
    (
      await db.collection("tailoredResumes").findOne({ userId: user._id })
    ).content.includes("Synthetic Candidate"),
  );
  assert.equal((await fetch(origin + "/api/ai/tasks/" + id)).status, 401);
  const other = await post("register", {
    name: "Other Candidate",
    username: "other",
    email: "other@example.invalid",
    password: crypto.randomUUID(),
  });
  assert.equal(
    (
      await fetch(origin + "/api/ai/tasks/" + id, {
        headers: { cookie: other },
      })
    ).status,
    404,
  );
  const second = await rewrite();
  await db
    .collection("tailoredResumes")
    .updateOne(
      { userId: user._id, sourceId },
      { $set: { content: "Manual edit", updatedAt: new Date() } },
    );
  assert.equal((await wait(second)).state, "failed");
  assert.equal(
    (await db.collection("tailoredResumes").findOne({ userId: user._id }))
      .content,
    "Manual edit",
  );
  for (const kind of ["analysis", "cover-letter", "screenshot"]) {
    const response = await fetch(
      origin + "/api/applications/" + sourceId + "/ai",
      {
        method: "POST",
        headers: { origin, cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          ...(kind === "screenshot" ? { image: "c3ludGhldGlj" } : {}),
        }),
      },
    );
    assert.equal(response.status, 202);
    assert.equal(
      (await wait((await response.json()).taskId)).state,
      "completed",
    );
  }
  const suggestions = await db
    .collection("applications")
    .findOne({ userId: user._id, sourceId });
  assert.equal(
    suggestions.aiCoverLetter,
    "Synthetic review from supplied facts",
  );
  assert.equal(suggestions.aiAnalysis, "Synthetic review from supplied facts");
  assert.equal(
    suggestions.aiScreenshot,
    "Synthetic review from supplied facts",
  );
  assert.equal(maxActive, 1);
  console.log(
    "PASS: queued profile and rewrite, owner isolation, manual edit preservation, model serialization",
  );
}
run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    server?.kill();
    mock.close();
    await mongo
      .db(name)
      .dropDatabase()
      .catch(() => {});
    await mongo.close();
  });
