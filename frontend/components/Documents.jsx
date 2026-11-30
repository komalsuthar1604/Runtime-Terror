"use client";

/* eslint-disable @next/next/no-img-element -- Document previews are local or authenticated blobs. */
import { useEffect, useId, useRef, useState } from "react";
import { uploadDocument } from "../lib/api";
import {
  acceptedFiles, docTypeMismatch, documentTypes, documentValues, fieldLabels, ID_DOCUMENT, maskAadhaar,
  readableExtraction, sampleDocuments, sourceLabels, validateFile, withArticle,
} from "../lib/kyc";
import { ErrorMessage, Field } from "./FormFields";
import styles from "./Documents.module.css";

export function documentLabel(purpose) {
  return purpose === ID_DOCUMENT ? "ID document" : "Address proof";
}

export function FilePreview({ url, type, name, zoom = false }) {
  const [enlarged, setEnlarged] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [failed, setFailed] = useState(false);
  if (!url) return null;
  if (type === "application/pdf") {
    return <div className={styles.preview}>
      <object data={url} type="application/pdf" aria-label={`Preview of ${name}`} />
      <a href={url} download={name}>Download PDF</a>
    </div>;
  }
  if (failed) {
    return <p className="notice warning" role="status">
      This image could not be displayed. <a href={url} download={name}>Download {name}</a> to view it.
    </p>;
  }
  return <div className={styles.preview}>
    <div className={styles.previewFrame}>
      <img className={enlarged ? styles.enlarged : ""} src={url} alt={`Preview of ${name}`}
        style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined} onError={() => setFailed(true)} />
    </div>
    {zoom && <div className="actions">
      <button className="button secondary small" type="button" aria-pressed={enlarged} onClick={() => setEnlarged(!enlarged)}>
        {enlarged ? "Zoom out" : "Zoom in"}
      </button>
      <button className="button secondary small" type="button" onClick={() => setRotation((current) => (current + 90) % 360)}>
        Rotate
      </button>
    </div>}
  </div>;
}

