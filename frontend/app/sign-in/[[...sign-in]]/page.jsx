import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";
import { customerAuthMode } from "../../../lib/customer-auth";
import styles from "./sign-in.module.css";

export const metadata = { title: "Customer sign in" };

export default function SignInPage() {
  const mode = customerAuthMode();

  return <div className="page narrow flow">
    <Link className="backLink" href="/">← Home</Link>
    {mode === "clerk" ? <div className={styles.form}>
      <Suspense fallback={<p role="status">Loading customer sign-in…</p>}>
        <SignIn withSignUp />
      </Suspense>
    </div> : <section className="panel flow">
      <h1>Customer sign in</h1>
      <p>{mode === "demo" ? "Customer sign-in will be available when Clerk is configured. You can try an application with synthetic data in demo mode."
        : "Customer sign-in is temporarily unavailable."}</p>
      {mode === "demo" && <div className="actions"><Link className="button primary" href="/apply">Continue to demo</Link></div>}
    </section>}
  </div>;
}
