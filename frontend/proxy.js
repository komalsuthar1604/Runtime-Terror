import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { customerAuthMode } from "./lib/customer-auth";

const startsWith = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);
const isStaffSignIn = (path) => startsWith(path, "/staff/sign-in");
const isStaffRoute = (path) => startsWith(path, "/staff");
const isCustomerRoute = (path) => ["/customer", "/apply", "/status"].some((prefix) => startsWith(path, prefix));

// Convenience redirect to the right sign-in page. The real checks run in each page
// (requireCustomer in lib/customer-auth.js, checkStaffAccess in lib/roles.js), as Clerk recommends.
const authenticate = clerkMiddleware(async (auth, request) => {
  const path = request.nextUrl.pathname;
  if (isStaffSignIn(path)) return;
  const staff = isStaffRoute(path);
  if (!staff && !isCustomerRoute(path)) return;
  const { userId } = await auth();
  if (userId) return;
  const signIn = new URL(staff ? "/staff/sign-in" : "/sign-in", request.url);
  signIn.searchParams.set("redirect_url", request.url);
  return NextResponse.redirect(signIn);
}, { signInUrl: "/sign-in" });

export default function proxy(request, event) {
  if (customerAuthMode() !== "clerk") return NextResponse.next();
  return authenticate(request, event);
}

export const config = {
  matcher: ["/((?!_next/|samples/|favicon.ico$).*)"],
};
