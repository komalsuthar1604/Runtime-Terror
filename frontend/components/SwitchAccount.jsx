"use client";

import { useClerk } from "@clerk/nextjs";
import { setStaffToken } from "../lib/api";

/** Signs out of the current Clerk account and opens the given sign-in page. */
export default function SwitchAccount({ to, children }) {
  const { signOut } = useClerk();
  return <button type="button" className="button secondary" onClick={() => {
    setStaffToken("");
    signOut({ redirectUrl: to });
  }}>{children}</button>;
}
