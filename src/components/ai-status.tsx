import { Card } from "@/components/ui/card";
import {EngineConnection} from "./engine-connection";
import {ResumeParseProgress} from "./resume-parse-progress";
import { database } from "@/services/database";
import { resumeAiConfig } from "@/services/resume-rewriter";
export async function AiStatus({ userId, compact = false }: { userId: string; compact?: boolean }) {
  const config = resumeAiConfig();
  const { db } = await database();
  const tasks = await db
    .collection("aiTasks")
    .find(
      { userId, ...(compact ? {kind:"profile"} : {}), expiresAt: { $gt: new Date() } },
      { projection: { kind: 1, state: 1, createdAt: 1, resumeId: 1 } },
    )
    .sort({ createdAt: -1 })
    .limit(10)
    .toArray();
  if (compact) {
    const task = tasks[0];
    return task ? <ResumeParseProgress key={String(task._id)} taskId={String(task._id)} initialState={task.state} resumeId={task.resumeId}/> : null;
  }
  return (
    <Card className="panel form-panel">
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
      {tasks.filter(task => task.kind === "profile" && ["queued", "processing"].includes(task.state)).slice(0, 1).map(task => <ResumeParseProgress key={String(task._id)} taskId={String(task._id)}/>)}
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
    </Card>
  );
}
