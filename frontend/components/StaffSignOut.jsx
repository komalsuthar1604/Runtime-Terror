"use client";

import { useClerk } from "@clerk/nextjs";
import { setStaffToken } from "../lib/api";

/** Signs staff out of Clerk and forgets the staff access token. */
export default function StaffSignOut() {
  const { signOut } = useClerk();
  return <button type="button" className="button secondary small" onClick={() => {
    setStaffToken("");
    signOut({ redirectUrl: "/" });
  }}>Sign out</button>;
}
