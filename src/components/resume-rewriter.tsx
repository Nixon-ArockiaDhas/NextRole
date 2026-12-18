"use client";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { notify } from "./snackbar";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Copy, Download, FileText, Globe, Linkedin, Mail, MapPin, Phone, Save, Sparkles } from "lucide-react";
import type { Profile } from "@/services/resumes";
import { parseResumeForTemplate } from "@/services/resume-template";

interface MasterResumeOption {
  _id: string;
  name: string;
  hasText: boolean;
}

export function ResumeRewriter({
  sourceId,
  initialDescription,
  masterResumes,
  initialTailoredContent,
  initialTailoringNotes,
  initialMasterResumeId,
  initialUpdatedAt,
  localModelReady = false,
  cloudAiReady = false,
  profile,
}: {
  sourceId: string;
  initialDescription: string;
  masterResumes: MasterResumeOption[];
  initialTailoredContent: string;
  initialTailoringNotes: string;
  initialMasterResumeId: string;
  initialUpdatedAt?: string;
  localModelReady?: boolean;
  cloudAiReady?: boolean;
  profile?: Profile;
}) {
  const usableResumes = masterResumes.filter((r) => r.hasText);
  const [masterResumeId, setMasterResumeId] = useState(
    initialMasterResumeId || usableResumes[0]?._id || "",
  );
  const [mode, setMode] = useState<"offline-nlp" | "local-llm" | "cloud-ai">("offline-nlp");
  const [instructions, setInstructions] = useState("");
  const [content, setContent] = useState(initialTailoredContent);
  const [notes, setNotes] = useState(initialTailoringNotes);
  const [updatedAt, setUpdatedAt] = useState(initialUpdatedAt || "");
  const [statusMessage, setStatusMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [viewMode, setViewMode] = useState<"preview" | "edit">(initialTailoredContent ? "preview" : "edit");

  async function handleRewrite() {
    notify("Preparing your tailored resume…");
    setRewriting(true);
    setStatusMessage(null);
    try {
      const response = await fetch(`/api/applications/${sourceId}/rewrite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          masterResumeId: masterResumeId || undefined,
          instructions: instructions.trim() || undefined,
          jobDescription: initialDescription,
        }),
      });
      let data = await response.json();
      if(response.status === 202 && data.taskId) {
        notify("AI task queued. You can leave this page; the result will be saved.");
        for(let attempt=0;attempt<48;attempt++) {
          await new Promise(resolve=>setTimeout(resolve,5000));
          const status=await fetch("/api/ai/tasks/"+data.taskId);
          if(!status.ok)throw new Error("Status unavailable");
          const task=await status.json();
          if(task.state === "failed")throw new Error(task.error);
          if(task.state === "completed") {data=task.result;break;}
          if(attempt===47) {
            setStatusMessage({type:"success",text:"AI is still processing. Return to this application later for the saved result."});
            return;
          }
        }
      }
      if (!response.ok) {
        setStatusMessage({ type: "error", text: data.error || "Could not rewrite resume." });
        return;
      }
      setContent(data.tailoredMarkdown);
      setNotes(data.tailoringNotes);
      setUpdatedAt(data.updatedAt || "");
      setViewMode("preview");
      setStatusMessage({ type: "success", text: "Tailored resume generated and saved." });
    } catch (error) {
      setStatusMessage({ type: "error", text: error instanceof Error ? error.message : "Could not complete resume rewriting." });
    } finally {
      setRewriting(false);
    }
  }

  async function handleSave() {
    if (!content.trim()) return;
    notify("Saving your resume…");
    setSaving(true);
    setStatusMessage(null);
    try {
      const response = await fetch(`/api/applications/${sourceId}/resume`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, tailoringNotes: notes }),
      });
      const data = await response.json();
      if (!response.ok) {
        setStatusMessage({ type: "error", text: data.error || "Could not save changes." });
        return;
      }
      setUpdatedAt(data.updatedAt || "");
      setStatusMessage({ type: "success", text: "Tailored resume saved." });
    } catch {
      setStatusMessage({ type: "error", text: "Network error while saving." });
    } finally {
      setSaving(false);
    }
  }

  async function handleCopy() {
    if (!content.trim()) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      notify("Resume copied.", "success");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify("Could not copy. Select the text and copy it manually.", "error");
    }
  }

  return (
    <Card className="panel form-panel">
      <div className="panel-head">
        <h2>
          <Sparkles size={18} /> Tailored Resume Studio
        </h2>
        {updatedAt && <small suppressHydrationWarning>Last saved: {new Date(updatedAt).toLocaleString("en-IN")}</small>}
      </div>

      {statusMessage && (
        <p role={statusMessage.type === "error" ? "alert" : "status"} className={`notice ${statusMessage.type}`}>
          {statusMessage.text}
        </p>
      )}

      {!usableResumes.length ? (
        <div className="stack">
          <p>Upload a readable PDF, DOCX, or TXT master resume in Resume Studio before generating a tailored version.</p>
          <div>
            <Link className="button" href="/resumes">
              <FileText size={16} /> Go to Resume Studio
            </Link>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="upload-form">
            <label>
              Tailoring engine
              <NativeSelect
                value={mode}
                onChange={(e) => setMode(e.target.value as "offline-nlp" | "local-llm" | "cloud-ai")}
              >
                <option value="offline-nlp">Offline NLP (Instant · 0 API calls)</option>
                {localModelReady && <option value="local-llm">
                  Local LLM (Offline GGUF)
                </option>}
                <option value="cloud-ai" disabled={!cloudAiReady}>
                  Cloud AI ({cloudAiReady ? "Configured" : "Not configured"})
                </option>
              </NativeSelect>
            </label>
            <label>
              Master resume source
              <NativeSelect
                value={masterResumeId}
                onChange={(e) => setMasterResumeId(e.target.value)}
              >
                {usableResumes.map((r) => (
                  <option key={r._id} value={r._id}>
                    {r.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label style={{ flex: 2 }}>
              Instructions (for LLM modes)
              <Input
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                maxLength={1000}
                placeholder="e.g., Emphasize distributed systems and TypeScript; keep concise"
              />
            </label>
            <Button
              type="button"
              className="button"
              onClick={handleRewrite}
              disabled={rewriting}
            >
              <Sparkles size={16} />
              {rewriting ? "Tailoring…" : content ? "Re-tailor Resume" : "Tailor Resume"}
            </Button>
          </div>

          {notes && (
            <div className="notice success" style={{ whiteSpace: "pre-wrap" }}>
              <strong>Tailoring notes:</strong>
              {"\n"}
              {notes}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <span style={{ fontWeight: 600 }}>Tailored Resume</span>
            <div style={{ display: "flex", gap: "6px" }}>
              <Button
                type="button"
                className={viewMode === "preview" ? "button compact" : "button secondary compact"}
                onClick={() => setViewMode("preview")}
                disabled={!content.trim()}
              >
                Preview
              </Button>
              <Button
                type="button"
                className={viewMode === "edit" ? "button compact" : "button secondary compact"}
                onClick={() => setViewMode("edit")}
              >
                Edit Markdown
              </Button>
            </div>
          </div>

          {viewMode === "preview" && content.trim() ? (() => {
            const doc = parseResumeForTemplate(content, profile);
            const SectionRule = ({ title }: { title: string }) => (
              <div style={{ marginTop: "26px", marginBottom: "14px" }}>
                <div style={{ position: "relative", borderTop: "1px solid #d4d4d8", marginBottom: "12px" }}>
                  <span style={{ position: "absolute", top: "-2px", left: 0, width: "32px", height: "3px", background: "#2b2b2b" }} />
                </div>
                <h2 style={{ fontSize: "1.15rem", fontWeight: 800, letterSpacing: "0.09em", textTransform: "uppercase", color: "#1f2937", margin: 0 }}>
                  {title}
                </h2>
              </div>
            );
            const ContactIcon = ({ kind }: { kind: string }) => {
              if (kind === "phone") return <Phone size={12} />;
              if (kind === "email") return <Mail size={12} />;
              if (kind === "linkedin") return <Linkedin size={12} />;
              if (kind === "location") return <MapPin size={12} />;
              return <Globe size={12} />;
            };
            return (
              <div
                style={{
                  background: "#f7f7f7",
                  color: "#4b5563",
                  border: "1px solid #d4d4d8",
                  borderBottom: "6px solid #6B21A8",
                  borderRadius: "8px",
                  boxShadow: "0 8px 28px rgba(15, 23, 42, 0.08)",
                  padding: "42px 44px 36px",
                  maxWidth: "820px",
                  fontSize: "0.88rem",
                  lineHeight: 1.55,
                }}
              >
                {/* Header */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "24px", flexWrap: "wrap", marginBottom: "10px" }}>
                  <div>
                    <h1 style={{ fontSize: "1.95rem", fontWeight: 800, letterSpacing: "0.03em", textTransform: "uppercase", color: "#1f2937", margin: "0 0 5px", lineHeight: 1.1 }}>
                      {doc.name}
                    </h1>
                    <p style={{ fontSize: "0.9rem", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "#52525b", margin: 0 }}>
                      {doc.designation}
                    </p>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: "220px" }}>
                    {doc.contacts.slice(0, 6).map((item, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.8rem", color: "#3f3f46" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "18px", height: "18px", borderRadius: "999px", background: "#2b2b2b", color: "#ffffff", flexShrink: 0 }}>
                          <ContactIcon kind={item.kind} />
                        </span>
                        {item.url ? (
                          <a href={item.url} target="_blank" rel="noreferrer" style={{ color: "#6B21A8", textDecoration: "underline", wordBreak: "break-all" }}>
                            {item.text}
                          </a>
                        ) : (
                          <span>{item.text}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* About Me */}
                {doc.about && (
                  <>
                    <SectionRule title="About Me" />
                    <p style={{ margin: 0, color: "#4b5563" }}>{doc.about}</p>
                  </>
                )}

                {/* Experience */}
                {doc.experience.length > 0 && (
                  <>
                    <SectionRule title="Experience" />
                    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                      {doc.experience.map((exp, idx) => (
                        <div key={idx} style={{ display: "grid", gridTemplateColumns: "125px 1fr", gap: "16px", alignItems: "baseline" }}>
                          <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "#52525b" }}>{exp.dates}</div>
                          <div>
                            <div style={{ fontSize: "0.92rem", fontWeight: 700, textTransform: "uppercase", color: "#1f2937" }}>{exp.role}</div>
                            {exp.company && <div style={{ fontSize: "0.83rem", color: "#6b7280", marginBottom: "6px" }}>{exp.company}</div>}
                            {exp.bullets.length > 0 && (
                              <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "4px" }}>
                                {exp.bullets.map((b, bi) => (
                                  <div key={bi} style={{ display: "flex", gap: "8px", alignItems: "flex-start", color: "#4b5563" }}>
                                    <span style={{ color: "#2b2b2b", fontWeight: 700, lineHeight: 1.45 }}>•</span>
                                    <span>{b}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Projects (if any) */}
                {doc.projects.length > 0 && (
                  <>
                    <SectionRule title="Projects" />
                    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                      {doc.projects.map((proj, idx) => (
                        <div key={idx} style={{ display: "grid", gridTemplateColumns: "125px 1fr", gap: "16px", alignItems: "baseline" }}>
                          <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "#52525b" }}>{proj.dates}</div>
                          <div>
                            <div style={{ fontSize: "0.92rem", fontWeight: 700, textTransform: "uppercase", color: "#1f2937" }}>{proj.role}</div>
                            {proj.bullets.length > 0 && (
                              <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "4px" }}>
                                {proj.bullets.map((b, bi) => (
                                  <div key={bi} style={{ display: "flex", gap: "8px", alignItems: "flex-start", color: "#4b5563" }}>
                                    <span style={{ color: "#2b2b2b", fontWeight: 700, lineHeight: 1.45 }}>•</span>
                                    <span>{b}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Expertise (Full-width row with categorized skills) */}
                {doc.skillGroups.length > 0 && (
                  <>
                    <SectionRule title="Expertise" />
                    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                      {doc.skillGroups.map((group, gi) => (
                        <div key={gi} style={{ display: "grid", gridTemplateColumns: "165px 1fr", gap: "14px", alignItems: "baseline" }}>
                          <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#2b2b2b" }}>{group.category}</div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                            {group.items.map((skill, si) => (
                              <span
                                key={si}
                                style={{
                                  fontSize: "0.78rem",
                                  color: "#27272a",
                                  background: "#e4e4e7",
                                  padding: "3px 9px",
                                  borderRadius: "4px",
                                }}
                              >
                                {skill}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Education (Separate row below Expertise, normal non-bold text) */}
                {doc.education.length > 0 && (
                  <>
                    <SectionRule title="Education" />
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                      {doc.education.map((edu, idx) => (
                        <div key={idx} style={{ display: "grid", gridTemplateColumns: "125px 1fr", gap: "16px", alignItems: "baseline" }}>
                          <div style={{ fontSize: "0.82rem", fontWeight: 400, color: "#52525b" }}>{edu.dates}</div>
                          <div>
                            <div style={{ fontSize: "0.88rem", fontWeight: 400, color: "#27272a" }}>{edu.degree}</div>
                            {edu.school && <div style={{ fontSize: "0.82rem", fontWeight: 400, color: "#6b7280" }}>{edu.school}</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          })() : (
            <Textarea
              aria-label="Tailored Resume Markdown"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={22}
              placeholder="Click 'Tailor Resume' above to generate a tailored resume for this job, or write/paste your own version here."
              style={{
                width: "100%",
                padding: "12px",
                borderRadius: "10px",
                border: "1px solid var(--border, #d8dee9)",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                fontSize: "0.9rem",
                lineHeight: 1.5,
                background: "var(--surface, #fff)",
                color: "inherit",
              }}
            />
          )}

          <div className="portal-actions" style={{ flexWrap: "wrap", gap: "10px" }}>
            <Button
              type="button"
              className="button"
              onClick={handleSave}
              disabled={saving || !content.trim()}
            >
              <Save size={15} /> {saving ? "Saving…" : "Save edits"}
            </Button>
            <Button
              type="button"
              className="button secondary"
              onClick={handleCopy}
              disabled={!content.trim()}
            >
              <Copy size={15} /> {copied ? "Copied!" : "Copy"}
            </Button>
            {content.trim() && (
              <>
                <a className="button secondary" href={`/api/applications/${sourceId}/export?format=pdf`}>
                  <Download size={15} /> Export PDF
                </a>
                <a className="button secondary" href={`/api/applications/${sourceId}/export?format=docx`}>
                  <Download size={15} /> Export DOCX
                </a>
                <a className="button secondary" href={`/api/applications/${sourceId}/export?format=md`}>
                  <Download size={15} /> Export MD
                </a>
                <a className="button secondary" href={`/api/applications/${sourceId}/export?format=txt`}>
                  <Download size={15} /> Export TXT
                </a>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
