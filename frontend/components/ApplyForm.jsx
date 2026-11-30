"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { submitApplication } from "../lib/api";
import {
  ADDRESS_PROOF, confirmedDocument, displayIdNumber, docTypeMismatch, documentTypes, fieldLabels, ID_DOCUMENT,
  manualDocument, serverErrorTarget, sourceLabels, validateApplication, validateDocument,
} from "../lib/kyc";
import { clearDraft, DEMO_OWNER, loadDraft, saveApplicationId, saveDraft, serializeUpload } from "../lib/storage";
import specimens from "../lib/specimens.json";
import { DocumentCheck, DocumentSource } from "./Documents";
import { ErrorMessage, Field } from "./FormFields";
import styles from "./Customer.module.css";

const emptyApplication = { name: "", dob: "", address: "", pan: "" };
const initialSources = { identity: "upload", proof: "upload" };
const steps = ["Your details", "Upload documents", "Check the details we read", "Review & submit"];
const sampleApplicants = Object.fromEntries(
  specimens.cases.filter(({ id }) => ["CASE-01", "CASE-03", "CASE-10", "CASE-14", "CASE-15", "CASE-16"].includes(id))
    .map(({ id, title }) => [id, `${id} · ${title}`]),
);
const applicationLabels = { name: "Full name", dob: "Date of birth", address: "Current address", pan: "PAN" };

function Summary({ title, onEdit, rows }) {
  return <div className="flow">
    <div className={styles.summaryHeading}>
      <h3>{title}</h3>
      <button type="button" className="linkButton" onClick={onEdit} aria-label={`Edit ${title.toLowerCase()}`}>Edit</button>
    </div>
    <dl className={styles.summary}>
      {rows.map(([label, value]) => <div key={label} style={{ display: "contents" }}>
        <dt>{label}</dt><dd>{value || "—"}</dd>
      </div>)}
    </dl>
  </div>;
}

function documentRows(purpose, upload) {
  const fields = purpose === ID_DOCUMENT ? ["doc_type", "name", "dob", "address", "id_number"]
    : ["doc_type", "name", "address", "date", "text"];
  const source = upload.source === "manual" ? sourceLabels.manual
    : `${sourceLabels[upload.source] || sourceLabels.upload}${upload.fileName ? ` · ${upload.fileName}` : ""}`;
  return [["How you gave it", source], ...fields.map((field) => {
    const value = upload.values[field];
    if (field === "doc_type") return [fieldLabels[field], documentTypes[purpose][value] || value];
    if (field === "id_number") return [fieldLabels[field], displayIdNumber(value, upload.values.doc_type)];
    return [fieldLabels[field], value];
  })];
}

