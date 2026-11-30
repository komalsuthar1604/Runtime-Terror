"use client";

import { useEffect, useState } from "react";
import { getFileBlobUrl } from "../lib/api";
import { ADDRESS_PROOF, displayIdNumber, documentTypes, fieldLabels, ID_DOCUMENT, suggestionLabels } from "../lib/kyc";
import { documentLabel, FilePreview } from "./Documents";
import { ErrorMessage } from "./FormFields";
import styles from "./Staff.module.css";

const comparisonLabels = { DOCUMENT: "ID document", ADDRESS_PROOF: "Address proof", EXISTING_CUSTOMER: "Existing customer" };
const categoryLabels = { accepted: "Accepted", not_accepted: "Not accepted" };

function FileItem({ file }) {
  const [state, setState] = useState({ url: "", error: "" });
  useEffect(() => {
    let active = true;
    let blobUrl;
    getFileBlobUrl(file.file_id).then((url) => {
      blobUrl = url;
      if (active) setState({ url, error: "" });
      else URL.revokeObjectURL(url);
    }, (error) => { if (active) setState({ url: "", error: error.message }); });
    return () => {
      active = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [file.file_id]);

  return <div className="flow">
    <h3>{documentLabel(file.purpose)}</h3>
    <p className="muted breakText">{file.original_name}</p>
    <ErrorMessage>{state.error}</ErrorMessage>
    {state.url ? <FilePreview url={state.url} type={file.mime_type} name={file.original_name} zoom />
      : !state.error && <p role="status">Loading document…</p>}
  </div>;
}

export function DocumentViewer({ files = [], hasProof }) {
  const purposes = hasProof || files.some((file) => file.purpose === ADDRESS_PROOF)
    ? [ID_DOCUMENT, ADDRESS_PROOF] : [ID_DOCUMENT];
  return <section className="panel flow">
    <h2>Uploaded documents</h2>
    {purposes.map((purpose) => {
      const matching = files.filter((file) => file.purpose === purpose);
      if (matching.length) return matching.map((file) => <FileItem key={file.file_id} file={file} />);
      return <div key={purpose}><h3>{documentLabel(purpose)}</h3><p className="muted">Manual entry — no upload</p></div>;
    })}
  </section>;
}

function ComparisonTable({ title, record, application, fields, corrected, purpose }) {
  return <div className="flow">
    <h3>{title}</h3>
    <table className={styles.compare}>
      <thead><tr><th scope="col">Field</th><th scope="col">Application</th><th scope="col">{title}</th></tr></thead>
      <tbody>{fields.map((field) => {
        const left = application[field] || "";
        const right = record[field] || "";
        const different = left && right && left.trim().toLowerCase() !== right.trim().toLowerCase();
        const changed = corrected.includes(field) || (field === "text" && corrected.includes("other_text"));
        const value = field === "doc_type" ? documentTypes[purpose]?.[right] || right
          : field === "id_number" ? displayIdNumber(right, record.doc_type) : right;
        return <tr className={different ? styles.different : undefined} key={field}>
          <th scope="row">{fieldLabels[field] || "PAN"}</th><td>{left || "—"}</td>
          <td>{value || "—"}
            {different && <small className={styles.marker}>Different</small>}
            {changed && <small className={styles.marker}>Customer changed AI-read value</small>}
          </td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

export function RecordComparisons({ detail }) {
  const { application, document, address_proof, matched_customer, files = [] } = detail;
  const corrected = (purpose) => files.filter((file) => file.purpose === purpose).flatMap((file) => file.corrected_fields || []);
  return <section className="panel flow">
    <h2>Compare records</h2>
    {document && <ComparisonTable title="ID document" record={document}
      application={{ ...application, id_number: document.doc_type === "PAN" ? application.pan : "" }}
      fields={["name", "dob", "address", "doc_type", "id_number"]}
      corrected={corrected(ID_DOCUMENT)} purpose={ID_DOCUMENT} />}
    {address_proof && <ComparisonTable title="Address proof" record={address_proof} application={application}
      fields={["name", "address", "doc_type", "date", "text"]}
      corrected={corrected(ADDRESS_PROOF)} purpose={ADDRESS_PROOF} />}
    {matched_customer && <ComparisonTable title="Existing customer" record={{ ...matched_customer, pan: matched_customer.pan_masked }}
      application={application} fields={["name", "dob", "address", "pan"]} corrected={[]} />}
  </section>;
}

export function RuleResults({ results }) {
  const labels = { pass: "Pass", fail: "Fail", flag: "Flagged", skip: "Skipped" };
  return <section className="panel flow">
    <h2>Rule results</h2>
    {results.length ? <ul className="plainList">{results.map((rule) =>
      <li key={rule.id}><span className="tag" data-result={rule.result}>{labels[rule.result] || rule.result}</span>
        <strong>{rule.name}</strong><p className="muted">{rule.detail}</p>
      </li>)}</ul> : <p className="muted">No rule results recorded.</p>}
  </section>;
}

export function AiSuggestionCard({ result, suspiciousInput }) {
  return <article className={`flow ${styles.aiCard}`}>
    <div className="pageHeading">
      <h3>{comparisonLabels[result.compared_with] || "Record comparison"}</h3>
      {result.is_mock && <span className="tag">Simulated AI</span>}
    </div>
    {(result.untrusted || suspiciousInput) && <p className="notice warning">Suspicious input — AI result untrusted</p>}
    {!result.ai_available ? <p className="notice warning">AI unavailable — manual review</p> : <>
      <p><strong>{suggestionLabels[result.suggestion] || result.suggestion}</strong>
        {result.confidence && <> <span className="tag">{result.confidence} confidence</span></>}</p>
      {categoryLabels[result.document_category] && <p>Document category <strong>{categoryLabels[result.document_category]}</strong></p>}
      {!!result.differences?.length && <ul className="plainList">{result.differences.map((difference, index) =>
        <li key={`${difference.field}-${index}`}>
          <strong>{fieldLabels[difference.field] || difference.field}</strong>
          <p>{difference.explanation}</p>
          {(difference.application || difference.document) && <small className="muted breakText">
            Application: {difference.application || "—"} · Compared record: {difference.document || "—"}
          </small>}
        </li>)}</ul>}
    </>}
  </article>;
}

export function MatchedCustomer({ customer }) {
  if (!customer) return null;
  return <section className="panel flow">
    <h2>Matched customer</h2>
    <div><strong>{customer.name}</strong><p className="muted">Masked PAN: {customer.pan_masked || "Unavailable"}</p></div>
    {customer.accounts?.length ? <ul className="plainList">
      {customer.accounts.map((account) => <li key={account.account_masked}>
        <span className="tag">{account.status}</span><strong>{account.account_masked}</strong>
        <p className="muted">{account.type} · Opened {account.opened}
          {account.last_customer_transaction && <> · Last customer transaction {account.last_customer_transaction}</>}</p>
      </li>)}
    </ul> : <p className="muted">No accounts listed.</p>}
  </section>;
}