function LocalPreview({ file }) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file) return;
    let active = true;
    let url;
    queueMicrotask(() => {
      if (!active) return;
      url = URL.createObjectURL(file);
      setPreview({ file, url });
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  if (!file || preview?.file !== file) return null;
  return <FilePreview url={preview.url} type={file.type} name={file.name} />;
}

/** Preview of the local file, or a note when the page was refreshed and the File is gone. */
function UploadedFile({ upload }) {
  if (upload?.file) return <LocalPreview file={upload.file} />;
  if (upload?.fileName) return <p className="muted">File uploaded: {upload.fileName} (preview not available)</p>;
  return null;
}

/**
 * Upload (file picker / camera) or one-click sample upload. Both go through uploadDocument,
 * so extraction runs exactly like a real upload.
 */
export function DocumentUpload({ purpose, value, onChange, sample = false, onManual, bare = false }) {
  const id = useId();
  const label = documentLabel(purpose);
  const [pendingFile, setPendingFile] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [sampleFile, setSampleFile] = useState(sampleDocuments.find((item) => item.purpose === purpose).file);
  const request = useRef(0);
  const fileInput = useRef(null);
  useEffect(() => () => { request.current += 1; }, []);

  async function uploadFile(file) {
    const validation = validateFile(file);
    const current = ++request.current;
    setError(validation);
    if (validation) {
      setPendingFile(null);
      setProgress(null);
      return;
    }
    onChange(null);
    setPendingFile(file);
    setProgress(0);
    try {
      const result = await uploadDocument(file, purpose, (percent) => {
        if (request.current === current) setProgress(percent);
      });
      if (request.current === current) {
        const original = documentValues(purpose, result.extracted);
        onChange({ source: sample ? "sample" : "upload", file, fileName: file.name, fileType: file.type,
          result, original, values: original });
      }
    } catch (error) {
      if (request.current === current) setError(error.message);
    } finally {
      if (request.current === current) {
        setPendingFile(null);
        setProgress(null);
      }
    }
  }

  async function selectFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await uploadFile(file);
  }

  async function loadSample() {
    setError("");
    try {
      const response = await fetch(`/samples/${encodeURIComponent(sampleFile)}`);
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      await uploadFile(new File([blob], sampleFile, { type: blob.type || "image/png" }));
    } catch {
      setError("Could not load the sample document. Please try again.");
    }
  }

  const file = pendingFile || value?.file;
  const extracted = value?.result?.extracted;
  const mismatch = value && !value.mismatchAccepted ? docTypeMismatch(purpose, extracted) : null;
  const unreadable = Boolean(value?.result) && !readableExtraction(extracted);
  const Wrapper = bare ? "div" : "section";

  return <Wrapper className={bare ? "flow" : styles.upload} aria-labelledby={bare ? undefined : `${id}-title`}>
    {!bare && <h3 id={`${id}-title`}>{label}</h3>}
    {sample ? <div className="flow">
      <Field label={purpose === ID_DOCUMENT ? "Sample ID document" : "Sample address proof"} value={sampleFile} emptyOption={null}
        options={Object.fromEntries(sampleDocuments.map((item) => [item.file, item.label]))}
        onChange={(event) => setSampleFile(event.target.value)} />
      <p className="muted">Synthetic specimen documents only. They are uploaded and read exactly like your own file.</p>
      <div className="actions"><button type="button" className="button secondary" disabled={progress !== null} onClick={loadSample}>
        {value ? "Use a different sample" : "Use this sample"}
      </button></div>
    </div> : <>
      <p className="muted" id={`${id}-help`}>JPEG, PNG or PDF · up to 5 MB</p>
      <div className="actions">
        <label className={styles.picker} htmlFor={id}>
          <span className="button secondary">{value ? "Replace file" : "Choose file"}</span>
          <input ref={fileInput} id={id} type="file" accept={acceptedFiles} onChange={selectFile}
            aria-label={`${label} file`} aria-describedby={`${id}-help`} />
        </label>
        <label className={styles.picker} htmlFor={`${id}-camera`}>
          <span className="button secondary">Use camera</span>
          <input id={`${id}-camera`} type="file" accept="image/jpeg,image/png" capture="environment"
            aria-label={`Take a photo of your ${label.toLowerCase()}`} onChange={selectFile} />
        </label>
      </div>
    </>}
    {file && <p className={styles.filename}>{file.name}</p>}
    {file ? <LocalPreview file={file} /> : <UploadedFile upload={value} />}
    {progress !== null && <div className={styles.progress} role="status">
      <label htmlFor={`${id}-progress`}>{progress === 100 ? "Reading document…" : `Uploading… ${progress}%`}</label>
      <progress id={`${id}-progress`} max="100" value={progress === 100 ? undefined : progress} />
    </div>}
    {value && <p className="change" role="status">Upload complete</p>}
    {mismatch && <div className="notice warning flow" role="alert">
      <p>This looks like {withArticle(mismatch.toLowerCase())}, not {withArticle(label === "ID document" ? "ID document" : "address proof")}.</p>
      <div className="actions">
        <button type="button" className="button secondary small" onClick={() => onChange(null)}>Replace</button>
        <button type="button" className="button secondary small" onClick={() => onChange({ ...value, mismatchAccepted: true })}>Keep anyway</button>
      </div>
    </div>}
    {unreadable && <div className="notice warning flow" role="status">
      <p>We couldn&apos;t read this clearly — you can type the details yourself or upload a clearer photo.</p>
      <div className="actions">
        {onManual && <button type="button" className="button secondary small" onClick={onManual}>Type the details myself</button>}
        {!sample && <button type="button" className="button secondary small" onClick={() => fileInput.current?.click()}>Upload a clearer photo</button>}
      </div>
    </div>}
    <ErrorMessage>{error}</ErrorMessage>
  </Wrapper>;
}

