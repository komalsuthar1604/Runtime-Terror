import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

export function customerAuthMode() {
  const hasPublishableKey = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim());
  const hasSecretKey = Boolean(process.env.CLERK_SECRET_KEY?.trim());
  if (hasPublishableKey && hasSecretKey) return "clerk";
  if (!hasPublishableKey && !hasSecretKey && process.env.NEXT_PUBLIC_USE_MOCK === "true") return "demo";
  return "unavailable";
}

export async function requireCustomer() {
  const mode = customerAuthMode();
  if (mode === "unavailable") redirect("/sign-in");
  if (mode === "clerk") await auth.protect();
}
