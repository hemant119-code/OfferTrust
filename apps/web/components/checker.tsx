"use client";

import { FileText, Fingerprint, LockKeyhole, ScanLine, UploadCloud } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { z } from "zod";
import { api, offerReference } from "../lib/api";

const modes = [{id:"file", title:"Upload letter", icon:UploadCloud},
  {id:"id", title:"Offer ID / QR", icon:ScanLine}, {id:"text", title:"Paste text", icon:FileText}] as const;
const textSchema = z.string().trim().min(15, "Paste at least 15 characters.").max(40000, "Paste up to 40,000 characters.");

export function Checker() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"file"|"id"|"text">("file");
  const [file, setFile] = useState<File>();
  const [value, setValue] = useState("");
  const [drag, setDrag] = useState(false);
  const [retain, setRetain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const [scanning, setScanning] = useState(false);

  function select(selected?: File) {
    if (!selected) return;
    if (selected.size > 15 * 1024 * 1024 || !/\.(pdf|png|jpg|jpeg|heic|heif)$/i.test(selected.name)) {
      setError("Choose a PDF, PNG, JPG or HEIC file up to 15 MB."); return;
    }
    setError(""); setFile(selected);
  }

  async function scan() {
    type Detector = {detect(source: HTMLVideoElement): Promise<{rawValue: string}[]>};
    const DetectorClass = (globalThis as typeof globalThis & {BarcodeDetector?: new (options: {formats: string[]}) => Detector}).BarcodeDetector;
    if (!DetectorClass) {setError("Camera QR scanning is unavailable in this browser. Paste the verification link or Offer ID."); return;}
    setScanning(true); setError("");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: "environment"}}});
      if (!video.current) return;
      video.current.srcObject = stream;
      await video.current.play();
      const detector = new DetectorClass({formats:["qr_code"]});
      for (let frame = 0; frame < 100 && video.current; frame++) {
        const codes = await detector.detect(video.current);
        const id = codes.map(code => offerReference(code.rawValue)).find(Boolean);
        if (id) {router.push("/v/" + id); return;}
        await new Promise(resolve => setTimeout(resolve, 180));
      }
      if (video.current) setError("No OfferTrust QR code was detected.");
    } catch {
      setError("The camera is unavailable. Paste the verification link or Offer ID.");
    } finally {stream?.getTracks().forEach(track => track.stop()); setScanning(false);}
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (mode === "id") {
      const reference = offerReference(value);
      if (reference) router.push("/v/" + reference);
      else setError("Enter an Offer ID or paste an OfferTrust verification link.");
      return;
    }
    if (mode === "file" && !file) return;
    const form = new FormData();
    if (mode === "file" && file) {form.set("file", file); form.set("retain", String(retain));}
    if (mode === "text") {
      const result = textSchema.safeParse(value);
      if (!result.success) {setError(result.error.issues[0].message); return;}
      form.set("text", result.data);
    }
    setBusy(true);
    try {
      const result = await api<{id: string}>("/v1/verify/document", {method:"POST", body:form});
      router.push("/checks/" + result.id);
    } catch (err) {setError((err as Error).message);} finally {setBusy(false);}
  }

  return <form className="panel checker" onSubmit={submit}>
    <div className="tabs" aria-label="Check method">
      {modes.map(option => <button key={option.id} type="button" aria-pressed={mode === option.id}
        className={"tab" + (mode === option.id ? " active" : "")} onClick={() => {setMode(option.id); setValue(""); setError("");}}>
        <option.icon size={17}/>{option.title}</button>)}
    </div>
    {mode === "file" ? <>
      <input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg,.heic,.heif" aria-label="Offer letter" hidden onChange={event => select(event.target.files?.[0])}/>
      <div className={"drop" + (drag ? " drag" : "")} onDragOver={event => {event.preventDefault(); setDrag(true);}}
        onDragLeave={() => setDrag(false)} onDrop={event => {event.preventDefault(); setDrag(false); select(event.dataTransfer.files[0]);}}>
        <span className="upload-icon"><UploadCloud size={24}/></span>
        <h2>{file ? file.name : "Drop your offer letter here"}</h2>
        <p className="muted small">PDF, PNG, JPG or HEIC, up to 15 MB</p>
        <div className="toolbar">
          <button type="button" className={file ? "button secondary" : "button"} onClick={() => input.current?.click()}>{file ? "Change file" : "Choose file"}</button>
          {file && <button className="button" disabled={busy}>{busy ? "Submitting…" : "Check letter"}</button>}
        </div>
        {file && <label className="checkline"><input type="checkbox" checked={retain} onChange={event => setRetain(event.target.checked)}/>Keep this upload for 7 days</label>}
      </div>
      <p className="note"><LockKeyhole size={15}/> Your file is deleted after analysis unless you choose to keep it.</p>
    </> : <div className="stack pad">
      <label className="field">{mode === "id" ? "Offer ID or verification link" : "Offer letter text"}
        {mode === "id" ? <input value={value} onChange={event => setValue(event.target.value)} placeholder="Paste an Offer ID or link"/>
          : <textarea value={value} onChange={event => setValue(event.target.value)} rows={5} placeholder="Paste the text of the offer letter"/>}
      </label>
      <div className="toolbar"><button className="button" disabled={busy}><Fingerprint size={17}/>{mode === "id" ? "Verify offer" : "Check text"}</button>
        {mode === "id" && <button type="button" className="button secondary" disabled={scanning} onClick={scan}>Scan QR with camera</button>}</div>
      {mode === "id" && scanning && <video ref={video} muted playsInline aria-label="QR camera preview"/>}
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
  </form>;
}
