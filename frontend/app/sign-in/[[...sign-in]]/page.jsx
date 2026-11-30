import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { customerAuthMode } from "../../../lib/customer-auth";
import { getViewer, homeFor } from "../../../lib/roles";
import styles from "./sign-in.module.css";

export const metadata = { title: "Customer sign in" };

export default async function SignInPage() {
  const mode = customerAuthMode();
  const viewer = await getViewer();
  // Already signed in: go to this account's own home (staff -> /staff, customer -> /customer).
  if (viewer.signedIn) redirect(homeFor(viewer));

  return <div className="page narrow flow">
    <Link className="backLink" href="/">← Home</Link>
    {mode === "clerk" ? <>
      <h1>Customer sign in</h1>
      <p className="muted">Sign in or create an account to open an account and track your applications. Bank staff use the <Link href="/staff/sign-in">staff sign-in</Link>.</p>
      <div className={styles.form}>
        <Suspense fallback={<p role="status">Loading customer sign-in…</p>}>
          {/* /customer sends staff accounts on to /staff, so each role lands on its own page. */}
          <SignIn withSignUp fallbackRedirectUrl="/customer" signUpFallbackRedirectUrl="/customer" />
        </Suspense>
      </div>
    </> : <section className="panel flow">
      <h1>Customer sign in</h1>
      <p>{mode === "demo" ? "Customer sign-in will be available when Clerk is configured. You can try an application with synthetic data in demo mode."
        : "Customer sign-in is temporarily unavailable."}</p>
      {mode === "demo" && <div className="actions"><Link className="button primary" href="/customer">Continue to demo</Link></div>}
    </section>}
  </div>;
}
