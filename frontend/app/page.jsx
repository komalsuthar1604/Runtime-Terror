import Link from "next/link";
import styles from "./home.module.css";

export default function Home() {
  return <section className={styles.hero}>
    <div className={styles.copy}>
      <h1>Open a savings account</h1>
      <p>Upload an ID, check the details we read, and follow your application from submission to a decision.</p>
      <div className="actions">
        <Link className="button primary" href="/apply" prefetch={false}>Open a savings account <span aria-hidden="true">→</span></Link>
        <Link className="button secondary" href="/staff">Staff login</Link>
      </div>
    </div>
    <div className={styles.guide}>
      <h2>What you’ll need</h2>
      <ul>
        <li>Your PAN and current address</li>
        <li>A photo or PDF of your ID</li>
        <li>Proof of your current address if your ID shows an old one</li>
      </ul>
    </div>
  </section>;
}

