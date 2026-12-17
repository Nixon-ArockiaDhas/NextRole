import { createHash } from "node:crypto";
import type { Db } from "mongodb";
import { ollamaConfig, ollamaEmbeddings, cosineSimilarity } from "./ollama.ts";

export async function semanticScores(
  db: Db,
  userId: string,
  candidate: string,
  jobs: { title: string; description: string; url: string }[],
) {
  const { embeddingModel, origin } = ollamaConfig();
  const texts = [
    "Represent this sentence for searching relevant passages: " +
      candidate.slice(0, 2500),
    ...jobs.map((job) => (job.title + "\n" + job.description).slice(0, 3500)),
  ];
  const keys = texts.map((text) =>
    createHash("sha256")
      .update(origin + embeddingModel + text)
      .digest("hex"),
  );
  const cache = db.collection<{
    userId: string;
    key: string;
    vector: number[];
    expiresAt: Date;
  }>("jobEmbeddings");
  const existing = await cache
    .find({ userId, key: { $in: keys }, expiresAt: { $gt: new Date() } })
    .toArray();
  const vectors = new Map(existing.map((row) => [row.key, row.vector]));
  const missing = [...new Set(keys)].filter((key) => !vectors.has(key));
  if (missing.length) {
    const generated = await ollamaEmbeddings(
      missing.map((key) => texts[keys.indexOf(key)]),
    );
    const expiresAt = new Date(Date.now() + 30 * 86400000);
    await cache.bulkWrite(
      missing.map((key, index) => ({
        updateOne: {
          filter: { userId, key },
          update: { $set: { vector: generated[index], expiresAt } },
          upsert: true,
        },
      })),
    );
    missing.forEach((key, index) => vectors.set(key, generated[index]));
  }
  return new Map(
    jobs.map((job, index) => [
      job.url,
      cosineSimilarity(vectors.get(keys[0])!, vectors.get(keys[index + 1])!),
    ]),
  );
}
