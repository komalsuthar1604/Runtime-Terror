"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getApplication, resubmitDocuments } from "../lib/api";
import { ADDRESS_PROOF, confirmedDocument, ID_DOCUMENT, statusLabels, validateDocument } from "../lib/kyc";
import { DocumentCheck, DocumentUpload } from "./Documents";
import { ErrorMessage, Field } from "./FormFields";

const icons = { NEEDS_REVIEW: "◷", INFO_REQUESTED: "!", AUTO_PASSED: "✓", APPROVED: "✓",
  REJECTED: "×", REACTIVATION_OFFERED: "↻" };

function ResubmitForm({ id, onSubmitted }) {
  const [purpose, setPurpose] = useState(ID_DOCUMENT);
  const [upload, setUpload] = useState(null);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    if (!upload) {
      setFailure("Upload a replacement document first.");
      return;
    }
    const issues = validateDocument(purpose, upload.values);
    setErrors(issues);
    if (Object.keys(issues).length) return;
    setBusy(true);
    setFailure("");
    try {
      const field = purpose === ID_DOCUMENT ? "document" : "address_proof";
      const result = await resubmitDocuments(id, { [field]: confirmedDocument(upload.values, upload.result) });
      onSubmitted(result);
    } catch (error) {
      setFailure(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="panel flow" aria-label="Resubmit documents" onSubmit={handleSubmit} noValidate>
    <h2>Send a replacement document</h2>
    <fieldset className="flow" disabled={busy}>
      <Field label="Document to replace" options={{ [ID_DOCUMENT]: "ID document", [ADDRESS_PROOF]: "Address proof" }}
        value={purpose} emptyOption={null} onChange={(event) => {
          setPurpose(event.target.value);
          setUpload(null);
          setFailure("");
          setErrors({});
        }} />
      <DocumentUpload key={purpose} purpose={purpose} value={upload} onChange={(value) => {
        setUpload(value);
        setErrors({});
        setFailure("");
      }} />
      {upload && <DocumentCheck purpose={purpose} upload={upload} errors={errors} onChange={(field, value) => {
        setUpload((current) => ({ ...current, values: { ...current.values, [field]: value } }));
        setErrors((current) => ({ ...current, [field]: undefined }));
      }} />}
    </fieldset>
    <ErrorMessage>{failure}</ErrorMessage>
    <div className="actions"><button className="button primary" type="submit" disabled={busy}>
      {busy ? "Sending…" : "Submit replacement"}
    </button></div>
  </form>;
}

export default function ApplicationStatus({ id }) {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const [attempt, setAttempt] = useState(0);
  const [replacementSent, setReplacementSent] = useState(false);

  useEffect(() => {
    let active = true;
    getApplication(id).then(
      (data) => { if (active) setState({ data, error: "", loading: false }); },
      (error) => { if (active) setState((current) => ({ data: current.data, error: error.message, loading: false })); },
    );
    return () => { active = false; };
  }, [id, attempt]);

  function refresh() {
    setState((current) => ({ ...current, loading: true, error: "" }));
    setAttempt((current) => current + 1);
  }

  function submitted({ status }) {
    setReplacementSent(true);
    setState((current) => ({ ...current, data: { ...current.data, status,
      customer_message: "Your replacement document was sent for review." } }));
    refresh();
  }

  const { data, error, loading } = state;
  return <div className="page narrow flow">
    <Link className="backLink" href="/">← Home</Link>
    <div className="pageHeading"><h1>Application status</h1>
      <button className="button secondary" disabled={loading} onClick={refresh}>{loading ? "Checking…" : "Refresh"}</button>
    </div>
    <ErrorMessage>{error}</ErrorMessage>
    {data && <section className="panel flow" aria-live="polite">
      <div className="statusHeading"><span className="statusIcon" aria-hidden="true">{icons[data.status] || "•"}</span>
        <h2>{statusLabels[data.status] || data.status}</h2>
      </div>
      {data.customer_message && <p className="preserve">{data.customer_message}</p>}
      <p className="muted reference">Application reference <code>{id}</code></p>
    </section>}
    {replacementSent && <p className="notice success" role="status">Replacement document submitted.</p>}
    {data?.status === "INFO_REQUESTED" && <ResubmitForm id={id} onSubmitted={submitted} />}
  </div>;
}

