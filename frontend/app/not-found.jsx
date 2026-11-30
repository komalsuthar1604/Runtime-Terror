import Link from "next/link";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return <div className="page narrow flow">
    <section className="panel flow">
      <span className="tag statusTag">404</span>
      <h1>We couldn&apos;t find this page</h1>
      <p>The link may be old or mistyped.</p>
      <div className="actions">
        <Link className="button primary" href="/">Home</Link>
        <Link className="button secondary" href="/customer">My applications</Link>
      </div>
    </section>
  </div>;
}
