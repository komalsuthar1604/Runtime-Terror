"use client";

import Link from "next/link";

export default function ErrorPage({ reset }) {
  return <div className="page narrow flow">
    <section className="panel flow" role="alert">
      <h1>Something went wrong</h1>
      <p>Please try again. If it keeps happening, come back in a few minutes.</p>
      <div className="actions">
        <button type="button" className="button primary" onClick={() => reset()}>Try again</button>
        <Link className="button secondary" href="/">Home</Link>
      </div>
    </section>
  </div>;
}
