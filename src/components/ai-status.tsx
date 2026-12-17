import { database } from "@/services/database";
import { resumeAiConfig } from "@/services/resume-rewriter";
export async function AiStatus({ userId }: { userId: string }) {
  const config = resumeAiConfig();
  const { db } = await database();
  const tasks = await db
    .collection("aiTasks")
    .find(
      { userId, expiresAt: { $gt: new Date() } },
      { projection: { kind: 1, state: 1, createdAt: 1 } },
    )
    .sort({ createdAt: -1 })
    .limit(10)
    .toArray();
  return (
    <section className="panel form-panel">
      <h2>AI processing</h2>
      <p>
        {config.key
          ? "Configured provider · " + config.provider + " · " + config.model
          : "Keyword tailoring is available. No cloud AI provider is configured."}
      </p>
      {config.provider === "ollama" && (
        <p>
          Documents are processed by your private cloud engine. Refresh this
          page to check recent tasks. An unavailable engine leaves the original
          document available.
        </p>
      )}
      {tasks.length > 0 && (
        <ul>
          {tasks.map((task) => (
            <li key={String(task._id)}>
              {task.kind.replaceAll("-", " ")}{" "}
              · {task.state}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
