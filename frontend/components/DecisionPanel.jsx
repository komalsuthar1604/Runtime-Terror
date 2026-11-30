"use client";

import { useState } from "react";
import { submitDecision } from "../lib/api";
import { decisionAgrees, decisionLabels, statusLabels } from "../lib/kyc";
import { ErrorMessage, Field } from "./FormFields";

export default function DecisionPanel({ id, result, results = [], hasMatchedCustomer, onDecision }) {
  const [decision, setDecision] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState(() => result?.customer_message_draft ||
    [...results].reverse().find((item) => item.customer_message_draft)?.customer_message_draft || "");
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedStatus, setSavedStatus] = useState("");
  const needsReason = decisionAgrees(decision, result) === false && Boolean(decision);

  function prepare(event) {
    event.preventDefault();
    const issues = {};
    if (!decision) issues.decision = "Choose a decision.";
    if (needsReason && !reason.trim()) issues.reason = "Enter a reason for disagreeing with the AI suggestion.";
    if (!message.trim()) issues.message = "Enter the message the customer should receive.";
    setErrors(issues);
    setFailure("");
    if (!Object.keys(issues).length) setConfirmed(true);
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try {
      const response = await submitDecision(id, { decision, reason: reason.trim(), customer_message: message.trim() });
      setSavedStatus(response.status);
      onDecision?.(response, { decision, reason: reason.trim(), agreed_with_ai: decisionAgrees(decision, result) });
    } catch (error) {
      setFailure(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel flow">
    <h2>Staff decision</h2>
    {savedStatus ? <p className="notice success" role="status">Decision saved. {statusLabels[savedStatus] || savedStatus}.</p>
      : confirmed ? <div className="flow">
        <h3>Confirm {decisionLabels[decision].toLowerCase()}</h3>
        <div><strong>Message to the customer</strong><p className="preserve">{message.trim()}</p></div>
        {reason.trim() && <div><strong>Reason</strong><p className="preserve">{reason.trim()}</p></div>}
        <ErrorMessage>{failure}</ErrorMessage>
        <div className="actions">
          <button className="button secondary" type="button" disabled={busy} onClick={() => { setConfirmed(false); setFailure(""); }}>Edit decision</button>
          <button className="button primary" type="button" disabled={busy} onClick={save}>{busy ? "Saving…" : "Confirm decision"}</button>
        </div>
      </div> : <form className="flow" onSubmit={prepare} noValidate>
        <fieldset className="flow">
          <legend>Choose an outcome</legend>
          <div className="actions">{Object.entries(decisionLabels)
            .filter(([value]) => value !== "REACTIVATE" || hasMatchedCustomer).map(([value, label]) =>
              <label key={value} className="decisionChoice">
                <input type="radio" name="decision" value={value} checked={decision === value}
                  onChange={() => { setDecision(value); setErrors({}); }} />
                <span className="button secondary">{label}</span>
              </label>)}</div>
          <ErrorMessage>{errors.decision}</ErrorMessage>
        </fieldset>
        <Field label="Customer message" multiline required maxLength={1000} value={message} error={errors.message}
          onChange={(event) => { setMessage(event.target.value); setErrors((current) => ({ ...current, message: "" })); }} />
        <Field label={needsReason ? "Reason (required)" : "Reason"} multiline required={needsReason} maxLength={1000}
          value={reason} error={errors.reason} onChange={(event) => {
            setReason(event.target.value);
            setErrors((current) => ({ ...current, reason: "" }));
          }} />
        <div className="actions"><button className="button primary" type="submit">Review decision</button></div>
      </form>}
  </section>;
}

