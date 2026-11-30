import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import SwitchAccount from "../../../../components/SwitchAccount";
import { customerAuthMode } from "../../../../lib/customer-auth";
import { getViewer } from "../../../../lib/roles";
import styles from "../../../sign-in/[[...sign-in]]/sign-in.module.css";

export const metadata = { title: "Staff sign in" };

export default async function StaffSignInPage() {
  const mode = customerAuthMode();
  const viewer = await getViewer();
  if (viewer.signedIn && viewer.role === "staff") redirect("/staff");

  return <div className="page narrow flow">
    <Link className="backLink" href="/">← Home</Link>
    <h1>Staff sign in</h1>
    {viewer.signedIn ? <section className="panel flow">
      <p>You are signed in with a customer account ({viewer.name}). Staff pages need a staff account.</p>
      <div className="actions">
        <SwitchAccount to="/staff/sign-in">Sign out and use a staff account</SwitchAccount>
        <Link className="button secondary" href="/customer">Back to my applications</Link>
      </div>
    </section> : mode === "clerk" ? <>
      <p className="muted">Sign in with your bank staff account. Only accounts with the staff role can open the review queue.
        After signing in you will be asked once for the staff access token. Customers use the <Link href="/sign-in">customer sign-in</Link>.</p>
      <div className={styles.form}>
        <Suspense fallback={<p role="status">Loading staff sign-in…</p>}>
          <SignIn routing="path" path="/staff/sign-in" fallbackRedirectUrl="/staff" />
        </Suspense>
      </div>
    </> : <section className="panel flow">
      <p>{mode === "demo" ? "Clerk is not configured, so staff sign in with the demo token only. This is simulated access control."
        : "Staff sign-in is temporarily unavailable."}</p>
      {mode === "demo" && <div className="actions"><Link className="button primary" href="/staff">Demo login (simulated)</Link></div>}
    </section>}
  </div>;
}
