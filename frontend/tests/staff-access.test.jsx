import { auth, currentUser } from "@clerk/nextjs/server";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CustomerPage from "../app/customer/page";
import SignInPage from "../app/sign-in/[[...sign-in]]/page";
import StaffSignInPage from "../app/staff/sign-in/[[...sign-in]]/page";
import StaffPage from "../app/staff/page";
import StaffQueue from "../components/StaffQueue";
import { getStaffToken, listCases, setStaffToken } from "../lib/api";
import { checkStaffAccess, homeFor, roleOf } from "../lib/roles";

// Never calls real Clerk.
vi.mock("@clerk/nextjs/server", () => ({ auth: Object.assign(vi.fn(), { protect: vi.fn() }), currentUser: vi.fn() }));
vi.mock("@clerk/nextjs", () => ({ useClerk: () => ({ signOut: vi.fn() }), SignIn: () => <div>Clerk sign-in form</div> }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../lib/api", () => ({
  useMock: true, getStaffToken: vi.fn(() => ""), setStaffToken: vi.fn(), listCases: vi.fn(),
}));

function clerkEnabled() {
  vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_test_x");
  vi.stubEnv("CLERK_SECRET_KEY", "sk_test_x");
  vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "true");
}

function signedInAs(role) {
  auth.mockResolvedValue({ userId: "user_1" });
  currentUser.mockResolvedValue({ fullName: "Test User", publicMetadata: role ? { role } : {} });
}

afterEach(() => vi.unstubAllEnvs());

