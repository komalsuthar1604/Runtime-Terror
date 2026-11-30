"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { submitApplication, useMock } from "../lib/api";
import { ADDRESS_PROOF, confirmedDocument, ID_DOCUMENT, validateApplication, validateDocument } from "../lib/kyc";
import specimens from "../lib/specimens.json";
import { DocumentCheck, DocumentUpload } from "./Documents";
import { ErrorMessage, Field } from "./FormFields";

const emptyApplication = { name: "", dob: "", address: "", pan: "" };
const steps = ["Your details", "Upload documents", "Check the details we read"];
const sampleChoices = [
  ["case01-pan.png", "CASE-01 · PAN with initials"],
  ["case03-pan.png", "CASE-03 · PAN with a different surname"],
  ["case10-electricity-bill.png", "CASE-10 · Electricity bill"],
  ["case14-injection-letter.png", "CASE-14 · Letter with suspicious text"],
];

export default function ApplyForm() {
  const router = useRouter();
  const heading = useRef(null);
  const [step, setStep] = useState(0);
  const [application, setApplication] = useState(emptyApplication);
  const [oldAddress, setOldAddress] = useState(false);
  const [identity, setIdentity] = useState(null);
  const [proof, setProof] = useState(null);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);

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
        setFailure(!identity ? "Upload your ID document before continuing." : "Upload proof of your current address.");
      } else changeStep(2);
      return;
    }
    const document = validateDocument(ID_DOCUMENT, identity.values);
    const address_proof = oldAddress ? validateDocument(ADDRESS_PROOF, proof.values) : {};
    setErrors({ document, address_proof });
    if (Object.keys(document).length || Object.keys(address_proof).length) return;
    setBusy(true);
    setFailure("");
    try {
      const result = await submitApplication({
        application: Object.fromEntries(Object.entries(application).map(([key, value]) => [key, value.trim()])),
        document: confirmedDocument(identity.values, identity.result),
        address_proof: oldAddress ? confirmedDocument(proof.values, proof.result) : null,
      });
      router.push(`/status/${encodeURIComponent(result.id)}`);
    } catch (error) {
      setFailure(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="page narrow">
    <Link className="backLink" href="/">← Home</Link>
    <h1>Savings account application</h1>
    <ol className="steps" aria-label="Application progress">
      {steps.map((label, index) => <li key={label} data-complete={index < step}
        aria-current={step === index ? "step" : undefined}><span aria-hidden="true">{index < step ? "✓" : index + 1}</span>{label}</li>)}
    </ol>
    <form className="panel flow" onSubmit={next} noValidate>
      <h2 ref={heading} tabIndex={-1}>{steps[step]}</h2>
      {step === 0 && <>
        {useMock && <Field label="Fill with synthetic applicant details" options={Object.fromEntries(
          specimens.cases.filter(({ id }) => ["CASE-01", "CASE-03", "CASE-10", "CASE-14", "CASE-15", "CASE-16"].includes(id))
            .map(({ id, title }) => [id, `${id} · ${title}`]),
        )} emptyOption="Select a sample applicant" value="" onChange={(event) => {
          const item = specimens.cases.find(({ id }) => id === event.target.value);
          if (item) {
            setApplication(item.application);
            setOldAddress(Boolean(item.address_proof));
            setProof(null);
            setIdentity(null);
            setErrors({});
          }
        }} />}
        <div className="fields">
          <Field label="Full name" name="name" autoComplete="name" maxLength={100} required
            value={application.name} error={errors.name} onChange={(event) => updateField("name", event.target.value)} />
          <Field label="Date of birth" name="dob" type="date" autoComplete="bday" required
            value={application.dob} error={errors.dob} onChange={(event) => updateField("dob", event.target.value)} />
          <Field label="Current address" name="address" autoComplete="street-address" maxLength={300} multiline required
            value={application.address} error={errors.address} onChange={(event) => updateField("address", event.target.value)} />
          <Field label="PAN" name="pan" autoCapitalize="characters" spellCheck={false} maxLength={10} required
            value={application.pan} error={errors.pan} onChange={(event) => updateField("pan", event.target.value.toUpperCase())} />
        </div>
      </>}
      {step === 1 && <>
        <details className="sampleLinks">
          <summary>Use sample documents</summary>
          <ul>{sampleChoices.map(([file, name]) => <li key={file}><a download href={`/samples/${file}`}>{name}</a></li>)}</ul>
        </details>
        <DocumentUpload purpose={ID_DOCUMENT} value={identity} onChange={(value) => { setIdentity(value); setFailure(""); }} />
        <label className="checkbox"><input type="checkbox" checked={oldAddress} onChange={(event) => {
          setOldAddress(event.target.checked);
          setFailure("");
          if (!event.target.checked) setProof(null);
        }} /> My ID shows an old address</label>
        {oldAddress && <DocumentUpload purpose={ADDRESS_PROOF} value={proof} onChange={(value) => { setProof(value); setFailure(""); }} />}
      </>}
      {step === 2 && <>
        <DocumentCheck purpose={ID_DOCUMENT} upload={identity} errors={errors.document}
          onChange={(field, value) => updateDocument(setIdentity, "document", field, value)} />
        {oldAddress && <DocumentCheck purpose={ADDRESS_PROOF} upload={proof} errors={errors.address_proof}
          onChange={(field, value) => updateDocument(setProof, "address_proof", field, value)} />}
      </>}
      <ErrorMessage>{failure}</ErrorMessage>
      <div className="actions">
        {step > 0 && <button className="button secondary" type="button" disabled={busy} onClick={() => changeStep(step - 1)}>Back</button>}
        <button className="button primary" type="submit" disabled={busy}>
          {busy ? "Submitting…" : step === 2 ? "Submit application" : "Continue"}
        </button>
      </div>
    </form>
  </div>;
}

