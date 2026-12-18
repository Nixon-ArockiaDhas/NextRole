import {ollamaJson} from "./ai/ollama";
import {normalizeProfileOutput} from "./ai/profile-output";
import { aiConfiguration } from "./ai/config";
import { createHash } from "node:crypto";
import type { Binary, ClientSession } from "mongodb";
import { z } from "zod";
import { audit, database } from "./database";
import { profileFromResumeText } from "./resume-profile";

export const profileFields = {
  name: "Full name", username: "Username", email: "Contact email", phone: "Phone",
  location: "Location", linkedin: "LinkedIn URL", portfolio: "Portfolio URL", links: "Other professional links",
  title: "Current designation", company: "Current company", pastRoles: "Previous roles and companies",
  experience: "Total years of experience", relevantExperience: "Relevant years of experience",
  technicalSkills: "Technical skills", softSkills: "Soft skills", education: "Education",
  certifications: "Certifications", projects: "Projects", industries: "Industry experience",
  summary: "Professional summary", achievements: "Achievements", languages: "Languages",
  awards: "Awards", publications: "Publications",
  targetTitles: "Preferred job titles", targetCompanies: "Preferred companies", targetIndustries: "Preferred industries",
  targetLocations: "Preferred locations", workMode: "Work arrangement", employment: "Employment type",
  targetExperience: "Preferred experience range", notice: "Notice period", salary: "Expected salary",
  keywords: "Keywords", exclusions: "Excluded companies and categories",
} as const;

export type Field = keyof typeof profileFields;
export type Profile = Partial<Record<Field, string>>;
export const profileSchema = z.partialRecord(z.enum(Object.keys(profileFields) as [Field, ...Field[]]), z.string().trim().max(2000));
const extractedFields = Object.keys(profileFields) as Field[];

export interface MasterResume {
  _id: string;
  userId: string;
  name: string;
  mime: string;
  file?: Binary; // Legacy uploads
  base64?: string;
  sha256: string;
  uploadedAt: Date;
  text: string;
  parseStatus: "parsed" | "local" | "unconfigured" | "failed" | "no_text" | "unreadable" | "image_saved" | "queued";
  extracted: Profile;
}

async function readText(bytes: Buffer, mime: string) {
  if (mime === "application/pdf") {
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: new Uint8Array(bytes) });
    try {
      return (await parser.getText()).text;
    } finally {
      await parser.destroy();
    }
  }
  if (mime.endsWith("document")) {
    const mammoth = await import("mammoth");
    return (await mammoth.extractRawText({ buffer: bytes })).value;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export async function extractProfile(text: string, image?:string) {
  const config = aiConfiguration();
  if (!config.key) throw new Error("AI provider key missing");
  if (!text.trim() && !image) throw new Error("Resume has no readable content");
  const fields = profileSchema.parse(normalizeProfileOutput(await ollamaJson(
    "Extract explicitly stated candidate facts into ONE compact flat JSON object. Use the exact field keys below. Every value must be a plain string; join skills and other lists with commas. Omit unknown or unstated fields. Keep summaries under 400 characters and all other values concise. Never invent employment, dates, qualifications, skills, preferences, or calculate experience from dates. Do not repeat the resume or include explanations. Fields: "+JSON.stringify(profileFields),
    {resume:text.slice(0,25000)},image?[image]:undefined), extractedFields, text));
  return Object.fromEntries(extractedFields.flatMap(key=>fields[key] ? [[key,fields[key]]] : []));
}

const mimeTypes: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
};

async function readUpload(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = Object.hasOwn(mimeTypes, extension) ? mimeTypes[extension] : undefined;
  if (!mime || !file.size || file.size > 4 * 1024 * 1024) return null;
  if (mime.startsWith("image/") && file.size > 2 * 1024 * 1024)return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  if(extension === "png" && bytes.subarray(0,8).toString("hex") !== "89504e470d0a1a0a")return null;
  if(["jpg","jpeg"].includes(extension) && bytes.subarray(0,3).toString("hex") !== "ffd8ff")return null;
  if(extension === "webp" && (bytes.subarray(0,4).toString()!=="RIFF" || bytes.subarray(8,12).toString()!=="WEBP"))return null;
  if (extension === "pdf" && bytes.subarray(0, 5).toString() !== "%PDF-") return null;
  if (extension === "docx" && bytes.subarray(0, 4).toString("hex") !== "504b0304") return null;
  if (extension === "txt" && bytes.includes(0)) return null;
  return { bytes, mime, name: file.name.slice(0, 180) };
}