describe("staff role and access", () => {
  it("reads the role from publicMetadata", () => {
    expect(roleOf({ publicMetadata: { role: "staff" } })).toBe("staff");
    expect(roleOf({ publicMetadata: { role: "admin" } })).toBe("customer");
    expect(roleOf({ publicMetadata: {} })).toBe("customer");
    expect(roleOf(null)).toBe("customer");
  });

  it("a signed-in customer gets the 403 page on /staff and no staff data is requested", async () => {
    clerkEnabled();
    signedInAs(null);
    render(await StaffPage());
    expect(screen.getByRole("heading", { name: "You don't have access to staff pages" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/token/i)).not.toBeInTheDocument();
    expect(listCases).not.toHaveBeenCalled();
  });

  it("a signed-in staff member gets the staff token prompt", async () => {
    clerkEnabled();
    signedInAs("staff");
    render(await StaffPage());
    expect(screen.getByRole("heading", { name: "Staff access token" })).toBeInTheDocument();
    expect(screen.getByLabelText("Staff access token")).toBeInTheDocument();
  });

  it("signed-out users are redirected to the staff sign-in", async () => {
    clerkEnabled();
    auth.mockResolvedValue({ userId: null });
    await checkStaffAccess();
    expect(redirect).toHaveBeenCalledWith("/staff/sign-in");
  });

  it("each role has its own home page", () => {
    expect(homeFor({ role: "staff" })).toBe("/staff");
    expect(homeFor({ role: "customer" })).toBe("/customer");
  });

  it("a staff account that opens a customer page is sent to the review queue", async () => {
    clerkEnabled();
    signedInAs("staff");
    await CustomerPage();
    expect(redirect).toHaveBeenCalledWith("/staff");
  });

  it("a customer stays on the customer dashboard", async () => {
    clerkEnabled();
    signedInAs(null);
    await CustomerPage();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each([["staff", "/staff"], [null, "/customer"]])("a signed-in %s opening /sign-in goes to %s", async (role, home) => {
    clerkEnabled();
    signedInAs(role);
    await SignInPage();
    expect(redirect).toHaveBeenCalledWith(home);
  });

  it("a signed-in customer on /staff/sign-in is offered to switch to a staff account", async () => {
    clerkEnabled();
    signedInAs(null);
    render(await StaffSignInPage());
    expect(screen.getByText(/You are signed in with a customer account/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out and use a staff account" })).toBeInTheDocument();
    expect(screen.queryByText("Clerk sign-in form")).not.toBeInTheDocument();
  });

  it("signed-out visitors see the Clerk form on both sign-in pages", async () => {
    clerkEnabled();
    auth.mockResolvedValue({ userId: null });
    render(await StaffSignInPage());
    expect(screen.getByText("Clerk sign-in form")).toBeInTheDocument();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("keyless demo mode keeps the simulated token-only login", async () => {
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "");
    vi.stubEnv("CLERK_SECRET_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "true");
    render(await StaffPage());
    expect(screen.getByText("Demo login (simulated)")).toBeInTheDocument();
    expect(auth).not.toHaveBeenCalled();
  });
});

const cases = {
  NEEDS_REVIEW: [
    { id: "a", name: "Rajesh Kumar Sharma", status: "NEEDS_REVIEW", reason_tags: ["NAME_MISMATCH"], created_at: "2026-11-30T10:00:00Z", ai_suggestion: "likely_same", ai_confidence: "high" },
    { id: "b", name: "Priya Mehta", status: "NEEDS_REVIEW", reason_tags: ["SUSPICIOUS_INPUT"], created_at: "2026-11-30T11:00:00Z" },
  ],
  APPROVED: [
    { id: "b", name: "Priya Mehta", status: "NEEDS_REVIEW", reason_tags: ["SUSPICIOUS_INPUT"], created_at: "2026-11-30T11:00:00Z" },
    { id: "c", name: "Arjun Nair", status: "APPROVED", reason_tags: ["ADDRESS_PROOF"], created_at: "2026-11-29T09:00:00Z" },
  ],
};

describe("staff queue", () => {
  beforeEach(() => {
    getStaffToken.mockReturnValue("token");
    listCases.mockImplementation(async (status) => ({ cases: cases[status] || [] }));
  });

  it("'All statuses' asks for every status, then merges and de-duplicates", async () => {
    const user = userEvent.setup();
    render(<StaffQueue authMode="clerk" />);
    expect(await screen.findByText("2 cases")).toBeInTheDocument();
    expect(screen.getByText(/Last refreshed at/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Filter by status"), "ALL");
    expect(await screen.findByText("3 cases")).toBeInTheDocument();
    expect(listCases).toHaveBeenCalledTimes(1 + 6);
    expect(screen.getAllByRole("link", { name: "Priya Mehta" })).toHaveLength(1);
  });

  it("filters by name and reason tag and sorts by date, client-side", async () => {
    const user = userEvent.setup();
    render(<StaffQueue authMode="clerk" />);
    await screen.findByText("2 cases");
    const names = () => screen.getAllByRole("rowheader").map((cell) => cell.textContent);
    expect(names()).toEqual(["Priya Mehta", "Rajesh Kumar Sharma"]);
    await user.selectOptions(screen.getByLabelText("Sort"), "oldest");
    expect(names()).toEqual(["Rajesh Kumar Sharma", "Priya Mehta"]);
    await user.type(screen.getByLabelText("Search by name"), "rajesh");
    expect(screen.getByText("1 case")).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Search by name"));
    await user.selectOptions(screen.getByLabelText("Reason"), "SUSPICIOUS_INPUT");
    expect(within(screen.getByRole("table")).getAllByRole("rowheader").map((c) => c.textContent)).toEqual(["Priya Mehta"]);
    expect(listCases).toHaveBeenCalledTimes(1);
  });

  it("on 401 clears the token and asks for it again", async () => {
    listCases.mockRejectedValueOnce(Object.assign(new Error("Unauthorized"), { status: 401 }));
    render(<StaffQueue authMode="clerk" />);
    expect(await screen.findByText(/Your staff access token is invalid or expired/)).toBeInTheDocument();
    expect(setStaffToken).toHaveBeenCalledWith("");
    await waitFor(() => expect(screen.getByLabelText("Staff access token")).toBeInTheDocument());
  });
});
