import { NextResponse } from "next/server";
import { z } from "zod";
import { currentAccount } from "@/services/accounts";
import { audit, database } from "@/services/database";
import { trackingId } from "@/services/tracking-schema";

const saveSchema = z.object({
  content: z.string().trim().min(10).max(50000),
  tailoringNotes: z.string().trim().max(4000).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ sourceId: string }> },
) {
  const account = await currentAccount();
  if (!account) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { sourceId } = await context.params;
  if (!trackingId.safeParse(sourceId).success) {
    return NextResponse.json({ error: "Invalid job identifier." }, { status: 400 });
  }

  let body: z.infer<typeof saveSchema>;
  try {
    body = saveSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid resume content." }, { status: 400 });
  }

  const { client, db } = await database();
  const userId = account._id;

  const job = await db.collection("applications").findOne({ userId, sourceId, removed: { $ne: true } });
  if (!job) return NextResponse.json({ error: "Tracked job not found." }, { status: 404 });

  const now = new Date();
  await client.withSession((session) =>
    session.withTransaction(async () => {
      await db.collection("tailoredResumes").updateOne(
        { userId, sourceId },
        {
          $set: {
            userId,
            sourceId,
            content: body.content,
            ...(body.tailoringNotes !== undefined ? { tailoringNotes: body.tailoringNotes } : {}),
            updatedAt: now,
          },
          $setOnInsert: { createdAt: now },
        },
        { upsert: true, session },
      );
      await audit(userId, "Tailored resume saved", sourceId, "USER", session);
    }),
  );

  return NextResponse.json({ ok: true, updatedAt: now.toISOString() });
}
