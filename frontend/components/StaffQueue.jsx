"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getStaffToken, listCases, setStaffToken, useMock } from "../lib/api";
import { reasonLabels, statusLabels, suggestionLabels } from "../lib/kyc";
import { ErrorMessage, Field } from "./FormFields";
import styles from "./Staff.module.css";

const initialStatus = "NEEDS_REVIEW";
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

export function displayTime(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? dateFormat.format(date) : "—";
}

export function ReasonTags({ tags = [] }) {
  return <div className="tags">{tags.map((tag) => <span key={tag} className="tag">{reasonLabels[tag] || tag}</span>)}</div>;
}

function QueueTable({ cases }) {
  if (!cases.length) return <p className="panel muted">No applications have this status.</p>;
  return <div className={styles.tableWrap}>
    <table className={styles.queue}>
      <caption className="srOnly">Applications in the current queue</caption>
      <thead><tr><th scope="col">Applicant</th><th scope="col">Reason for review</th>
        <th scope="col">AI suggestion</th><th scope="col">Submitted</th></tr></thead>
      <tbody>{cases.map((item) => <tr key={item.id}>
        <th scope="row"><Link href={`/staff/cases/${encodeURIComponent(item.id)}`}>{item.name}</Link></th>
        <td><span className={styles.mobileLabel}>Reason for review</span><ReasonTags tags={item.reason_tags} /></td>
        <td><span className={styles.mobileLabel}>AI suggestion</span>
          {suggestionLabels[item.ai_suggestion] || "—"}
          {item.ai_confidence && <span className={styles.confidence}>{item.ai_confidence} confidence</span>}
        </td>
        <td><span className={styles.mobileLabel}>Submitted</span><time dateTime={item.created_at}>{displayTime(item.created_at)}</time></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export default function StaffQueue() {
  const [token, setToken] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [state, setState] = useState({ signedIn: false, loading: true, cases: [], error: "" });
  const sequence = useRef(0);

  async function load(filter) {
    const current = ++sequence.current;
    try {
      const { cases } = await listCases(filter);
      if (current === sequence.current) setState({ signedIn: true, loading: false, cases, error: "" });
    } catch (error) {
      if (current !== sequence.current) return;
      if (error.status === 401) setStaffToken("");
      setState((previous) => ({ ...previous, cases: [], loading: false, error: error.message,
        signedIn: previous.signedIn && error.status !== 401 }));
    }
  }

  useEffect(() => {
    if (getStaffToken()) load(initialStatus);
    else {
      const current = ++sequence.current;
      Promise.resolve().then(() => {
        if (current === sequence.current) setState({ signedIn: false, loading: false, cases: [], error: "" });
      });
    }
    return () => { sequence.current += 1; };
  }, []);

  function signIn(event) {
    event.preventDefault();
    if (!token.trim() || state.loading) return;
    setStaffToken(token.trim());
    setState({ signedIn: false, loading: true, cases: [], error: "" });
    load(status);
  }

  function signOut() {
    sequence.current += 1;
    setStaffToken("");
    setToken("");
    setStatus(initialStatus);
    setState({ signedIn: false, loading: false, cases: [], error: "" });
  }

  function refresh(filter) {
    setStatus(filter);
    setState((previous) => ({ ...previous, loading: true, cases: [], error: "" }));
    load(filter);
  }

  return <div className={`page flow ${state.signedIn ? "" : "narrow"}`}>
    <Link className="backLink" href="/">← Home</Link>
    <div className="pageHeading">
      <div><h1>{state.signedIn ? "Review queue" : "Staff login"}</h1>
        <p className="muted">{state.signedIn ? "Open a case to compare records and record a decision." : "Use the demo staff token to open the review queue."}</p>
      </div>
      {state.signedIn && <button type="button" className="button secondary" onClick={signOut}>Sign out</button>}
    </div>
    {!state.signedIn ? <form className="panel flow" onSubmit={signIn}>
      {useMock && <p className="notice">Mock mode accepts any non-empty demo token. Use <code>demo</code>.</p>}
      <Field label="Staff demo token" type="password" value={token} required autoComplete="off"
        onChange={(event) => setToken(event.target.value)} />
      <ErrorMessage>{state.error}</ErrorMessage>
      <div className="actions"><button className="button primary" type="submit" disabled={state.loading}>
        {state.loading ? "Checking…" : "Open review queue"}
      </button></div>
    </form> : <>
      <div className="panel queueFilters">
        <Field label="Filter by status" value={status} options={statusLabels} emptyOption={null}
          onChange={(event) => refresh(event.target.value)} />
        <button type="button" className="button secondary" disabled={state.loading} onClick={() => refresh(status)}>Refresh queue</button>
      </div>
      <ErrorMessage>{state.error}</ErrorMessage>
      {state.loading ? <p role="status">Loading cases…</p> : !state.error && <QueueTable cases={state.cases} />}
    </>}
  </div>;
}

