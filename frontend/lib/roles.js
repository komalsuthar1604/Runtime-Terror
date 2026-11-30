import { auth, currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import { customerAuthMode, requireCustomer } from "./customer-auth";

/**
 * Server-only helper: who is signed in and with which role.
 * A Clerk user is staff when publicMetadata.role === "staff" (set in the Clerk dashboard);
 * everyone else is a customer. In keyless demo mode nobody is signed in.
 */

export const STAFF_ROLE = "staff";
export const roleLabels = { staff: "Staff", customer: "Customer" };

export function roleOf(user) {
  return user?.publicMetadata?.role === STAFF_ROLE ? "staff" : "customer";
}

function displayName(user) {
  return user?.fullName || user?.firstName || user?.username
    || user?.primaryEmailAddress?.emailAddress || "Signed-in user";
}

const signedOut = (mode) => ({ mode, signedIn: false, role: null, name: "", userId: null });

/** -> { mode: "clerk" | "demo" | "unavailable", signedIn, role, name, userId } */
export const getViewer = cache(async () => {
  const mode = customerAuthMode();
  if (mode !== "clerk") return signedOut(mode);
  const { userId } = await auth();
  if (!userId) return signedOut(mode);
  const user = await currentUser();
  if (!user) return signedOut(mode);
  return { mode, signedIn: true, role: roleOf(user), name: displayName(user), userId };
});

/** Where each role starts: staff and customers never share a landing page. */
export function homeFor(viewer) {
  return viewer?.role === STAFF_ROLE ? "/staff" : "/customer";
}

/** For customer pages: requires sign-in (Clerk) and sends staff accounts to the review queue. */
export async function requireCustomerArea() {
  await requireCustomer();
  const viewer = await getViewer();
  if (viewer.mode === "clerk" && viewer.role === STAFF_ROLE) redirect("/staff");
  return viewer;
}

/** For staff pages: redirects signed-out users; `allowed` is false for signed-in non-staff (render 403). */
export async function checkStaffAccess() {
  const viewer = await getViewer();
  if (viewer.mode === "demo") return { ...viewer, allowed: true };
  if (viewer.mode !== "clerk" || !viewer.signedIn) {
    redirect("/staff/sign-in");
    return { ...viewer, allowed: false };
  }
  return { ...viewer, allowed: viewer.role === STAFF_ROLE };
}
