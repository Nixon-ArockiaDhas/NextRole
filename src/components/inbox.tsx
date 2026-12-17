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
      {(process.env.AI_PROVIDER === "ollama" || process.env.VERCEL && process.env.NVIDIA_API_KEY) && (
        <p>Cloud AI generation sends your resume, extracted profile and job details to your configured provider. Daily semantic matching also sends profile and job text when enabled.</p>
      )}
      <InboxList {...result} />
    </>
  );
}