export async function readLetter(file: File) {
  const upload = await readUpload(file);
  if (!upload) return null;
  const {bytes, mime, name} = upload;
  if(mime.startsWith("image/"))return null;
  const text = (await readText(bytes, mime)).trim();
  return text ? {text, mime, name, base64: bytes.toString("base64")} : null;
}

export async function uploadResume(userId: string, file: File) {
  const upload = await readUpload(file);
  if (!upload) return null;
  const {bytes, mime, name} = upload;
  const resume: MasterResume = {
    _id: crypto.randomUUID(), userId, name, mime, base64: bytes.toString("base64"),
    sha256: createHash("sha256").update(bytes).digest("hex"), uploadedAt: new Date(),
    text: "", parseStatus: "unreadable", extracted: {},
  };
  const image = mime.startsWith("image/");
  try {
    if(!image)resume.text = (await readText(bytes, mime)).trim().slice(0, 50_000);
    resume.extracted = profileFromResumeText(resume.text);
    resume.parseStatus = Object.keys(resume.extracted).length ? "local" : resume.text ? "unconfigured" : "no_text";
  } catch {
    if (mime === "text/plain") return null;
  }
  if(image)resume.parseStatus=aiConfiguration().key ? "queued" : "image_saved";
  const useQwen = Boolean((resume.text || image) && aiConfiguration().key);
  if (useQwen) {
    resume.parseStatus = "queued";
    // Let Qwen supply the profile fields rather than pre-filling them with heuristics.
    resume.extracted = {};
  }
  const { client, db } = await database();
  await client.withSession((session) => session.withTransaction(async () => {
    await db.collection<MasterResume>("masterResumes").insertOne(resume, { session });
    await audit(userId, "Master resume uploaded", resume._id, "USER", session, { extraction: resume.parseStatus });
    if (Object.keys(resume.extracted).length) {
      await fillProfile(userId, resume._id, resume.extracted, resume.parseStatus === "parsed" ? "AI" : "SYSTEM", session);
    }
  }));
  if (useQwen) {
    const {enqueueAiTask}=await import("./ai/tasks");
    await enqueueAiTask({kind:"profile",userId,resumeId:resume._id});
  }
  return resume.parseStatus;
}

async function fillProfile(userId: string, resumeId: string, extracted: Profile, actor: "AI" | "SYSTEM", session: ClientSession) {
  const { db } = await database();
  const profiles = db.collection<{ _id: string; userId: string; fields: Profile }>("userProfiles");
  const existing = await profiles.findOne({ _id: userId }, { session });
  const missing = Object.fromEntries(Object.entries(extracted).filter(([key]) => !existing?.fields[key as Field]?.trim()));
  if (Object.keys(missing).length) {
    await profiles.updateOne({ _id: userId }, { $set: { userId, fields: { ...existing?.fields, ...missing } } }, { session, upsert: true });
  }
  await audit(userId, "Resume profile extracted", resumeId, actor, session, { fieldsFilled: Object.keys(missing).length });
  return Object.keys(missing).length;
}

export async function fillProfileFromSavedResume(userId: string, resumeId: string) {
  const { client, db } = await database();
  const resume = await db.collection<MasterResume>("masterResumes").findOne(
    { _id: resumeId, userId }, { projection: { text: 1, extracted: 1, parseStatus: 1, mime:1 } },
  );
  if (!resume) return null;
  if(aiConfiguration().key) {
    const {enqueueAiTask}=await import("./ai/tasks");
    await enqueueAiTask({kind:"profile",userId,resumeId});
    return {queued:true,noFields:false,filled:0};
  }
  if(resume.mime?.startsWith("image/"))return {noFields:true,filled:0,queued:false};
  const extracted = { ...profileFromResumeText(resume.text), ...resume.extracted };
  const usedAi = false;
  const filled = await client.withSession((session) => session.withTransaction(async () => {
    await db.collection<MasterResume>("masterResumes").updateOne(
      { _id: resumeId, userId }, { $set: { extracted, ...(usedAi ? { parseStatus: "parsed" as const } : {}) } }, { session },
    );
    return fillProfile(userId, resumeId, extracted, usedAi ? "AI" : "SYSTEM", session);
  }));
  return { noFields: false, filled };
}

export async function profileFromStoredResume(userId:string,resumeId:string,fields:Profile) {
  const {db,client}=await database();
  await client.withSession(session=>session.withTransaction(async()=>{
    const saved=await db.collection<MasterResume>("masterResumes").updateOne({_id:resumeId,userId},{$set:{extracted:fields,parseStatus:"parsed"}},{session});
    if(!saved.matchedCount)throw new Error("Source removed");
    await fillProfile(userId,resumeId,fields,"AI",session);
  }));
}
