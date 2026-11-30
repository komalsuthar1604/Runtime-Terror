import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requireCustomer } from "../lib/customer-auth";

vi.mock("@clerk/nextjs/server", () => ({ auth: { protect: vi.fn() } }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

function configure({ mock, publishableKey = "", secretKey = "" }) {
  vi.stubEnv("NEXT_PUBLIC_USE_MOCK", mock);
  vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", publishableKey);
  vi.stubEnv("CLERK_SECRET_KEY", secretKey);
}

afterEach(() => vi.unstubAllEnvs());

describe("customer access", () => {
  it("checks the Clerk session even when the KYC API uses mock data", async () => {
    configure({ mock: "true", publishableKey: "publishable", secretKey: "secret" });
    await requireCustomer();
    expect(auth.protect).toHaveBeenCalledOnce();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("keeps the keyless synthetic demo available", async () => {
    configure({ mock: "true" });
    await requireCustomer();
    expect(auth.protect).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each([
    { mock: "false" },
    { mock: "true", publishableKey: "publishable" },
    { mock: "true", secretKey: "secret" },
  ])("redirects to sign-in when Clerk is required but incomplete", async (config) => {
    configure(config);
    await requireCustomer();
    expect(redirect).toHaveBeenCalledWith("/sign-in");
    expect(auth.protect).not.toHaveBeenCalled();
  });
});
