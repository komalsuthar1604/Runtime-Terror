"use client";

/* eslint-disable @next/next/no-img-element -- Document previews are local or authenticated blobs. */
import { useEffect, useId, useRef, useState } from "react";
import { uploadDocument } from "../lib/api";
import { acceptedFiles, documentTypes, documentValues, fieldLabels, ID_DOCUMENT, validateFile } from "../lib/kyc";
import { ErrorMessage, Field } from "./FormFields";
import styles from "./Documents.module.css";

export function documentLabel(purpose) {
  return purpose === ID_DOCUMENT ? "ID document" : "Address proof";
}

export function FilePreview({ url, type, name, zoom = false }) {
  const [enlarged, setEnlarged] = useState(false);
  if (!url) return null;
  if (type === "application/pdf") {
    return <div className={styles.preview}>
      <object data={url} type="application/pdf" aria-label={`Preview of ${name}`} />
      <a href={url} download={name}>Download PDF</a>
    </div>;
  }
  return <div className={styles.preview}>
    <div className={styles.previewFrame}>
      <img className={enlarged ? styles.enlarged : ""} src={url} alt={`Preview of ${name}`} />
    </div>
    {zoom && <button className="button secondary small" type="button" aria-pressed={enlarged} onClick={() => setEnlarged(!enlarged)}>
      {enlarged ? "Zoom out" : "Zoom in"}
    </button>}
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

export function DocumentUpload({ purpose, value, onChange }) {
  const id = useId();
  const label = documentLabel(purpose);
  const [pendingFile, setPendingFile] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);

  async function selectFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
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
        onChange({ file, result, original, values: original });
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

  const file = pendingFile || value?.file;
  return <section className={styles.upload} aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>{label}</h3>
    <p className="muted" id={`${id}-help`}>JPEG, PNG or PDF · up to 5 MB</p>
    <div className="actions">
      <label className={styles.picker} htmlFor={id}>
        <span className="button secondary">{value ? "Replace file" : "Choose file"}</span>
        <input id={id} type="file" accept={acceptedFiles} onChange={selectFile}
          aria-label={`${label} file`} aria-describedby={`${id}-help`} />
      </label>
      <label className={styles.picker} htmlFor={`${id}-camera`}>
        <span className="button secondary">Use camera</span>
        <input id={`${id}-camera`} type="file" accept="image/jpeg,image/png" capture="environment"
          aria-label={`Take a photo of your ${label.toLowerCase()}`} onChange={selectFile} />
      </label>
    </div>
    {file && <p className={styles.filename}>{file.name}</p>}
    <LocalPreview file={file} />
    {progress !== null && <div className={styles.progress} role="status">
      <label htmlFor={`${id}-progress`}>{progress === 100 ? "Reading document…" : `Uploading… ${progress}%`}</label>
      <progress id={`${id}-progress`} max="100" value={progress === 100 ? undefined : progress} />
    </div>}
    {value && <p className="change" role="status">Upload complete</p>}
    <ErrorMessage>{error}</ErrorMessage>
  </section>;
}

export function DocumentCheck({ purpose, upload, onChange, errors = {} }) {
  const { extracted } = upload.result;
  const isClear = extracted?.ai_available && extracted.readability === "clear";
  const identity = purpose === ID_DOCUMENT;
  const fields = identity ? ["doc_type", "name", "dob", "address", "id_number"]
    : ["doc_type", "name", "address", "date", "text"];
  return <section className={styles.check}>
    <h3>{documentLabel(purpose)}</h3>
    <div className={styles.checkNote}>
      <span className="muted">Read by AI — please check</span>
      {extracted?.is_mock && <span className="tag">Simulated AI</span>}
    </div>
    {!isClear && <p className="notice warning" role="status">We couldn&apos;t read this clearly — please type the details or upload a clearer photo.</p>}
    <div className={styles.checkGrid}>
      <LocalPreview file={upload.file} />
      <div className="fields">
        {fields.map((name) => {
          const isDate = name === "dob" || name === "date";
          const aadhaar = name === "id_number" && upload.values.doc_type === "AADHAAR";
          return <Field key={name} label={fieldLabels[name]} name={name}
            options={name === "doc_type" ? documentTypes[purpose] : undefined}
            multiline={name === "address" || name === "text"}
            hint={aadhaar ? "Use only the last four digits in the format XXXX-XXXX-1234."
              : identity && name === "address" ? "Optional for ID documents." : undefined}
            type={isDate ? "date" : "text"} required={name !== "text" && (!identity || name !== "address")}
            maxLength={{ name: 100, address: 300, text: 1000, id_number: 100 }[name]}
            error={errors[name]} changed={isClear && upload.values[name] !== upload.original[name]}
            value={upload.values[name]} onChange={(event) => onChange(name, event.target.value)} />;
        })}
      </div>
    </div>
  </section>;
}

