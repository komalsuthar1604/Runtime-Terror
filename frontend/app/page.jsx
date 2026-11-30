import Link from "next/link";
import { getViewer, homeFor, roleLabels } from "../lib/roles";
import styles from "./home.module.css";

export default async function Home() {
  const viewer = await getViewer();
  const clerk = viewer.mode === "clerk";
  return <div className="page flow">
    <section className={styles.intro}>
      <h1>Open a savings account</h1>
      <p>Upload an ID, check the details we read, and follow your application from submission to a decision.</p>
    </section>
    {viewer.signedIn && <p className="notice" role="status">
      You&apos;re signed in as <strong>{viewer.name}</strong> ({roleLabels[viewer.role]}).{" "}
      <Link href={homeFor(viewer)}>{viewer.role === "staff" ? "Go to the review queue" : "Go to my applications"}</Link>
    </p>}
    <div className={styles.cards}>
      <section className={`panel flow ${styles.card}`} aria-labelledby="customer-card">
        <h2 id="customer-card">I&apos;m a customer</h2>
        <ul>
          <li>Your PAN and current address</li>
          <li>A photo or PDF of your ID — or type the details yourself</li>
          <li>Proof of your current address if your ID shows an old one</li>
        </ul>
        <div className="actions">
          <Link className="button primary" href="/apply" prefetch={false}>
            Open an account <span aria-hidden="true">→</span>
          </Link>
          <Link className="button secondary" href="/customer" prefetch={false}>Track my application</Link>
        </div>
        {clerk && !viewer.signedIn && <p className="muted">You&apos;ll be asked to sign in with your customer account.</p>}
      </section>
      <section className={`panel flow ${styles.card}`} aria-labelledby="staff-card">
        <h2 id="staff-card">I&apos;m bank staff</h2>
        <p className="muted">Review applications that need a person to decide, compare records and send messages to customers.</p>
        <div className="actions">
          <Link className="button primary" href="/staff" prefetch={false}>
            Review applications <span aria-hidden="true">→</span>
          </Link>
        </div>
        <p className="muted">{clerk ? "Staff sign in separately, with a staff account." : "Demo login (simulated): staff use only the demo token."}</p>
      </section>
    </div>
  </div>;
}
