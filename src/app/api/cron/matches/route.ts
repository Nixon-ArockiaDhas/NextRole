import {after} from "next/server";
import {processNextAiTask} from "@/services/ai/tasks";
import { database } from "@/services/database";
import { discoverMatches } from "@/services/discovery";

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return new Response(null, { status: 401 });
  }
  const { db } = await database();
  const users = db
    .collection<{ _id: string }>("users")
    .find({}, { projection: { _id: 1 } });
  const publicBoards = new Map<string, Promise<unknown[]>>();
  let searched = 0,
    failed = 0,
    skipped = 0;
  async function search(user: { _id: string }) {
    try {
      const result = await discoverMatches(user._id, publicBoards);
      if (!result) skipped++;
      else if (!result.reachable) failed++;
      else searched++;
    } catch {
      failed++;
    }
  }
  let batch: Promise<void>[] = [];
  for await (const user of users) {
    batch.push(search(user));
    if (batch.length === 3) {
      await Promise.all(batch);
      batch = [];
    }
  }
  await Promise.all(batch);
  after(()=>processNextAiTask());
  return Response.json(
    { searched, failed, skipped },
    { status: failed ? 503 : 200, headers: { "Cache-Control": "no-store" } },
  );
}
