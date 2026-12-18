import { applicationOrigin } from "@/services/request-origin";
import {processNextAiTask} from "@/services/ai/tasks";
import {resumeAiConfig} from "@/services/resume-rewriter";
import {letterDraft,listingKey} from "@/services/job-inbox";
import {preferenceItems} from "@/services/job-fit";
import {readLetter} from "@/services/resumes";
import {offlineTailorResume} from "@/services/offline-resume-nlp";
import {findLocalGgufModel,rewriteResumeWithLocalLlm} from "@/services/local-llm-rewriter";
import { validateJobUrl,jobSourceId,scrapeJobFromUrl } from "@/services/job-url-scraper";
import { createHash } from "node:crypto";
import { trackedJobInput, trackingUpdate, trackingId } from "@/services/tracking-schema";
import { portalCaptureSchema } from "@/services/portal-capture-schema";
import { importPortalCaptures } from "@/services/portal-captures";
import { importJobAlert, MAX_ALERT_BYTES } from "../../../../services/job-alerts";
import { reviewProfile } from "../../../../services/profile-review";
import { saveLinkedInJob, removeLinkedInJob } from "../../../../services/saved-jobs";
import { after, NextRequest, NextResponse } from "next/server";
import { MongoServerError } from "mongodb";
import { z } from "zod";
import { currentAccount, usernameField, emailField, limit, login, logout, passwordField, register } from "../../../../services/accounts";
import { audit, database } from "../../../../services/database";
import { type Profile, type MasterResume, profileSchema, uploadResume, fillProfileFromSavedResume } from "../../../../services/resumes";
import { resetPassword, sendReset } from "../../../../services/reset";

type Context = { params: Promise<{ action?: string[] }> };
const privateHeaders = { "Cache-Control": "private, no-store" };
const feedback = (path: string, message: string, kind: "error" | "success") =>
  new Response(null, { status: 303, headers: { Location: `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(message)}`, ...privateHeaders } });

export const maxDuration = 300;

export async function GET(_request: NextRequest, context: Context) {
  const [action, id, extra] = (await context.params).action ?? [];
  if (!["download", "preview"].includes(action || "") || !id || extra) return new Response(null, { status: 404 });
  try {
    const account = await currentAccount();
    if (!account) return new Response(null, { status: 401, headers: privateHeaders });
    const { client, db } = await database();
    const letter = id === "cover-letter";
    const document = letter
      ? await db.collection<{name?:string;mime?:string;base64?:string;text:string;userId:string}>("letters").findOne({userId:account._id})
      : await db.collection<MasterResume>("masterResumes").findOne({ _id: id, userId: account._id });
    if (!document) return new Response(null, {status:404,headers:privateHeaders});
    const bytes = document.base64 ? Buffer.from(document.base64,"base64")
      : "file" in document && document.file ? document.file.value() : letter ? Buffer.from(document.text) : null;
    if (!bytes) return new Response(null,{status:404,headers:privateHeaders});
    await client.withSession(session => audit(account._id, letter ? "Cover letter downloaded" : "Master resume downloaded", id, "USER", session));
    const name = (document.name || "cover-letter.txt").replace(/[^a-zA-Z0-9 ._-]/g, "_");
    return new Response(new Uint8Array(bytes), { headers: {
      ...privateHeaders, "Content-Type": document.mime || "text/plain", "Content-Disposition": `${action === "preview" ? "inline" : "attachment"}; filename="${name}"`,
      ...(action === "preview" ? {"X-Frame-Options":"SAMEORIGIN", "Content-Security-Policy":"frame-ancestors 'self'; object-src 'none'"} : {}),
    } });
  } catch {
    return new Response("Workspace storage is unavailable.", { status: 503, headers: privateHeaders });
  }
}

