import Link from "next/link";
import SwitchAccount from "./SwitchAccount";

/** 403 page body for signed-in users without the staff role. Never renders staff data. */
export default function Forbidden() {
  return <div className="page narrow flow">
    <section className="panel flow" aria-labelledby="forbidden-title">
      <span className="tag statusTag">403 · No access</span>
      <h1 id="forbidden-title">You don&apos;t have access to staff pages</h1>
      <p>You are signed in with a customer account. If you work at the bank, sign out and sign in with your staff
        account, or ask an administrator to give your account the staff role.</p>
      <div className="actions">
        <Link className="button primary" href="/customer">Go to my applications</Link>
        <SwitchAccount to="/staff/sign-in">Sign out and use a staff account</SwitchAccount>
      </div>
    </section>
  </div>;
}