/** Radio choice between uploading, a one-click sample, or typing the details (no upload). */
export function DocumentSource({ purpose, source, value, onSourceChange, onChange }) {
  const id = useId();
  const label = documentLabel(purpose);
  return <section className={styles.upload} aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>{label}</h3>
    <fieldset className={styles.sources}>
      <legend>How would you like to give your {label.toLowerCase()} details?</legend>
      {Object.entries(sourceLabels).map(([key, text]) => <label key={key} className="checkbox">
        <input type="radio" name={`${id}-source`} value={key} checked={source === key}
          onChange={() => onSourceChange(key)} /> {text}
      </label>)}
    </fieldset>
    {source === "manual" ? <p className="muted">No upload needed — you&apos;ll type the details in the next step.
      Our team will check them by hand.</p>
      : <DocumentUpload key={source} bare purpose={purpose} value={value?.source === source ? value : null}
        sample={source === "sample"} onChange={onChange} onManual={() => onSourceChange("manual")} />}
  </section>;
}

const differs = (a, b) => a && b && a.trim().toLowerCase() !== b.trim().toLowerCase();

export function DocumentCheck({ purpose, upload, onChange, errors = {}, application, onReupload }) {
  const extracted = upload.result?.extracted;
  const manual = upload.source === "manual" || !upload.result;
  const readable = !manual && readableExtraction(extracted);
  const partly = readable && extracted.readability === "partly_readable";
  const identity = purpose === ID_DOCUMENT;
  const fields = identity ? ["doc_type", "name", "dob", "address", "id_number"]
    : ["doc_type", "name", "address", "date", "text"];
  return <section className={styles.check}>
    <h3>{documentLabel(purpose)}</h3>
    <div className={styles.checkNote}>
      <span className="muted">{manual ? "Typed by you — no upload" : "Read by AI — please check"}</span>
      {extracted?.is_mock && <span className="tag">Simulated AI</span>}
    </div>
    {!manual && !readable && <div className="notice warning flow" role="status">
      <p>We couldn&apos;t read this clearly — please type the details or upload a clearer photo.</p>
      {onReupload && <div className="actions">
        <button type="button" className="button secondary small" onClick={onReupload}>Upload a clearer photo</button>
      </div>}
    </div>}
    {partly && <p className="notice warning" role="status">Some details couldn&apos;t be read. Please complete the highlighted fields.</p>}
    <div className={styles.checkGrid}>
      <UploadedFile upload={upload} />
      <div className="fields">
        {fields.map((name) => {
          const isDate = name === "dob" || name === "date";
          const aadhaar = name === "id_number" && upload.values.doc_type === "AADHAAR";
          const required = name !== "text" && (!identity || name !== "address");
          const prefilled = readable && Boolean(upload.original[name]);
          const note = application && (name === "name" || name === "dob") && differs(upload.values[name], application[name])
            ? "This is different from what you entered — that's OK, our team will check." : undefined;
          return <Field key={name} label={fieldLabels[name]} name={name}
            options={name === "doc_type" ? documentTypes[purpose] : undefined}
            multiline={name === "address" || name === "text"}
            hint={aadhaar ? "Only the last four digits are kept, in the format XXXX-XXXX-1234."
              : identity && name === "address" ? "Optional for ID documents." : undefined}
            type={isDate ? "date" : "text"} required={required}
            maxLength={{ name: 100, address: 300, text: 1000, id_number: 100 }[name]}
            error={errors[name]} changed={prefilled && upload.values[name] !== upload.original[name]}
            highlight={partly && required && !prefilled && !upload.values[name]} note={note}
            value={upload.values[name]} onChange={(event) => onChange(name, event.target.value)}
            onBlur={aadhaar ? (event) => onChange(name, maskAadhaar(event.target.value)) : undefined} />;
        })}
      </div>
    </div>
  </section>;
}
