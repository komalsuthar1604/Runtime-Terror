"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getApplication } from "../lib/api";
import { isUuid, statusLabels } from "../lib/kyc";
import { DEMO_OWNER, listSavedApplications, removeApplicationId } from "../lib/storage";
import { Field } from "./FormFields";
import styles from "./Customer.module.css";

function SavedApplication({ id, status, onRemove }) {
  return <li className={styles.row}>
    <div className="flow">
      <code className="breakText">{id}</code>
      {!status || status.loading ? <span className="muted" role="status">Checking status…</span>
        : status.error ? <span className="fieldError">{status.error}</span>
          : <span className="tag statusTag">{statusLabels[status.status] || status.status}</span>}
    </div>
    <div className="actions">
      <Link className="button secondary small" href={`/status/${encodeURIComponent(id)}`}>View status</Link>
      <button type="button" className="button secondary small" onClick={() => onRemove(id)}
        aria-label={`Remove ${id} from list`}>Remove from list</button>
    </div>
  </li>;
}

export default function CustomerDashboard({ ownerKey = DEMO_OWNER, name }) {
  const router = useRouter();
  const [items, setItems] = useState(null);
  const [statuses, setStatuses] = useState({});
  const [trackId, setTrackId] = useState("");
  const [trackError, setTrackError] = useState("");
  const requested = useRef(new Set());

  useEffect(() => {
    const saved = listSavedApplications(ownerKey);
    queueMicrotask(() => setItems(saved));
  }, [ownerKey]);

  useEffect(() => {
    if (!items) return undefined;
    let active = true;
    for (const { id } of items) {
      if (requested.current.has(id)) continue;
      requested.current.add(id);
      getApplication(id).then(
        (data) => { if (active) setStatuses((current) => ({ ...current, [id]: { status: data.status } })); },
        (error) => {
          if (!active) return;
          requested.current.delete(id);
          const message = error.status === 404 ? "We couldn't find this application." : error.message;
          setStatuses((current) => ({ ...current, [id]: { error: message } }));
        },
      );
    }
    return () => { active = false; };
  }, [items]);

  function remove(id) {
    setItems(removeApplicationId(ownerKey, id));
  }

  function track(event) {
    event.preventDefault();
    const id = trackId.trim();
    if (!isUuid(id)) {
      setTrackError("Enter a valid application reference, for example 1b4e28ba-2fa1-41d2-883f-0016d3cca427.");
      return;
    }
    setTrackError("");
    router.push(`/status/${encodeURIComponent(id)}`);
  }

  return <div className="page narrow flow">
    <div className="pageHeading">
      <div><h1>My applications</h1>{name && <p className="muted">Signed in as {name}</p>}</div>
      <Link className="button primary" href="/apply">Start a new application <span aria-hidden="true">→</span></Link>
    </div>

    <section className="panel flow" aria-labelledby="saved-title">
      <h2 id="saved-title">Saved on this device</h2>
      {items === null ? <p role="status" className="muted">Loading your applications…</p>
        : items.length === 0 ? <p className="muted">You haven&apos;t submitted an application on this device yet.
          Start a new application, or track one by its reference below.</p>
          : <ul className="plainList">{items.map(({ id }) =>
            <SavedApplication key={id} id={id} status={statuses[id]} onRemove={remove} />)}</ul>}
    </section>

    <form className="panel flow" aria-labelledby="track-title" onSubmit={track} noValidate>
      <h2 id="track-title">Track an application by ID</h2>
      <Field label="Application reference" value={trackId} error={trackError} spellCheck={false} autoComplete="off"
        hint="You'll find it on the status page after you submit." onChange={(event) => {
          setTrackId(event.target.value);
          setTrackError("");
        }} />
      <div className="actions"><button className="button secondary" type="submit">Track application</button></div>
    </form>
  </div>;
}
