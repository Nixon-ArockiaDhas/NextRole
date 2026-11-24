import { audit, database } from "./database";
import { canonicalCaptures, type PortalCapture } from "./portal-capture-schema";

type CapturedJob = PortalCapture & { portal: string; userId: string; capturedAt: Date };
export async function importPortalCaptures(userId: string, rows: PortalCapture[]) {
  const records = canonicalCaptures(rows);
  const { client, db } = await database();
  await client.withSession(session => session.withTransaction(async () => {
    const capturedAt = new Date();
    await db.collection<CapturedJob>("portalCaptures").bulkWrite(records.map(record => ({ updateOne: {
      filter: { userId, url: record.url }, update: { $set: { ...record, userId, capturedAt } }, upsert: true,
    } })), { session });
    await audit(userId, "Visible portal jobs imported", "portal-capture", "USER", session, { count: records.length });
  }));
  return records.length;
}
export async function loadPortalCaptures(userId: string) {
  const { db } = await database();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  return db.collection<CapturedJob>("portalCaptures").find({ userId, capturedAt: { $gte: since } }, {
    projection: { _id: 0, userId: 0 },
  }).sort({ capturedAt: -1 }).limit(60).toArray();
}
