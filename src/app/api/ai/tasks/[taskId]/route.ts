import { after } from "next/server";
import { currentAccount, limit } from "@/services/accounts";
import { database } from "@/services/database";
import { processNextAiTask } from "@/services/ai/tasks";
export const maxDuration = 300;
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const account = await currentAccount();
  if (!account) return new Response(null, { status: 401 });
  if (!(await limit("ai-status:" + account._id, 150)))
    return new Response(null, { status: 429 });
  const { taskId } = await params;
  if (!/^[a-f0-9-]{36}$/.test(taskId))
    return new Response(null, { status: 404 });
  const { db } = await database();
  const task = await db
    .collection<{
      _id: string;
      state: string;
      result?: unknown;
      error?: string;
      kind: string;
      remoteJobId?: string;
      leaseUntil?:Date;
    }>("aiTasks")
    .findOne(
      { _id: taskId, userId: account._id },
      { projection: { state: 1, result: 1, error: 1, kind: 1, remoteJobId: 1, leaseUntil: 1 } },
    );
  if (!task) return new Response(null, { status: 404 });
  if (task.state === "queued" || (task.state === "processing" && task.leaseUntil && task.leaseUntil <= new Date())) after(() => processNextAiTask(account._id));
  return Response.json(
    { state: task.state === "queued" && task.remoteJobId ? "processing" : task.state, result: task.result, error: task.error },
    { headers: { "Cache-Control": "no-store" } },
  );
}
