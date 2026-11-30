"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getCase, getStaffToken, setStaffToken } from "../lib/api";
import { decisionLabels, statusLabels } from "../lib/kyc";
import DecisionPanel from "./DecisionPanel";
import { ErrorMessage } from "./FormFields";
import { AiSuggestionCard, DocumentViewer, MatchedCustomer, RecordComparisons, RuleResults } from "./ReviewEvidence";
import { displayTime, ReasonTags, TOKEN_EXPIRED } from "./StaffQueue";
import styles from "./Staff.module.css";

export default function StaffCase({ id }) {
  const [state, setState] = useState({ detail: null, error: "", loading: true, signedOut: false });
  const [decisionSaved, setDecisionSaved] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!getStaffToken()) {
        setState({ detail: null, error: "", loading: false, signedOut: true });
        return;
      }
      try {
        const detail = await getCase(id);
        if (active) setState({ detail, error: "", loading: false, signedOut: false });
      } catch (error) {
        if (!active) return;
        if (error.status === 401) setStaffToken("");
        setState({ detail: null, error: error.status === 401 ? TOKEN_EXPIRED : error.message, loading: false, signedOut: error.status === 401 });
      }
    }
    Promise.resolve().then(() => { if (active) load(); });
    return () => { active = false; };
  }, [id]);

  const { detail, error, loading, signedOut } = state;
  const results = detail?.ai_results || [];
  const latest = results.at(-1);
  const decisions = detail?.decisions || [];
  return <div className="page flow">
    <Link className="backLink" href="/staff">← Review queue</Link>
    {loading && <p role="status">Loading case…</p>}
    <ErrorMessage>{error}</ErrorMessage>
    {signedOut && <p>Enter the staff access token to open this case. <Link href="/staff">Enter token</Link></p>}
    {detail && <>
      <div className="pageHeading">
        <div><h1>{detail.application.name}</h1><p className="muted">Submitted {displayTime(detail.created_at)}</p></div>
        <span className="tag statusTag">{statusLabels[detail.status] || detail.status}</span>
      </div>
      <ReasonTags tags={detail.reason_tags} />
      <div className={styles.reviewGrid}>
        <div className="flow">
          <RecordComparisons detail={detail} />
          <MatchedCustomer customer={detail.matched_customer} />
          <RuleResults results={detail.rule_results || []} />
        </div>
        <div className="flow">
          <DocumentViewer files={detail.files} hasProof={Boolean(detail.address_proof)} />
          <section className="panel flow">
            <h2>AI comparisons</h2>
            {results.length ? results.map((result, index) =>
              <AiSuggestionCard key={`${result.compared_with}-${index}`} result={result} suspiciousInput={detail.suspicious_input} />)
              : <>
                {detail.suspicious_input && <p className="notice warning">Suspicious input — AI result untrusted</p>}
                <p className="muted">No AI comparison recorded.</p>
              </>}
          </section>
        </div>
      </div>
      {(detail.status === "NEEDS_REVIEW" || decisionSaved) && <DecisionPanel id={id} result={latest} results={results}
        hasMatchedCustomer={Boolean(detail.matched_customer)} onDecision={(result, decision) => {
          setDecisionSaved(true);
          setState((current) => ({ ...current, detail: { ...current.detail, status: result.status,
            decisions: [...decisions, { ...decision, created_at: new Date().toISOString() }] } }));
        }} />}
      {!!decisions.length && <section className="panel flow">
        <h2>Decision history</h2>
        <ul className="plainList">{decisions.map((item, index) => <li key={`${item.created_at}-${index}`}>
          <strong>{decisionLabels[item.decision] || item.decision}</strong> · <time dateTime={item.created_at}>{displayTime(item.created_at)}</time>
          {item.agreed_with_ai !== null && item.agreed_with_ai !== undefined && <p>{item.agreed_with_ai ? "Agreed with AI" : "Disagreed with AI"}</p>}
          {item.reason && <p className="preserve">{item.reason}</p>}
        </li>)}</ul>
      </section>}
    </>}
  </div>;
}

