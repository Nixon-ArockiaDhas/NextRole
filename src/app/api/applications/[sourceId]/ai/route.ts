import {aiConfiguration} from "@/services/ai/config";
import { after } from "next/server";
import { z } from "zod";
import { currentAccount, limit } from "@/services/accounts";
import { database } from "@/services/database";
import { enqueueAiTask, processNextAiTask } from "@/services/ai/tasks";
import { trackingId } from "@/services/tracking-schema";
export const maxDuration = 300;
export async function POST(
  request: Request,
  { params }: { params: Promise<{ sourceId: string }> },
) {
  const origin = process.env.APP_URL
    ? new URL(process.env.APP_URL).origin
    : new URL(request.url).origin;
  if (request.headers.get("origin") !== origin)
    return new Response(null, { status: 403 });
  const account = await currentAccount();
  if (!account) return new Response(null, { status: 401 });
  if (!aiConfiguration().key)
    return Response.json(
      { error: "Remote Qwen engine is not active." },
      { status: 503 },
    );
  if (!(await limit("ai-request:" + account._id, 10)))
    return new Response(null, { status: 429 });
  const { sourceId } = await params;
  if (!trackingId.safeParse(sourceId).success)
    return new Response(null, { status: 404 });
  const size = Number(request.headers.get("content-length"));
  if (!size || size > 3000000) return new Response(null, { status: 413 });
  const parsed = z
    .object({
      kind: z.enum(["cover-letter", "analysis", "screenshot"]),
      image: z
        .string()
        .max(2800000)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/)
        .optional(),
    })
    .safeParse(await request.json().catch(() => null));
  if (
    !parsed.success ||
    (parsed.data.kind === "screenshot" && !parsed.data.image)
  )
    return new Response(null, { status: 400 });
  const { db } = await database();
  const job = await db
    .collection("applications")
    .findOne(
      { userId: account._id, sourceId, removed: { $ne: true } },
      { projection: { title: 1, company: 1, description: 1 } },
    );
  const resume = await db
    .collection<{ _id: string; text: string }>("masterResumes")
    .findOne(
      { userId: account._id, text: { $ne: "" } },
      { sort: { uploadedAt: -1 }, projection: { text: 1 } },
    );
  if (!job || !resume)
    return Response.json(
      { error: "Save a job and upload a readable resume first." },
      { status: 400 },
    );
  const taskId = await enqueueAiTask({
    userId: account._id,
    sourceId,
    resumeId: resume._id,
    kind: parsed.data.kind,
    image: parsed.data.image,
    input: {
      jobTitle: job.title,
      company: job.company,
      jobDescription: job.description || "",
      masterResumeText: resume.text,
    },
  });
  after(() => processNextAiTask(account._id));
  return Response.json({ taskId }, { status: 202 });
}
