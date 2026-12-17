// Run with node tests/workspace-isolation.cjs after a production build.
// Requires a local replica set. This test only uses its own random database.
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const { MongoClient } = require("mongodb");
const origin = "http://127.0.0.1:38171";
const name = "nextrole_check_" + crypto.randomUUID().replaceAll("-", "");
const uri = "mongodb://127.0.0.1:27017/?directConnection=true";
const mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
const secret = crypto.randomUUID();
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    "38171",
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      VERCEL: "",
      CRON_SECRET: secret,
      MONGODB_URI: uri,
      MONGODB_DB: name,
      APP_URL: origin,
      NEXTROLE_EXTERNAL_INTEGRATIONS: "paused",
      LINKEDIN_PUBLIC_JOBS_LOCAL: "false",
      GREENHOUSE_JOB_BOARDS: "figma:Figma",
    },
  },
);
async function post(route, fields, cookie = "") {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  const res = await fetch(origin + "/api/workspace/" + route, {
    method: "POST",
    headers: { origin, cookie },
    redirect: "manual",
    body,
  });
  assert.equal(res.status, 303);
  const target = res.headers.get("location");
  assert.ok(!target.includes("error="), target);
  return res.headers.get("set-cookie")?.split(";")[0] || cookie;
}
async function download(id, cookie) {
  return fetch(origin + "/api/workspace/download/" + id, {
    headers: { cookie },
  });
}
async function main() {
  await mongo.connect();
  const db = mongo.db(name);
  await new Promise((r) => setTimeout(r, 1200));
  assert.match(await (await fetch(origin+"/register")).text(), /name="username"/);
  assert.match(await (await fetch(origin+"/login")).text(), /Username or email/);
  const clients = [];
  for (let i = 0; i < 10; i++) {
    const username = "reader" + i,
      email = username + "@example.invalid",
      password = crypto.randomUUID();
    const cookie = await post("register", {
      name: "Test Reader",
      username,
      email,
      password,
    });
    const text = "Product Designer\nSkills: Figma, Research\n" + username;
    await post("upload", { resume: new File([text], "resume.txt") }, cookie);
    const letter = "Hello résumé " + username;
    await post(
      "letter",
      i % 2 ? { text: letter } : { file: new File([letter], "letter.txt") },
      cookie,
    );
    const user = await db.collection("users").findOne({ username });
    assert.ok(user.passwordHash.startsWith("$2"));
    assert.ok(!user.password);
    const resume = await db
      .collection("masterResumes")
      .findOne({ userId: user._id });
    const saved = await db.collection("letters").findOne({ userId: user._id });
    assert.equal(saved.base64, Buffer.from(letter).toString("base64"));
    assert.equal(resume.base64, Buffer.from(text).toString("base64"));
    const session = await post("login", {
      email: i % 2 ? email : username.toUpperCase(),
      password,
    });
    assert.ok(session);
    clients.push({ session, id: resume._id, text, letter });
  }
  await Promise.all(
    clients.map(async ({ session, id, text, letter }, i) => {
      assert.equal(await (await download(id, session)).text(), text);
      assert.equal(
        await (await download("cover-letter", session)).text(),
        letter,
      );
      assert.equal(
        (await download(clients[(i + 1) % 10].id, session)).status,
        404,
      );
    }),
  );
  assert.equal((await download(clients[0].id, "")).status, 401);
  console.log(
    "PASS: ten users, both sign-in methods, Base64 round trips, cross-account denial",
  );
  for (const [i, body] of [undefined, new URLSearchParams({action:"logout"})].entries()) {
    const cookie = clients[i].session;
    const blocked = await fetch(origin+"/api/workspace/logout", {
      method:"POST",headers:{origin:"https://untrusted.example",cookie},body,redirect:"manual"
    });
    assert.equal(blocked.status,403);
    const response = await fetch(origin+"/api/workspace/logout", {
      method:"POST",headers:{origin,cookie},body,redirect:"manual"
    });
    assert.equal(response.status,303);
    assert.match(response.headers.get("location"),/login\?success=/);
    assert.match(response.headers.get("set-cookie"),/nextrole_session=;/);
    assert.equal((await download(clients[i].id,cookie)).status,401);
  }
  console.log("PASS: empty and populated logout forms revoke sessions, clear cookies and reject foreign origins");
  const route = origin + "/api/cron/matches";
  assert.equal((await fetch(route)).status, 401);
  const run = await fetch(route, {
    headers: { Authorization: "Bearer " + secret },
  });
  const result = await run.json();
  console.log(result);
  assert.equal(result.searched, 10);
  assert.equal(await db.collection("searchRuns").countDocuments(), 10);
}
main()
  .finally(async () => {
    server.kill();
    try {
      await mongo.db(name).dropDatabase();
    } finally {
      await mongo.close();
    }
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