export async function POST(request: NextRequest, context: Context) {
  const [action, extra] = (await context.params).action ?? [];
  const allowedOrigin = applicationOrigin(request);
  if (extra || !action) return new Response(null, { status: 404 });
  if (request.headers.get("origin") !== allowedOrigin) return new Response("Request origin is not allowed.", { status: 403 });
  const paths: Record<string, string> = { "job-notes":"/applications", letter:"/cover-letters", "save-match":"/recommended", login: "/login", register: "/register", forgot: "/forgot", reset: "/reset", logout: "/settings", profile: "/profile", upload: "/resumes", "fill-profile": "/resumes", "review-profile": "/resumes", "delete-resume": "/resumes", automation: "/applications", "save-job": "/applications", "remove-job": "/applications", "import-job-alert": "/applications", "import-portal-jobs": "/recommended", "view-job": "/applications", "add-job-url": "/applications", "update-job-details": "/applications", "rescrape-job": "/applications", "remove-tracking": "/applications", "track-job": "/applications", "application-status": "/applications" };
  if (!Object.hasOwn(paths, action)) return new Response(null, { status: 404 });
  if (["automation", "save-job", "remove-job", "import-job-alert", "view-job"].includes(action)) {
    return feedback("/applications", "Job search features are archived. Add a job URL in Tracked Jobs instead.", "error");
  }
  // Logout carries no form fields. Handle it before body-size checks and parsing.
  if (action === "logout") {
    try {
      const account = await currentAccount();
      if (account) await logout(account._id);
      return feedback("/login", "You have been logged out.", "success");
    } catch {
      return feedback("/settings", "Could not log out. Please try again.", "error");
    }
  }
  let path = paths[action];
  const size = Number(request.headers.get("content-length"));
  if (!Number.isFinite(size) || size <= 0 || size > (action === "save-match" || action === "job-notes" ? 250_000 : action === "upload" || action === "letter" ? 5_350_000 : action === "import-job-alert" ? MAX_ALERT_BYTES + 4096 : action === "import-portal-jobs" ? 250_000 : 80_000)) {
    return feedback(path, "The request exceeds the allowed size.", "error");
  }

  try {
    const form = await request.formData();
    if (["login", "register", "forgot", "reset"].includes(action)) {
      const token = z.string().regex(/^[\w-]{43}$/).safeParse(form.get("token"));
      if (action === "reset" && token.success) path = `/reset?token=${token.data}`;
      const email = (action === "login" ? z.union([emailField, usernameField]) : emailField).safeParse(form.get("email"));
      const password = action === "login" ? z.string().min(1).max(72).safeParse(form.get("password")) : passwordField.safeParse(form.get("password"));
      const valid = action === "reset" ? token.success && password.success : email.success && (action === "forgot" || password.success);
      if (!valid) return feedback(paths[action], "Check your details and use a password of at least 12 characters when setting a new password.", "error");
      const limitKey = action === "reset" && token.success ? token.data : email.data;
      if (!(await limit(`${action}:${limitKey}`, 8))) return feedback(paths[action], "Too many attempts. Try again in 15 minutes.", "error");
      if (action === "forgot" && email.success) {
        const configured = await sendReset(email.data);
        return feedback(path, configured ? "If an account exists, a reset link will arrive by email." : "Password reset email requires SMTP configuration.", configured ? "success" : "error");
      }
      if (action === "reset" && token.success && password.success) {
        if (await resetPassword(token.data, password.data)) return feedback("/login", "Password updated. Sign in again.", "success");
        return feedback("/forgot", "This reset link has expired or was already used.", "error");
      }
      if (!email.success || !password.success) return new Response(null, { status: 400 });
      if (action === "register") {
        if ((process.env.VERCEL || process.env.SIGNUP_CODE) && (!process.env.SIGNUP_CODE || form.get("invite") !== process.env.SIGNUP_CODE))
          return feedback(path,"Enter the private workspace invitation code.","error");
        const name = z.string().trim().min(2).max(100).safeParse(form.get("name"));
        if (!name.success) return feedback(path, "Enter your full name.", "error");
        const username = usernameField.safeParse(form.get("username"));
        if (!username.success) return feedback(path,"Choose a username with 3–32 letters, numbers, dots, underscores or hyphens. Start with a letter or number.","error");
        await register(name.data, email.data, password.data, username.data);
      } else if (!(await login(email.data, password.data))) {
        return feedback(path, "Username, email or password is incorrect.", "error");
      }
      return NextResponse.redirect(new URL("/?success="+encodeURIComponent(action === "register" ? "Account created." : "Signed in successfully."), allowedOrigin), 303);
    }

    const account = await currentAccount();
    if (!account) return feedback("/login", "Sign in to access your workspace.", "error");
    const userId = account._id;
    if (!(await limit(`${userId}:${action}`, action === "upload" ? 6 : 60))) return feedback(path, "Too many requests. Try again in 15 minutes.", "error");
    const { client, db } = await database();
    if (action === "job-notes") {
      const input = z.object({
        sourceId: trackingId, notes: z.string().max(5000), draft: z.string().max(20000)
      }).safeParse(Object.fromEntries(form));
      if (!input.success) return feedback(path, "Check your application notes and draft.", "error");
      const {sourceId,notes,draft} = input.data;
      const saved = await db.collection("applications").updateOne({userId,sourceId,removed:{$ne:true}},
        {$set:{notes,draft,updatedAt:new Date()}});
      if (!saved.matchedCount) return feedback(path,"Application unavailable.","error");
      return feedback("/applications/"+sourceId,"Application notes and draft saved.","success");
    }
    if (action === "letter") {
      const file = form.get("file");
      const pasted = String(form.get("text") ?? "").trim();
      const letter = file instanceof File && file.size ? await readLetter(file).catch(()=>null) :
        {text:pasted,name:"cover-letter.txt",mime:"text/plain",base64:Buffer.from(pasted).toString("base64")};
      if (!letter || letter.text.length > 15000) return feedback(path,"Use a readable PDF, DOCX or TXT up to 4 MB and 15,000 characters.","error");
      const {text} = letter;
      if (text) await db.collection("letters").updateOne({userId},{$set:{...letter,updatedAt:new Date()}},{upsert:true});
      else await db.collection("letters").deleteOne({userId});
      return feedback(path,text?"Cover letter saved.":"Cover letter removed.","success");
    }
    if (action === "save-match") {
      const input = z.object({
        url:z.string().max(2048),title:z.string().trim().min(1).max(300),company:z.string().max(200),
        location:z.string().max(500),description:z.string().max(18000),board:z.string().max(200)
      }).safeParse(Object.fromEntries(form));
      if (!input.success || validateJobUrl(input.data.url)?.protocol !== "https:") return feedback(path,"Invalid listing.","error");
      const job = input.data;
      const existing = await db.collection("applications").findOne({userId,url:job.url});
      const sourceId = existing?.sourceId || jobSourceId(listingKey(job.url));
      const applied = form.get("applied")==="yes";
      const [resume,letter] = await Promise.all([
        db.collection<MasterResume>("masterResumes").findOne({userId,text:{$type:"string",$ne:""}},{sort:{uploadedAt:-1},projection:{text:1,extracted:1}}),
        db.collection("letters").findOne({userId},{projection:{text:1}})
      ]);
      const skills = preferenceItems(resume?.extracted?.technicalSkills).filter(s=>job.description.toLowerCase().includes(s.toLowerCase()));
      const draft = letter?.text ? letterDraft(letter.text,job.title,job.company,skills) : "";
      const args = {jobTitle:job.title,company:job.company,jobDescription:job.description,masterResumeText:resume?.text || "",profile:resume?.extracted};
      let result: ReturnType<typeof offlineTailorResume> | null | undefined;
      if (resume && job.description && !applied) {
        if (await findLocalGgufModel()) result = await rewriteResumeWithLocalLlm(args).catch(()=>null);
        if (!result) result = offlineTailorResume(args);
      }
      const now = new Date();
      const key = {userId,sourceId};
      await client.withSession(session=>session.withTransaction(async()=>{
        const previous = await db.collection("applications").findOne(key,{session});
        const status = applied && (!previous || previous.status==="Opened") ? "Applied" : previous?.status || "Opened";
        await db.collection("applications").updateOne(key,{
          $set:{status,removed:false,updatedAt:now,...(status==="Applied" && !previous?.appliedAt ? {appliedAt:now}:{})},
          $setOnInsert:{...job,draft,createdAt:now}
        },{session,upsert:true});
        if (previous?.status!==status) await db.collection("applicationEvents").insertOne({...key,previousStatus:previous?.status,status,at:now,actor:"USER"},{session});
        if (result && resume) await db.collection("tailoredResumes").updateOne(key,{$setOnInsert:{
          content:result.tailoredMarkdown,tailoringNotes:result.tailoringNotes,masterResumeId:resume._id,updatedAt:now,createdAt:now
        }},{upsert:true,session});
        await audit(userId,"Match tracked",sourceId,"USER",session,{status});
      }));
      return feedback(applied?"/applications":"/applications/"+sourceId,applied?"Tracker updated.":"Saved. Review your drafts before submitting.","success");
    }
    if (action === "upload") {
      const file = form.get("resume");
      const status = file instanceof File ? await uploadResume(userId, file) : null;
      if(status && process.env.AI_PROVIDER === "ollama")after(()=>processNextAiTask(userId));
      if (!status) return feedback(path, "Choose a PDF or TXT up to 4 MB, or a PNG, JPEG or WebP image up to 2 MB.", "error");
      const message = {
        parsed: "Original saved. Extracted details were used to fill blank profile fields.",
        local: "Original saved. Available details were used to fill blank profile fields.",
        unconfigured: "Original saved. No profile fields could be extracted from this document.",
        failed: "Original saved. The AI provider could not extract a profile.",
        no_text: "Original saved. This document has no extractable text.",
        unreadable: "Original saved. The document parser could not read its contents.",
        queued:"Resume uploaded. Preparing your profile.",
        image_saved:"Image saved. Analysis will be available when the Qwen engine is connected.",
      }[status];
      return feedback(path, message, "success");
    }
    if (action === "import-portal-jobs") {
      let data: unknown;
      try { data = JSON.parse(String(form.get("jobs") ?? "")); } catch { return feedback(path, "Captured jobs could not be read.", "error"); }
      const parsed = portalCaptureSchema.safeParse(data);
      if (!parsed.success) return feedback(path, "Check job titles, locations and direct posting links before importing.", "error");
      const count = await importPortalCaptures(userId, parsed.data);
      return feedback(path, `Imported ${count} portal jobs from your browser. Listings will be matched to your profile.`, "success");
    }
    if (action === "import-job-alert") {
      const file = form.get("emailFile");
      const text = form.get("emailText");
      const hasFile = file instanceof File && file.size > 0;
      const pasted = typeof text === "string" ? text.trim() : "";
      if ((!hasFile && !pasted) || (hasFile && pasted)) return feedback(path, "Upload one .eml file or paste one alert.", "error");
      if (hasFile && (!/\.eml$/i.test(file.name) || file.size > MAX_ALERT_BYTES)) return feedback(path, "Choose an .eml file up to 1 MB.", "error");
      if (Buffer.byteLength(pasted) > MAX_ALERT_BYTES) return feedback(path, "The pasted alert exceeds 1 MB.", "error");
      const result = await importJobAlert(userId, hasFile ? Buffer.from(await file.arrayBuffer()) : pasted);
      if (!result.found) return feedback(path, "No supported direct job links were found. Try pasting the job links from the alert.", "error");
      return feedback(path, `Imported ${result.added} new job(s). ${result.found - result.added} already saved.`, "success");
    }
    if (action === "save-job") {
      const result = await saveLinkedInJob(userId, form);
      if (result === "saved") return feedback(path, "LinkedIn job saved.", "success");
      if (result === "duplicate") return feedback(path, "That LinkedIn job is already saved.", "error");
      return feedback(path, "Enter a LinkedIn job posting URL, job title, and company.", "error");
    }
    if (action === "remove-job") {
      const id = z.string().regex(/^\d{1,20}$/).safeParse(form.get("sourceId"));
      if (id.success && await removeLinkedInJob(userId, id.data)) return feedback(path, "Saved job removed.", "success");
      return feedback(path, "Saved job could not be found.", "error");
    }
    if (action === "delete-resume") {
      const id = z.uuid().safeParse(form.get("resumeId"));
      if (!id.success) return feedback(path, "Invalid resume.", "error");
      const { client, db } = await database();
      const deleted = await client.withSession(session => session.withTransaction(async () => {
        const result = await db.collection<MasterResume>("masterResumes").deleteOne({ _id: id.data, userId }, { session });
        if (!result.deletedCount) return false;
        await db.collection("profileReviews").deleteMany({ userId, resumeId: id.data }, { session });
        await audit(userId, "Master resume deleted", id.data, "USER", session);
        return true;
      }));
      return feedback(path, deleted ? "Resume deleted." : "Resume not found.", deleted ? "success" : "error");
    }
    if (action === "review-profile") {
      const input = z.object({
        resumeId: z.uuid(), revision: z.string().regex(/^[a-f0-9]{64}$/),
        fields: z.array(z.string().max(50)).max(35),
      }).safeParse({ resumeId: form.get("resumeId"), revision: form.get("revision"), fields: form.getAll("fields") });
      if (!input.success) return feedback(path, "Invalid review request.", "error");
      const result = await reviewProfile(userId, input.data.resumeId, input.data.revision, input.data.fields);
      if (result === "saved") return feedback("/profile", "Resume review approved.", "success");
      return feedback(`/resumes/${input.data.resumeId}/review`, result === "stale" ? "Your profile changed. Review the latest values and try again." : "The review could not be saved.", "error");
    }
    if (action === "fill-profile") {
      const id = z.uuid().safeParse(form.get("resumeId"));
      const result = id.success ? await fillProfileFromSavedResume(userId, id.data) : null;
      if (!result) return feedback(path, "Resume not found.", "error");
      if(result.queued){after(()=>processNextAiTask(userId));return feedback(path,"Preparing your profile.","success");}
      if (result.noFields) return feedback(path, "No profile details could be extracted from this resume.", "error");
      return feedback(path, result.filled ? `Filled ${result.filled} profile fields.` : "Your profile already has values for the extracted fields.", "success");
    }
    if (action === "view-job") {
      const input = trackedJobInput.safeParse(Object.fromEntries(form));
      if (!input.success) return feedback(path, "This job link cannot be tracked.", "error");
      const { title, company, url } = input.data;
      const canonical = new URL(url); canonical.hash = "";
      for (const key of [...canonical.searchParams.keys()]) if (key !== "jk") canonical.searchParams.delete(key);
      const sourceId = createHash("sha256").update(canonical.href).digest("hex");
      await db.collection("applications").updateOne({ userId, sourceId }, {
        $setOnInsert: { title, company, url: canonical.href, status: "Opened", interviewLevel: "", createdAt: new Date(), updatedAt: new Date() },
        $set: { lastViewedAt: new Date(), removed: false },
      }, { upsert: true });
      return new Response(null, { status: 303, headers: { Location: canonical.href, ...privateHeaders } });
    }
    if (action === "add-job-url") {
      const rawUrl = String(form.get("url") ?? "").trim();
      const scraped = await scrapeJobFromUrl(rawUrl);
      if (!scraped) return feedback("/applications", "Enter a valid public https:// job URL.", "error");
      const manualTitle = String(form.get("title") ?? "").trim().slice(0, 300);
      const manualCompany = String(form.get("company") ?? "").trim().slice(0, 200);
      const manualLocation = String(form.get("location") ?? "").trim().slice(0, 160);
      const manualDesc = String(form.get("description") ?? "").trim().slice(0, 25000);
      const title = manualTitle || scraped.title;
      const company = manualCompany || scraped.company;
      const location = manualLocation || scraped.location;
      const description = manualDesc || scraped.description;
      const now = new Date();
      await client.withSession((session) => session.withTransaction(async () => {
        await db.collection("applications").updateOne(
          { userId, sourceId: scraped.sourceId },
          {
            $set: { title, company, location, url: scraped.url, description, removed: false, updatedAt: now },
            $setOnInsert: { status: "Opened", interviewLevel: "", createdAt: now },
          },
          { upsert: true, session },
        );
        await audit(userId, "Job added from URL", scraped.sourceId, "USER", session, { url: scraped.url, title, company });
      }));
      const target = `/applications/${scraped.sourceId}`;
      return scraped.scrapeNote && !manualDesc
        ? feedback(target, scraped.scrapeNote, "error")
        : feedback(target, "Job scraped and added to your tracker.", "success");
    }
    if (action === "update-job-details") {
      const id = trackingId.safeParse(form.get("sourceId"));
      if (!id.success) return feedback("/applications", "Invalid tracked job.", "error");
      const title = String(form.get("title") ?? "").trim().slice(0, 300);
      const company = String(form.get("company") ?? "").trim().slice(0, 200);
      const location = String(form.get("location") ?? "").trim().slice(0, 160);
      const description = String(form.get("description") ?? "").trim().slice(0, 25000);
      if (!title || !company) return feedback(`/applications/${id.data}`, "Job title and company are required.", "error");
      await db.collection("applications").updateOne(
        { userId, sourceId: id.data, removed: { $ne: true } },
        { $set: { title, company, location, description, updatedAt: new Date() } },
      );
      return feedback(`/applications/${id.data}`, "Job details updated.", "success");
    }
    if (action === "rescrape-job") {
      const id = trackingId.safeParse(form.get("sourceId"));
      if (!id.success) return feedback("/applications", "Invalid tracked job.", "error");
      const existing = await db.collection<{ url?: string }>("applications").findOne({ userId, sourceId: id.data, removed: { $ne: true } });
      if (!existing?.url) return feedback(`/applications/${id.data}`, "No URL saved for this job.", "error");
      const scraped = await scrapeJobFromUrl(existing.url);
      if (!scraped) return feedback(`/applications/${id.data}`, "Saved URL is not a valid public link.", "error");
      if (!scraped.scrapedOk && !scraped.description) {
        return feedback(`/applications/${id.data}`, scraped.scrapeNote || "Could not extract details from the URL.", "error");
      }
      await db.collection("applications").updateOne(
        { userId, sourceId: id.data },
        {
          $set: {
            ...(scraped.title && scraped.title !== "Untitled Role" ? { title: scraped.title } : {}),
            ...(scraped.company && scraped.company !== "Unknown Company" ? { company: scraped.company } : {}),
            ...(scraped.location ? { location: scraped.location } : {}),
            ...(scraped.description ? { description: scraped.description } : {}),
            updatedAt: new Date(),
          },
        },
      );
      return feedback(`/applications/${id.data}`, scraped.scrapeNote || "Job details refreshed from URL.", scraped.scrapeNote ? "error" : "success");
    }
    if (action === "remove-tracking") {
      const id = trackingId.safeParse(form.get("sourceId"));
      if (!id.success) return feedback(path, "Invalid tracked job.", "error");
      await db.collection("applications").updateOne({ userId, sourceId: id.data }, { $set: { removed: true, updatedAt: new Date() } });
      return feedback(path, "Job removed from tracking.", "success");
    }
    if (action === "track-job") {
      const sourceId = z.string().regex(/^\d{1,20}$/).safeParse(form.get("sourceId"));
      if (!sourceId.success) return feedback(path, "Select a saved job.", "error");
      await client.withSession((session) => session.withTransaction(async () => {
        const job = await db.collection("savedLinkedInJobs").findOne({ userId, sourceId: sourceId.data }, { session });
        if (!job) throw new Error("Saved job missing");
        const result = await db.collection("applications").updateOne(
          { userId, sourceId: sourceId.data },
          { $setOnInsert: { userId, sourceId: sourceId.data, title: job.title, company: job.company,
            status: "Requires User Action", updatedAt: new Date(), createdAt: new Date(), schemaVersion: 1 } },
          { session, upsert: true },
        );
        if (result.upsertedCount) await audit(userId, "Application tracking started", sourceId.data, "USER", session);
      }));
      return feedback(path, "Job added to your application tracker.", "success");
    }
    if (action === "application-status") {
      const input = trackingUpdate.safeParse(Object.fromEntries(form));
      if (!input.success) return feedback(path, "Choose a status and enter the interview round when in interview.", "error");
      await client.withSession((session) => session.withTransaction(async () => {
        const previous = await db.collection("applications").findOneAndUpdate(
          { userId, sourceId: input.data.sourceId, removed: { $ne: true } },
          { $set: { status: input.data.status, interviewLevel: input.data.status === "In interview" ? input.data.interviewLevel : "", updatedAt: new Date() } }, { session },
        );
        if (!previous) throw new Error("Application missing or confirmed");
        if (input.data.status === "Applied" && !previous.appliedAt) {
          await db.collection("applications").updateOne({_id:previous._id},{$set:{appliedAt:new Date()}},{session});
        }
        await db.collection("applicationEvents").insertOne({
          userId, sourceId: input.data.sourceId, previousStatus: previous.status,
          status: input.data.status, interviewLevel: input.data.interviewLevel, at: new Date(), actor: "USER",
        }, { session });
        await audit(userId, "Application status updated", input.data.sourceId, "USER", session, {
          previousStatus: previous.status, status: input.data.status,
        });
      }));
      return feedback(path, "Application status updated.", "success");
    }
    if (action === "profile") {
      const profile = profileSchema.safeParse(Object.fromEntries(form));
      if (!profile.success) return feedback(path, "Check your profile fields and try again.", "error");
      await client.withSession((session) => session.withTransaction(async () => {
        await db.collection<{ _id: string; userId: string; fields: Profile }>("userProfiles").updateOne(
          { _id: userId }, { $set: { userId, fields: profile.data } }, { upsert: true, session },
        );
        await audit(userId, "Professional profile updated", userId, "USER", session);
      }));
      await db.collection<{_id:string;userId?:string}>("matchSnapshots").deleteMany({$or:[{_id:userId},{userId}]});
      return feedback(path, "Profile updated.", "success");
    }
    if (action === "automation") {
      const active = form.get("active");
      if (active !== "true" && active !== "false") return new Response(null, { status: 400 });
      await client.withSession((session) => session.withTransaction(async () => {
        await db.collection<{ _id: string; userId: string; active: boolean }>("userPreferences").updateOne(
          { _id: userId }, { $set: { userId, active: active === "true" } }, { upsert: true, session },
        );
        await audit(userId, active === "true" ? "Job search marked active" : "Job search paused", userId, "USER", session);
      }));
      return feedback(path, "Job search preference saved.", "success");
    }
    return new Response(null, { status: 404 });
  } catch (error) {
    if (action === "register" && error instanceof MongoServerError && error.code === 11000) {
      return feedback(path, "An account already uses this username or email. Sign in or request a reset.", "error");
    }
    console.error("NextRole operation failed", { action, type: error instanceof Error ? error.name : "unknown" });
    const type = error instanceof Error ? error.name : "";
    const message = ["MongoServerSelectionError", "MongoNetworkError", "MongoNetworkTimeoutError"].includes(type)
      ? "Cannot connect to workspace storage. Check MongoDB Atlas network access and cluster availability, then retry."
      : error instanceof MongoServerError && error.code === 18
        ? "Workspace storage rejected its database credentials. Check the database connection settings."
        : "Workspace storage or a required service is unavailable. Try again shortly.";
    return feedback(path, message, "error");
  }
}
