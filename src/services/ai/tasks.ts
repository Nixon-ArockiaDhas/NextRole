import { z } from "zod";
import { randomUUID } from "node:crypto";
import { database } from "../database";
import { rewriteResumeForJob } from "../resume-rewriter";
import { ollamaJson, inferenceContext, InferencePending } from "./ollama";
import type { Profile } from "../resumes";

type RewriteInput = Parameters<typeof rewriteResumeForJob>[0];
type Task = {
  _id: string;
  userId: string;
  kind: "rewrite" | "profile" | "cover-letter" | "analysis" | "screenshot";
  state: "queued" | "processing" | "completed" | "failed";
  sourceId?: string;
  resumeId: string;
  resumeName?: string;
  input?: RewriteInput;
  image?: string;
  expectedUpdatedAt?: Date | null;
  createdAt: Date;
  expiresAt: Date;
  leaseUntil?: Date;
  result?: Record<string, unknown>;
  error?: string;
  remoteJobId?: string;
};
export async function enqueueAiTask(
  task: Pick<
    Task,
    | "userId"
    | "kind"
    | "sourceId"
    | "resumeId"
    | "resumeName"
    | "image"
    | "input"
    | "expectedUpdatedAt"
  >,
) {
  const { db } = await database();
  const _id = randomUUID();
  await db.collection<Task>("aiTasks").insertOne({
    ...task,
    _id,
    state: "queued",
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 7 * 86400000),
  });
  return _id;
}
export async function processNextAiTask(userId?: string) {
  if (process.env.AI_PROVIDER !== "ollama" || !process.env.OLLAMA_BASE_URL || !process.env.AI_ENGINE_TOKEN) return;
  const { db, client } = await database();
  const lockId = "remote-ai",
    owner = randomUUID(),
    now = new Date();
  const locks = db.collection<{ _id: string; owner: string; leaseUntil: Date }>(
    "aiEngineLeases",
  );
  // One model request at a time across all Vercel instances.
  try {
    const lease = await locks.findOneAndUpdate(
      { _id: lockId, leaseUntil: { $lte: now } },
      { $set: { owner, leaseUntil: new Date(Date.now() + 285000) } },
      { upsert: true, returnDocument: "after" },
    );
    if (!lease) return;
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return;
    throw error;
  }
  const tasks = db.collection<Task>("aiTasks");
  let task: Task | null = null;
  try {
    task = await tasks.findOneAndUpdate(
      {
        ...(userId ? { userId } : {}),
        expiresAt: { $gt: now },
        $or: [
          { state: "queued" },
          { state: "processing", leaseUntil: { $lte: now } },
        ],
      },
      {
        $set: {
          state: "processing",
          leaseUntil: new Date(Date.now() + 285000),
        },
      },
      { sort: { createdAt: 1 }, returnDocument: "after" },
    );
    if (!task) return;
    if (task.kind === "rewrite" && task.input) {
      const result = await rewriteResumeForJob(task.input);
      const { userId, sourceId } = task;
      const updatedAt = new Date();
      await client.withSession((session) =>
        session.withTransaction(async () => {
          const job = await db
            .collection("applications")
            .findOne({ userId, sourceId, removed: { $ne: true } }, { session });
          const master = await db
            .collection<{_id:string;userId:string}>("masterResumes")
            .findOne(
              { _id: task!.resumeId, userId },
              { session, projection: { _id: 1 } },
            );
          if (!job || !master) throw new Error("Source removed");
          const existing = await db
            .collection("tailoredResumes")
            .findOne({ userId, sourceId }, { session });
          const expected = task!.expectedUpdatedAt;
          if (
            existing &&
            (!expected ||
              new Date(existing.updatedAt).getTime() !==
                new Date(expected).getTime())
          )
            throw new Error("Draft changed");
          await db.collection("tailoredResumes").updateOne(
            { userId, sourceId },
            {
              $set: {
                content: result.tailoredMarkdown,
                tailoringNotes: result.tailoringNotes,
                masterResumeId: task!.resumeId,
                masterResumeName: task!.resumeName,
                instructions: task!.input!.instructions || "",
                updatedAt,
              },
              $setOnInsert: { createdAt: updatedAt },
            },
            { session, upsert: true },
          );
          await tasks.updateOne(
            { _id: task!._id },
            {
              $set: {
                state: "completed",
                result: { ...result, updatedAt: updatedAt.toISOString() },
              },
              $unset: { input: "", image: "", leaseUntil: "" },
            },
            { session },
          );
        }),
      );
    } else if (
      ["cover-letter", "analysis", "screenshot"].includes(task.kind) &&
      task.input
    ) {
      const { userId, sourceId, kind } = task;
      const instructions =
        kind === "cover-letter"
          ? "Write a concise cover letter using only facts in the supplied resume. Never invent achievements, metrics or qualifications. Return a JSON object with a content string."
          : kind === "screenshot"
            ? "Transcribe the readable job details from the screenshot. Clearly mark text you cannot read. Do not invent missing details. Return a JSON object with a content string."
            : "Compare the candidate resume with the job. Explain evidence of matching skills, missing requirements and unknowns. Do not predict hiring outcomes. Return a JSON object with a content string.";
      const result = z
        .object({ content: z.string().min(1).max(15000) })
        .parse(
          await ollamaJson(
            instructions,
            {
              ...task.input,
              masterResumeText: task.input.masterResumeText.slice(0, 10000),
              jobDescription: task.input.jobDescription.slice(0, 8000),
            },
            task.image ? [task.image] : undefined,
          ),
        );
      const field =
        kind === "cover-letter"
          ? "aiCoverLetter"
          : kind === "screenshot"
            ? "aiScreenshot"
            : "aiAnalysis";
      const saved = await db
        .collection("applications")
        .updateOne(
          { userId, sourceId, removed: { $ne: true } },
          { $set: { [field]: result.content } },
        );
      if (!saved.matchedCount) throw new Error("Source removed");
      await tasks.updateOne(
        { _id: task._id },
        {
          $set: { state: "completed", result },
          $unset: { input: "", image: "", leaseUntil: "" },
        },
      );
    } else if (task.kind === "profile") {
      const { extractProfile, profileFromStoredResume } =
        await import("../resumes");
      const resume = await db
        .collection<{ _id: string; text: string; extracted: Profile; mime?:string;base64?:string }>(
          "masterResumes",
        )
        .findOne({ _id: task.resumeId, userId: task.userId });
      if (!resume) throw new Error("Source removed");
      const {resumeImages}=await import("../resume-vision");
      const images=resume.mime === "text/plain" ? undefined : task.remoteJobId ? undefined : await resumeImages(resume.base64 || "",resume.mime || "");
      const text=resume.mime === "text/plain" ? Buffer.from(resume.base64 || "","base64").toString("utf8") : "";
      const taskId = task._id;
      const fields = await inferenceContext.run({
        jobId:task.remoteJobId,
        saveJob:async remoteJobId=>{await tasks.updateOne({_id:taskId},{$set:{remoteJobId}});},
      },()=>extractProfile(text, images));
      await profileFromStoredResume(task.userId, task.resumeId, fields);
      await db.collection<{_id:string;text:string;userId:string}>("masterResumes").updateOne({_id:task.resumeId,userId:task.userId},{$set:{text:Object.entries(fields).map(([key,value])=>key+": "+value).join("\n")}});
      await tasks.updateOne(
        { _id: task._id },
        { $set: { state: "completed" }, $unset: { leaseUntil: "", remoteJobId: "" } },
      );
    }
  } catch (error) {
    if (task && error instanceof InferencePending) {
      await tasks.updateOne({_id:task._id},{$set:{state:"queued"},$unset:{leaseUntil:""}});
      if (!process.env.VERCEL) {
        const owner=task.userId;
        setTimeout(()=>{void processNextAiTask(owner).catch(()=>console.warn("Local AI retry is pending"));},2000).unref();
      }
      return;
    }
    const message = error instanceof Error ? error.message : "";
    const errorCode = error instanceof SyntaxError ? "invalid_json" : error instanceof z.ZodError ? "invalid_fields" :
      /time limit|processing limit|within the time/i.test(message) ? "inference_timeout" :
      /host|connection|reached|unavailable|expired|warming up/i.test(message) ? "engine_unavailable" : "processing_failed";
    if (task) {
      console.warn("AI task failed", { taskId: task._id, kind: task.kind, code: errorCode });
      await tasks.updateOne(
        { _id: task._id },
        {
          $set: {
            state: "failed",
            errorCode,
            error:
              errorCode === "inference_timeout" ? "Processing took too long. Your resume is saved; try again shortly." :
              errorCode === "engine_unavailable" ? "The cloud engine is unavailable. Your resume is saved; retry when connected." :
              "Could not fill your profile. Your saved resume is safe. Please retry.",
          },
          $unset: { input: "", image: "", leaseUntil: "" },
        },
      );
    }
  } finally {
    await locks.deleteOne({ _id: lockId, owner });
  }
}
