import { discoverMatches } from "@/services/discovery";
import { InboxList } from "./inbox-list";
import Link from "next/link";

export async function Inbox({ userId }: { userId: string }) {
  const result = await discoverMatches(userId);
  if (!result)
    return (
      <section className="panel form-panel">
        <h2>Start with your experience</h2>
        <p>
          Upload a readable resume or enter your preferred titles and skills.
          Add a cover letter to personalize drafts.
        </p>
        <div className="inbox-actions">
          <Link className="button" href="/resumes">
            Upload resume
          </Link>
          <Link className="button secondary" href="/profile">
            Set preferences
          </Link>
        </div>
      </section>
    );
  return (
    <>
      {(process.env.OLLAMA_BASE_URL && process.env.AI_ENGINE_TOKEN) && (
        <p>Cloud AI generation sends your resume, extracted profile and job details to your configured provider. Daily semantic matching also sends profile and job text when enabled.</p>
      )}
      {!(process.env.OLLAMA_BASE_URL && process.env.AI_ENGINE_TOKEN) && <p>Qwen is not connected. Job discovery and tracking are available. Save &amp; prepare currently creates a draft using keyword rules.</p>}
      <InboxList {...result} />
    </>
  );
}
