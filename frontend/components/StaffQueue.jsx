"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getStaffToken, listCases, setStaffToken, useMock } from "../lib/api";
import { reasonLabels, statusLabels, suggestionLabels } from "../lib/kyc";
import { ErrorMessage, Field } from "./FormFields";
import styles from "./Staff.module.css";

export const ALL_STATUSES = "ALL";
const initialStatus = "NEEDS_REVIEW";
const statusOptions = { [ALL_STATUSES]: "All statuses", ...statusLabels };
const sortOptions = { newest: "Newest first", oldest: "Oldest first" };
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });
const timeFormat = new Intl.DateTimeFormat("en-IN", { timeStyle: "medium" });
export const TOKEN_EXPIRED = "Your staff access token is invalid or expired. Enter it again to continue.";

export function displayTime(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? dateFormat.format(date) : "—";
}

export function ReasonTags({ tags = [] }) {
  return <div className="tags">{tags.map((tag) => <span key={tag} className="tag">{reasonLabels[tag] || tag}</span>)}</div>;
}

/** The API takes one status at a time; "All statuses" asks for each one, then merges and de-duplicates. */
export async function fetchCases(filter) {
  if (filter !== ALL_STATUSES) return (await listCases(filter)).cases;
  const results = await Promise.all(Object.keys(statusLabels).map((status) => listCases(status)));
  const byId = new Map();
  for (const { cases } of results) for (const item of cases) if (!byId.has(item.id)) byId.set(item.id, item);
  return [...byId.values()];
}

function QueueTable({ cases }) {
  return <div className={styles.tableWrap}>
    <table className={styles.queue}>
      <caption className="srOnly">Applications in the current queue</caption>
      <thead><tr><th scope="col">Applicant</th><th scope="col">Status</th><th scope="col">Reason for review</th>
        <th scope="col">AI suggestion</th><th scope="col">Submitted</th></tr></thead>
      <tbody>{cases.map((item) => <tr key={item.id}>
        <th scope="row"><Link href={`/staff/cases/${encodeURIComponent(item.id)}`}>{item.name}</Link></th>
        <td><span className={styles.mobileLabel}>Status</span>{statusLabels[item.status] || item.status || "—"}</td>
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

export default function StaffQueue({ authMode = "demo" }) {
  const clerk = authMode === "clerk";
  const [token, setToken] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState("");
  const [sort, setSort] = useState("newest");
  const [state, setState] = useState({ signedIn: false, loading: true, cases: [], error: "", refreshedAt: null });
  const sequence = useRef(0);

  async function load(filter) {
    const current = ++sequence.current;
    try {
      const cases = await fetchCases(filter);
      if (current === sequence.current) setState({ signedIn: true, loading: false, cases, error: "", refreshedAt: new Date() });
    } catch (error) {
      if (current !== sequence.current) return;
      if (error.status === 401) {
        setStaffToken("");
        setToken("");
        setState({ signedIn: false, loading: false, cases: [], error: TOKEN_EXPIRED, refreshedAt: null });
      } else setState((previous) => ({ ...previous, cases: [], loading: false, error: error.message }));
    }
  }

  useEffect(() => {
    if (getStaffToken()) load(initialStatus);
    else {
      const current = ++sequence.current;
      Promise.resolve().then(() => {
        if (current === sequence.current) setState({ signedIn: false, loading: false, cases: [], error: "", refreshedAt: null });
      });
    }
    return () => { sequence.current += 1; };
  }, []);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return state.cases
      .filter((item) => !query || (item.name || "").toLowerCase().includes(query))
      .filter((item) => !tag || (item.reason_tags || []).includes(tag))
      .toSorted((a, b) => {
        const diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        return sort === "oldest" ? diff : -diff;
      });
  }, [state.cases, search, tag, sort]);

  function signIn(event) {
    event.preventDefault();
    if (!token.trim() || state.loading) return;
    setStaffToken(token.trim());
    setState({ signedIn: false, loading: true, cases: [], error: "", refreshedAt: null });
    load(status);
  }

  function forgetToken() {
    sequence.current += 1;
    setStaffToken("");
    setToken("");
    setStatus(initialStatus);
    setState({ signedIn: false, loading: false, cases: [], error: "", refreshedAt: null });
  }

  function refresh(filter) {
    setStatus(filter);
    setState((previous) => ({ ...previous, loading: true, cases: [], error: "" }));
    load(filter);
  }

  const total = state.cases.length;
  const filtered = visible.length !== total;
  return <div className={`page flow ${state.signedIn ? "" : "narrow"}`}>
    <Link className="backLink" href="/">← Home</Link>
    <div className="pageHeading">
      <div><h1>{state.signedIn ? "Review queue" : clerk ? "Staff access token" : "Staff login"}</h1>
        <p className="muted">{state.signedIn ? "Open a case to compare records and record a decision."
          : clerk ? "You're signed in as staff. Enter the staff access token once for this browser session."
            : "Demo login (simulated): use the demo staff token to open the review queue."}</p>
      </div>
      {state.signedIn && <button type="button" className="button secondary" onClick={forgetToken}>
        {clerk ? "Change access token" : "Sign out"}
      </button>}
    </div>
    {!state.signedIn ? <form className="panel flow" onSubmit={signIn}>
      {!clerk && <span className="tag">Demo login (simulated)</span>}
      {useMock && <p className="notice">Mock mode accepts any non-empty demo token. Use <code>demo</code>.</p>}
      <Field label={clerk ? "Staff access token" : "Staff demo token"} type="password" value={token} required autoComplete="off"
        onChange={(event) => setToken(event.target.value)} />
      <ErrorMessage>{state.error}</ErrorMessage>
      <div className="actions"><button className="button primary" type="submit" disabled={state.loading}>
        {state.loading ? "Checking…" : "Open review queue"}
      </button></div>
    </form> : <>
      <div className="panel queueFilters">
        <Field label="Filter by status" value={status} options={statusOptions} emptyOption={null}
          onChange={(event) => refresh(event.target.value)} />
        <Field label="Search by name" type="search" value={search} autoComplete="off"
          onChange={(event) => setSearch(event.target.value)} />
        <Field label="Reason" value={tag} options={reasonLabels} emptyOption="All reasons"
          onChange={(event) => setTag(event.target.value)} />
        <Field label="Sort" value={sort} options={sortOptions} emptyOption={null}
          onChange={(event) => setSort(event.target.value)} />
        <button type="button" className="button secondary" disabled={state.loading} onClick={() => refresh(status)}>Refresh queue</button>
      </div>
      <ErrorMessage>{state.error}</ErrorMessage>
      {state.loading ? <p role="status">Loading cases…</p> : !state.error && <>
        <div className="pageHeading">
          <p role="status"><strong>{visible.length} {visible.length === 1 ? "case" : "cases"}</strong>{filtered && ` (of ${total})`}</p>
          {state.refreshedAt && <p className="muted">Last refreshed at {timeFormat.format(state.refreshedAt)}</p>}
        </div>
        {visible.length ? <QueueTable cases={visible} />
          : <p className="panel muted">{total ? "No cases match your search or filters." : "No applications have this status."}</p>}
      </>}
    </>}
  </div>;
}
