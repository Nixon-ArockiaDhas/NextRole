"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRef, useState } from "react";
import { FileText, UploadCloud, ArrowRight, Loader2 } from "lucide-react";
import { notify } from "./snackbar";

export function ResumeUpload() {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  return <form action="/api/workspace/upload" method="post" encType="multipart/form-data" className="resume-upload-card" onSubmit={() => setBusy(true)}>
    <label className={`resume-drop ${dragging ? "is-dragging" : ""}`} onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => {
      event.preventDefault(); setDragging(false);
      if (event.dataTransfer.files.length !== 1) { notify("Choose one resume.", "error"); return; }
      if (input.current) { input.current.files = event.dataTransfer.files; setName(event.dataTransfer.files[0].name); }
    }}>
      <span className="resume-upload-icon">{name ? <FileText size={24}/> : <UploadCloud size={24}/>}</span>
      <span className="resume-drop-copy"><strong>{name || "Drop your resume here"}</strong><span>{name ? "Ready to upload" : <>or <u>browse files</u></>}</span></span>
      <Input ref={input} className="resume-file-input" type="file" name="resume" aria-label="Choose resume" accept=".pdf,.txt,.png,.jpg,.jpeg,.webp" required onChange={event => setName(event.target.files?.[0]?.name || "")}/>
    </label>
    <div className="resume-upload-footer"><span>PDF / TXT · 4 MB <span aria-hidden="true">/</span> Images · 2 MB</span><Button className="button" type="submit" disabled={!name || busy}>{busy ? <><Loader2 size={16} className="resume-spin"/> Uploading</> : <>Fill my profile <ArrowRight size={16}/></>}</Button></div>
  </form>;
}
