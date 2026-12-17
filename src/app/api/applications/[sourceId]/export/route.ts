import { NextResponse } from "next/server";
import { currentAccount } from "@/services/accounts";
import { database } from "@/services/database";
import { exportResumeToDocx, exportResumeToPdf, markdownToPlainText } from "@/services/resume-export";
import { trackingId } from "@/services/tracking-schema";

function safeFilename(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "tailored-resume";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ sourceId: string }> },
) {
  const account = await currentAccount();
  if (!account) return new NextResponse("Unauthorized", { status: 401 });

  const { sourceId } = await context.params;
  if (!trackingId.safeParse(sourceId).success) {
    return new NextResponse("Invalid job identifier", { status: 400 });
  }

  const format = new URL(request.url).searchParams.get("format") || "pdf";
  if (!["pdf", "docx", "txt", "md"].includes(format)) {
    return new NextResponse("Unsupported format", { status: 400 });
  }

  const { db } = await database();
  const userId = account._id;

  const [job, tailored, profileDoc] = await Promise.all([
    db.collection<{ title: string; company: string }>("applications").findOne({ userId, sourceId, removed: { $ne: true } }),
    db.collection<{ content: string }>("tailoredResumes").findOne({ userId, sourceId }),
    db.collection<{ fields: Record<string, string> }>("userProfiles").findOne({ userId }),
  ]);

  if (!job || !tailored?.content) {
    return new NextResponse("Tailored resume not found", { status: 404 });
  }

  const filename = `${safeFilename(job.company)}-${safeFilename(job.title)}-resume`;

  if (format === "md") {
    return new NextResponse(tailored.content, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}.md"`,
      },
    });
  }

  if (format === "txt") {
    return new NextResponse(markdownToPlainText(tailored.content), {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}.txt"`,
      },
    });
  }

  if (format === "docx") {
    const buffer = await exportResumeToDocx(tailored.content);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${filename}.docx"`,
      },
    });
  }

  const pdfBuffer = await exportResumeToPdf(tailored.content, profileDoc?.fields);
  return new NextResponse(new Uint8Array(pdfBuffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}.pdf"`,
    },
  });
}
