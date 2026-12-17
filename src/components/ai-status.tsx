import {EngineConnection} from "./engine-connection";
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
          : "Qwen cloud hosting is pending. No cloud AI requests will be sent until the engine is connected."}
      </p>
      {config.key && (
        <p>
          Documents are processed by your private cloud engine. Refresh this
          page to check recent tasks. An unavailable engine leaves the original
          document available.
        </p>
      )}
      <EngineConnection/>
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
