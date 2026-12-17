import { readdir } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Profile } from "./resumes";

const rewriteSchema = z.object({
  tailoringNotes: z
    .union([
      z.string().trim().min(1),
      z.array(z.string().trim().min(1)).min(1).transform((items) =>
        items.map((s) => (s.startsWith("-") || s.startsWith("•") ? s : `• ${s}`)).join("\n"),
      ),
    ])
    .transform((v) => v.slice(0, 3000)),
  tailoredMarkdown: z.string().trim().min(50).max(40000),
});

export async function findLocalGgufModel(): Promise<string | null> {
  if (process.env.VERCEL) return null;
  const configured = process.env.LOCAL_LLM_MODEL_PATH?.trim();
  if (configured) return path.resolve(configured);

  const modelsDir = path.join(process.cwd(), ".local", "models");
  try {
    const entries = await readdir(modelsDir);
    const gguf = entries.find((name) => name.toLowerCase().endsWith(".gguf"));
    return gguf ? path.join(modelsDir, gguf) : null;
  } catch {
    return null;
  }
}

export async function rewriteResumeWithLocalLlm(input: {
  jobTitle: string;
  company: string;
  location?: string;
  jobDescription: string;
  masterResumeText: string;
  profile?: Profile;
  instructions?: string;
}): Promise<{ tailoringNotes: string; tailoredMarkdown: string }> {
  const modelPath = await findLocalGgufModel();
  if (!modelPath) {
    throw new Error(
      "No local .gguf model found. Place a .gguf model in .local/models/ (or set LOCAL_LLM_MODEL_PATH in .env.local), or use Offline NLP mode.",
    );
  }

  const { getLlama, LlamaChatSession } = await import("node-llama-cpp");
  const llama = await getLlama();
  const model = await llama.loadModel({ modelPath });
  const context = await model.createContext({ contextSize: 8192 });

  try {
    const session = new LlamaChatSession({
      contextSequence: context.getSequence(),
      systemPrompt: [
        "You are an expert ATS resume writer.",
        "Rewrite and tailor the candidate's master resume for the target job description.",
        "Never invent companies, titles, dates, degrees, certifications, metrics, or skills not in the master resume.",
        "Return ONLY valid JSON with two string keys: \"tailoringNotes\" and \"tailoredMarkdown\".",
      ].join("\n"),
    });

    const prompt = JSON.stringify({
      targetJob: {
        title: input.jobTitle.slice(0, 200),
        company: input.company.slice(0, 150),
        location: (input.location || "").slice(0, 100),
        description: input.jobDescription.slice(0, 8000),
      },
      candidateProfile: input.profile || {},
      masterResume: input.masterResumeText.slice(0, 10000),
      extraInstructions: (input.instructions || "").slice(0, 500),
    });

    const raw = await session.prompt(prompt, {
      temperature: 0.2,
      maxTokens: 3000,
    });

    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "");

    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) {
        return {
          tailoringNotes: "• Generated with local offline GGUF model.",
          tailoredMarkdown: cleaned,
        };
      }
      parsed = JSON.parse(match[0]);
    }
    return rewriteSchema.parse(parsed);
  } finally {
    await context.dispose();
    await model.dispose();
  }
}
