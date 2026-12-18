import { applicationOrigin } from "@/services/request-origin";
import {enqueueAiTask,processNextAiTask} from "@/services/ai/tasks";
import {resumeAiConfig} from "@/services/resume-rewriter";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { currentAccount, limit } from "@/services/accounts";
import { audit, database } from "@/services/database";
import { rewriteResumeWithLocalLlm } from "@/services/local-llm-rewriter";
import { offlineTailorResume } from "@/services/offline-resume-nlp";
import type { Profile } from "@/services/resumes";
import { rewriteResumeForJob } from "@/services/resume-rewriter";
import { trackingId } from "@/services/tracking-schema";

export const maxDuration=300;

const bodySchema = z.object({
  mode: z.enum(["offline-nlp", "local-llm", "cloud-ai"]).default("offline-nlp"),
  masterResumeId: z.string().trim().max(100).optional(),
  instructions: z.string().trim().max(1000).optional(),
  jobDescription: z.string().trim().max(25000).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ sourceId: string }> },
) {
  const origin=applicationOrigin(request);
  if(request.headers.get("origin") !== origin)return new Response(null,{status:403});
  const account = await currentAccount();
  if (!account) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { sourceId } = await context.params;
  if (!trackingId.safeParse(sourceId).success) {
    return NextResponse.json({ error: "Invalid job identifier." }, { status: 400 });
  }

  if (!(await limit(`rewrite:${account._id}`, 20))) {
    return NextResponse.json({ error: "Rate limit reached. Try again later." }, { status: 429 });
  }

  let parsedBody: z.infer<typeof bodySchema>;
  try {
    parsedBody = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  if(parsedBody.mode === "cloud-ai" && !resumeAiConfig().key)return NextResponse.json({error:"The Qwen cloud engine is not connected yet."},{status:503});
  const { client, db } = await database();
  const userId = account._id;

  const job = await db.collection<{
    userId: string;
    sourceId: string;
    title: string;
    company: string;
    location?: string;
    description?: string;
  }>("applications").findOne({ userId, sourceId, removed: { $ne: true } });

  if (!job) {
    return NextResponse.json({ error: "Tracked job not found." }, { status: 404 });
  }

  const description = (parsedBody.jobDescription || job.description || "").trim();
  if (description.length < 30) {
    return NextResponse.json(
      { error: "Add or scrape a job description (at least 30 characters) before rewriting your resume." },
      { status: 400 },
    );
  }

  const resumeQuery = parsedBody.masterResumeId
    ? { _id: parsedBody.masterResumeId, userId }
    : { userId };

  const masterResume = await db
    .collection<{ _id: string; userId: string; name: string; text: string }>("masterResumes")
    .find(resumeQuery)
    .sort({ uploadedAt: -1 })
    .limit(1)
    .next();

  if (!masterResume || !masterResume.text?.trim()) {
    return NextResponse.json(
      { error: "Upload a readable PDF, DOCX, or TXT master resume in Resume Studio first." },
      { status: 400 },
    );
  }

  const profileDoc = await db
    .collection<{ fields: Profile }>("userProfiles")
    .findOne({ userId });

  try {
    const rewriteInput = {
      jobTitle: job.title,
      company: job.company,
      location: job.location,
      jobDescription: description,
      masterResumeText: masterResume.text,
      profile: profileDoc?.fields,
      instructions: parsedBody.instructions,
    };

    if(parsedBody.mode === "cloud-ai" && resumeAiConfig().provider === "ollama") {
      const previous=await db.collection("tailoredResumes").findOne({userId,sourceId},{projection:{updatedAt:1}});
      const taskId=await enqueueAiTask({kind:"rewrite",userId,sourceId,resumeId:masterResume._id,resumeName:masterResume.name,input:rewriteInput,expectedUpdatedAt:previous?.updatedAt || null});
      after(()=>processNextAiTask(userId));
      return NextResponse.json({taskId,state:"queued"},{status:202});
    }
    const result =
      parsedBody.mode === "offline-nlp"
        ? offlineTailorResume(rewriteInput)
        : parsedBody.mode === "local-llm"
          ? await rewriteResumeWithLocalLlm(rewriteInput)
          : await rewriteResumeForJob(rewriteInput);

    const now = new Date();
    await client.withSession((session) =>
      session.withTransaction(async () => {
        if (parsedBody.jobDescription && parsedBody.jobDescription !== job.description) {
          await db.collection("applications").updateOne(
            { userId, sourceId },
            { $set: { description, updatedAt: now } },
            { session },
          );
        }
        await db.collection("tailoredResumes").updateOne(
          { userId, sourceId },
          {
            $set: {
              userId,
              sourceId,
              masterResumeId: masterResume._id,
              masterResumeName: masterResume.name,
              content: result.tailoredMarkdown,
              tailoringNotes: result.tailoringNotes,
              instructions: parsedBody.instructions || "",
              updatedAt: now,
            },
            $setOnInsert: { createdAt: now },
          },
          { upsert: true, session },
        );
        await audit(userId, "Tailored resume generated", sourceId, "AI", session, {
          jobTitle: job.title,
          company: job.company,
          masterResumeId: masterResume._id,
        });
      }),
    );

    return NextResponse.json({
      tailoringNotes: result.tailoringNotes,
      tailoredMarkdown: result.tailoredMarkdown,
      masterResumeId: masterResume._id,
      updatedAt: now.toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Resume rewrite failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