export default function ApplyForm({ ownerKey = DEMO_OWNER }) {
  const router = useRouter();
  const heading = useRef(null);
  const submitted = useRef(false);
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(0);
  const [application, setApplication] = useState(emptyApplication);
  const [oldAddress, setOldAddress] = useState(false);
  const [sources, setSources] = useState(initialSources);
  const [identity, setIdentity] = useState(null);
  const [proof, setProof] = useState(null);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);

  const dirty = Object.values(application).some(Boolean) || Boolean(identity) || Boolean(proof);

  // Restore the draft (sessionStorage) after mount so server and client render the same markup.
  useEffect(() => {
    const draft = loadDraft(ownerKey);
    queueMicrotask(() => {
      if (draft) {
        setStep(Number.isInteger(draft.step) ? Math.min(Math.max(draft.step, 0), steps.length - 1) : 0);
        setApplication({ ...emptyApplication, ...draft.application });
        setOldAddress(Boolean(draft.oldAddress));
        setSources({ ...initialSources, ...draft.sources });
        setIdentity(draft.identity ?? null);
        setProof(draft.proof ?? null);
      }
      setReady(true);
    });
  }, [ownerKey]);

  useEffect(() => {
    if (!ready || submitted.current) return;
    saveDraft(ownerKey, { step, application, oldAddress, sources,
      identity: serializeUpload(identity), proof: serializeUpload(proof) });
  }, [ready, ownerKey, step, application, oldAddress, sources, identity, proof]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => {
      if (submitted.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function changeStep(next) {
    setFailure("");
    setErrors({});
    setStep(next);
    heading.current?.focus();
  }

  function updateField(name, value) {
    setApplication((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  function updateDocument(setUpload, key, field, value) {
    setUpload((current) => ({ ...current, values: { ...current.values, [field]: value } }));
    setErrors((current) => ({ ...current, [key]: { ...current[key], [field]: undefined } }));
  }

  function chooseSource(key, purpose, setUpload, value) {
    setSources((current) => ({ ...current, [key]: value }));
    setUpload(value === "manual" ? manualDocument(purpose) : null);
    setFailure("");
  }

  function startOver() {
    if (!window.confirm("Start over? Everything you entered will be cleared.")) return;
    clearDraft(ownerKey);
    setApplication(emptyApplication);
    setOldAddress(false);
    setSources(initialSources);
    setIdentity(null);
    setProof(null);
    setConsent(false);
    changeStep(0);
  }

  async function submit() {
    setBusy(true);
    setFailure("");
    try {
      const result = await submitApplication({
        application: Object.fromEntries(Object.entries(application).map(([key, value]) => [key, value.trim()])),
        document: confirmedDocument(identity.values, identity.result),
        address_proof: oldAddress ? confirmedDocument(proof.values, proof.result) : null,
      });
      submitted.current = true;
      saveApplicationId(ownerKey, result.id);
      clearDraft(ownerKey);
      router.push(`/status/${encodeURIComponent(result.id)}`);
    } catch (error) {
      const target = error.code === "VALIDATION_ERROR" ? serverErrorTarget(error.message) : { step: null };
      if (target.step !== null) {
        changeStep(target.step);
        if (target.field) setErrors({ [target.field]: error.message });
        else setFailure(error.message);
      } else setFailure(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function next(event) {
    event.preventDefault();
    if (busy) return;
    if (step === 0) {
      const issues = validateApplication(application);
      if (Object.keys(issues).length) setErrors(issues);
      else changeStep(1);
      return;
    }
    if (step === 1) {
      if (!identity || (oldAddress && !proof)) {
        setFailure(!identity ? "Add your ID document — upload it, use a sample, or choose to type the details."
          : "Add proof of your current address — upload it, use a sample, or choose to type the details.");
      } else if ([[ID_DOCUMENT, identity], [ADDRESS_PROOF, oldAddress ? proof : null]].some(([purpose, upload]) =>
        upload && !upload.mismatchAccepted && docTypeMismatch(purpose, upload.result?.extracted))) {
        setFailure("One of your documents looks like the wrong type. Choose Replace or Keep anyway.");
      } else changeStep(2);
      return;
    }
    if (step === 2) {
      const document = validateDocument(ID_DOCUMENT, identity.values);
      const address_proof = oldAddress ? validateDocument(ADDRESS_PROOF, proof.values) : {};
      setErrors({ document, address_proof });
      if (!Object.keys(document).length && !Object.keys(address_proof).length) changeStep(3);
      return;
    }
    if (!consent) {
      setErrors({ consent: "Please confirm that these details are correct." });
      return;
    }
    await submit();
  }

  return <div className="page narrow">
    <div className="pageHeading">
      <Link className="backLink" href="/customer">← My applications</Link>
      {dirty && <button type="button" className="linkButton" onClick={startOver}>Start over</button>}
    </div>
    <h1>Savings account application</h1>
    <ol className="steps" aria-label="Application progress">
      {steps.map((label, index) => <li key={label} data-complete={index < step}
        aria-current={step === index ? "step" : undefined}><span aria-hidden="true">{index < step ? "✓" : index + 1}</span>{label}</li>)}
    </ol>
    <form className="panel flow" onSubmit={next} noValidate>
      <h2 ref={heading} tabIndex={-1}>{steps[step]}</h2>
      {step === 0 && <>
        <div className="fields">
          <Field label="Full name" name="name" autoComplete="name" maxLength={100} required
            value={application.name} error={errors.name} onChange={(event) => updateField("name", event.target.value)} />
          <Field label="Date of birth" name="dob" type="date" autoComplete="bday" required
            hint="You must be 18 or older." value={application.dob} error={errors.dob}
            onChange={(event) => updateField("dob", event.target.value)} />
          <Field label="Current address" name="address" autoComplete="street-address" maxLength={300} multiline required
            value={application.address} error={errors.address} onChange={(event) => updateField("address", event.target.value)} />
          <Field label="PAN" name="pan" autoCapitalize="characters" spellCheck={false} maxLength={10} required
            value={application.pan} error={errors.pan} onChange={(event) => updateField("pan", event.target.value.toUpperCase())} />
        </div>
        <details className="sampleLinks">
          <summary>Try with sample data</summary>
          <Field label="Fill with synthetic applicant details" options={sampleApplicants}
            emptyOption="Select a sample applicant" value="" onChange={(event) => {
              const item = specimens.cases.find(({ id }) => id === event.target.value);
              if (item) {
                setApplication(item.application);
                setOldAddress(Boolean(item.address_proof));
                setSources(initialSources);
                setProof(null);
                setIdentity(null);
                setErrors({});
              }
            }} />
        </details>
      </>}
      {step === 1 && <>
        <DocumentSource purpose={ID_DOCUMENT} source={sources.identity} value={identity}
          onSourceChange={(value) => chooseSource("identity", ID_DOCUMENT, setIdentity, value)}
          onChange={(value) => { setIdentity(value); setFailure(""); }} />
        <label className="checkbox"><input type="checkbox" checked={oldAddress} onChange={(event) => {
          setOldAddress(event.target.checked);
          setFailure("");
          if (!event.target.checked) setProof(null);
          else if (sources.proof === "manual") setProof(manualDocument(ADDRESS_PROOF));
        }} /> My ID shows an old address</label>
        {oldAddress && <DocumentSource purpose={ADDRESS_PROOF} source={sources.proof} value={proof}
          onSourceChange={(value) => chooseSource("proof", ADDRESS_PROOF, setProof, value)}
          onChange={(value) => { setProof(value); setFailure(""); }} />}
      </>}
      {step === 2 && <>
        <DocumentCheck purpose={ID_DOCUMENT} upload={identity} errors={errors.document} application={application}
          onReupload={() => changeStep(1)} onChange={(field, value) => updateDocument(setIdentity, "document", field, value)} />
        {oldAddress && <DocumentCheck purpose={ADDRESS_PROOF} upload={proof} errors={errors.address_proof}
          onReupload={() => changeStep(1)} onChange={(field, value) => updateDocument(setProof, "address_proof", field, value)} />}
      </>}
      {step === 3 && <>
        <p className="muted">Check everything before you submit. Use Edit to change a section.</p>
        <Summary title="Your details" onEdit={() => changeStep(0)}
          rows={Object.entries(applicationLabels).map(([key, label]) => [label, application[key]])} />
        <Summary title="ID document" onEdit={() => changeStep(2)} rows={documentRows(ID_DOCUMENT, identity)} />
        {oldAddress && <Summary title="Address proof" onEdit={() => changeStep(2)} rows={documentRows(ADDRESS_PROOF, proof)} />}
        <button type="button" className="linkButton" onClick={() => changeStep(1)}>Change how you gave your documents</button>
        <div className="consent flow">
          <label className="checkbox"><input type="checkbox" checked={consent} aria-invalid={errors.consent ? true : undefined}
            onChange={(event) => { setConsent(event.target.checked); setErrors({}); }} /> I confirm these details are correct</label>
          {errors.consent && <small className="fieldError" role="alert">{errors.consent}</small>}
        </div>
      </>}
      <ErrorMessage>{failure}</ErrorMessage>
      <div className="actions">
        {step > 0 && <button className="button secondary" type="button" disabled={busy} onClick={() => changeStep(step - 1)}>Back</button>}
        <button className="button primary" type="submit" disabled={busy}>
          {busy ? "Submitting…" : step === 3 ? "Submit application" : "Continue"}
        </button>
      </div>
    </form>
  </div>;
}
