import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { customerAuthMode } from "./lib/customer-auth";

const authenticate = clerkMiddleware({ signInUrl: "/sign-in" });

export default function proxy(request, event) {
  if (customerAuthMode() !== "clerk") return NextResponse.next();
  return authenticate(request, event);
}

export const config = {
  matcher: ["/((?!_next/|samples/|favicon.ico$).*)"],
};
