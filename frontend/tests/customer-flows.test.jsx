import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import ApplicationStatus from "../components/ApplicationStatus";
import ApplyForm from "../components/ApplyForm";
import CustomerDashboard from "../components/CustomerDashboard";
import { getApplication, submitApplication, uploadDocument } from "../lib/api";
import { todayIso, validateApplication } from "../lib/kyc";
import { listSavedApplications, saveApplicationId } from "../lib/storage";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../lib/api", () => ({
  useMock: true, uploadDocument: vi.fn(), submitApplication: vi.fn(), getApplication: vi.fn(), resubmitDocuments: vi.fn(),
}));

afterEach(() => vi.unstubAllGlobals());

const APP_ID = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const panExtraction = {
  ai_available: true, doc_type: "PAN", name: "R K Sharma", dob: "1990-04-15", address: null, date: null,
  id_number: "ABCDE1234F", other_text: "", readability: "clear", confidence: "high", is_mock: true,
};

async function reachUpload(user) {
  render(<ApplyForm />);
  await user.selectOptions(screen.getByLabelText("Fill with synthetic applicant details"), "CASE-01");
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByRole("heading", { name: "Upload documents" })).toBeInTheDocument();
}

async function uploadPan(user, extracted) {
  uploadDocument.mockResolvedValueOnce({ file_id: "upload-1", purpose: "ID_DOCUMENT", extracted });
  await user.upload(screen.getByLabelText("ID document file"), new File(["image"], "pan.png", { type: "image/png" }));
  await screen.findByText("Upload complete");
}

async function continueTo(user, heading) {
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
}

describe("Step 1 — applicant details", () => {
  it("rejects an applicant under 18 and a future date of birth", async () => {
    const now = new Date("2026-11-30T10:00:00Z");
    const base = { name: "Test Person", address: "1, Test Road, Pune 411001", pan: "ABCDE1234F" };
    expect(validateApplication({ ...base, dob: "2009-01-01" }, now).dob).toBe("You must be at least 18 years old to open an account.");
    expect(validateApplication({ ...base, dob: "2027-01-01" }, now).dob).toBe("Date of birth can't be in the future.");
    expect(validateApplication({ ...base, dob: "2008-11-30" }, now).dob).toBeUndefined();

    const user = userEvent.setup();
    render(<ApplyForm />);
    const [year, month, day] = todayIso().split("-");
    await user.type(screen.getByLabelText("Full name"), base.name);
    await user.type(screen.getByLabelText("Date of birth"), `${Number(year) - 17}-${month}-${day === "29" && month === "02" ? "28" : day}`);
    await user.type(screen.getByLabelText("Current address"), base.address);
    await user.type(screen.getByLabelText("PAN"), base.pan);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("You must be at least 18 years old to open an account.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your details" })).toBeInTheDocument();
  });

  it("keeps the draft in sessionStorage across a re-render", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ApplyForm />);
    await user.type(screen.getByLabelText("Full name"), "Draft Person");
    unmount();
    render(<ApplyForm />);
    expect(await screen.findByDisplayValue("Draft Person")).toBeInTheDocument();
  });

  it("restores an earlier upload after a refresh without the File object", async () => {
    sessionStorage.setItem("kyc-apply-draft-v1:demo", JSON.stringify({
      step: 2, application: { name: "Rajesh Kumar Sharma", dob: "1990-04-15", address: "Pune", pan: "ABCDE1234F" },
      oldAddress: false, sources: { identity: "upload", proof: "upload" },
      identity: { source: "upload", fileName: "pan.png", fileType: "image/png",
        result: { file_id: "upload-1", extracted: panExtraction },
        original: { doc_type: "PAN", name: "R K Sharma", dob: "1990-04-15", address: "", id_number: "ABCDE1234F" },
        values: { doc_type: "PAN", name: "R K Sharma", dob: "1990-04-15", address: "", id_number: "ABCDE1234F" } },
      proof: null,
    }));
    render(<ApplyForm />);
    expect(await screen.findByText("File uploaded: pan.png (preview not available)")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("R K Sharma");
  });
});

describe("documents — three ways to give details", () => {
  it("manual entry submits without a file_id and saves the ID to My applications", async () => {
    const user = userEvent.setup();
    submitApplication.mockResolvedValueOnce({ id: APP_ID, status: "NEEDS_REVIEW" });
    await reachUpload(user);
    await user.click(screen.getByRole("radio", { name: "Type the details myself" }));
    await continueTo(user, "Check the details we read");
    expect(screen.getByText("Typed by you — no upload")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Document type"), "PAN");
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Rajesh Kumar Sharma");
    await user.type(screen.getByLabelText("Date of birth"), "1990-04-15");
    await user.type(screen.getByLabelText("ID number"), "ABCDE1234F");
    await continueTo(user, "Review & submit");
    expect(screen.getByText("Type the details myself")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "I confirm these details are correct" }));
    await user.click(screen.getByRole("button", { name: "Submit application" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/status/${APP_ID}`));
    const { document } = submitApplication.mock.calls[0][0];
    expect(document).toEqual({ doc_type: "PAN", name: "Rajesh Kumar Sharma", dob: "1990-04-15", address: "", id_number: "ABCDE1234F" });
    expect(document).not.toHaveProperty("file_id");
    expect(listSavedApplications("demo").map((item) => item.id)).toEqual([APP_ID]);
    expect(sessionStorage.getItem("kyc-apply-draft-v1:demo")).toBeNull();
  });

  it("one-click sample fetches the image and uploads it as a File through uploadDocument", async () => {
    const user = userEvent.setup();
    const fetch = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["png"], { type: "image/png" }) });
    vi.stubGlobal("fetch", fetch);
    uploadDocument.mockResolvedValueOnce({ file_id: "upload-1", purpose: "ID_DOCUMENT", extracted: panExtraction });
    await reachUpload(user);
    await user.click(screen.getByRole("radio", { name: "Use a sample document" }));
    expect(screen.getByLabelText("Sample ID document").querySelectorAll("option")).toHaveLength(9);
    await user.click(screen.getByRole("button", { name: "Use this sample" }));
    await screen.findByText("Upload complete");
    expect(fetch).toHaveBeenCalledWith("/samples/case01-pan.png");
    const [file, purpose] = uploadDocument.mock.calls[0];
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("case01-pan.png");
    expect(purpose).toBe("ID_DOCUMENT");
  });

  it("partly_readable pre-fills only the fields that were read and highlights the rest", async () => {
    const user = userEvent.setup();
    await reachUpload(user);
    await uploadPan(user, { ...panExtraction, readability: "partly_readable", dob: null, id_number: null });
    await continueTo(user, "Check the details we read");
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("R K Sharma");
    expect(screen.getByLabelText("Document type")).toHaveValue("PAN");
    expect(screen.getByLabelText("Date of birth")).toHaveValue("");
    expect(screen.getByLabelText("ID number")).toHaveValue("");
    expect(screen.getAllByText("Please complete")).toHaveLength(2);
    await user.clear(screen.getByRole("textbox", { name: "Name" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Rajesh K Sharma");
    expect(screen.getByText("You changed this")).toBeInTheDocument();
  });

  it("warns when an ID upload looks like an address proof (Replace / Keep anyway)", async () => {
    const user = userEvent.setup();
    await reachUpload(user);
    await uploadPan(user, { ...panExtraction, doc_type: "ELECTRICITY_BILL" });
    expect(screen.getByText("This looks like an electricity bill, not an ID document.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText(/looks like the wrong type/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep anyway" }));
    await continueTo(user, "Check the details we read");
  });

  it("shows a gentle note when the document name differs from Step 1", async () => {
    const user = userEvent.setup();
    await reachUpload(user);
    await uploadPan(user, panExtraction);
    await continueTo(user, "Check the details we read");
    expect(screen.getByText("This is different from what you entered — that's OK, our team will check.")).toBeInTheDocument();
  });
});

describe("Review & submit", () => {
  it("requires the consent checkbox", async () => {
    const user = userEvent.setup();
    await reachUpload(user);
    await uploadPan(user, panExtraction);
    await continueTo(user, "Check the details we read");
    await continueTo(user, "Review & submit");
    await user.click(screen.getByRole("button", { name: "Submit application" }));
    expect(screen.getByText("Please confirm that these details are correct.")).toBeInTheDocument();
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("maps a server VALIDATION_ERROR to the matching field and step", async () => {
    const user = userEvent.setup();
    submitApplication.mockRejectedValueOnce(Object.assign(new Error("PAN must look like ABCDE1234F"), { code: "VALIDATION_ERROR", status: 400 }));
    await reachUpload(user);
    await uploadPan(user, panExtraction);
    await continueTo(user, "Check the details we read");
    await continueTo(user, "Review & submit");
    await user.click(screen.getByRole("checkbox", { name: "I confirm these details are correct" }));
    await user.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByRole("heading", { name: "Your details" })).toBeInTheDocument();
    expect(screen.getByLabelText("PAN")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("customer dashboard and status page", () => {
  it("lists saved applications with their live status and can remove them", async () => {
    const user = userEvent.setup();
    saveApplicationId("user_1", APP_ID);
    getApplication.mockResolvedValueOnce({ id: APP_ID, status: "NEEDS_REVIEW", customer_message: "" });
    render(<CustomerDashboard ownerKey="user_1" />);
    expect(await screen.findByText("Under review")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View status" })).toHaveAttribute("href", `/status/${APP_ID}`);
    await user.click(screen.getByRole("button", { name: `Remove ${APP_ID} from list` }));
    expect(await screen.findByText(/haven't submitted an application/)).toBeInTheDocument();
    expect(listSavedApplications("user_1")).toEqual([]);
  });

  it("validates the track-by-ID input before navigating", async () => {
    const user = userEvent.setup();
    render(<CustomerDashboard />);
    const input = await screen.findByLabelText("Application reference");
    await user.type(input, "not-an-id");
    await user.click(screen.getByRole("button", { name: "Track application" }));
    expect(screen.getByText(/Enter a valid application reference/)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, APP_ID);
    await user.click(screen.getByRole("button", { name: "Track application" }));
    expect(push).toHaveBeenCalledWith(`/status/${APP_ID}`);
  });

  it("shows a clear not-found state for an unknown application", async () => {
    getApplication.mockRejectedValueOnce(Object.assign(new Error("Application not found."), { status: 404, code: "NOT_FOUND" }));
    render(<ApplicationStatus id={APP_ID} />);
    expect(await screen.findByRole("heading", { name: "We couldn't find this application" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← My applications" })).toHaveAttribute("href", "/customer");
  });

  it("explains what happens next for the current status", async () => {
    getApplication.mockResolvedValueOnce({ id: APP_ID, status: "APPROVED", customer_message: "Approved." });
    render(<ApplicationStatus id={APP_ID} />);
    expect(await screen.findByText(/Your application is approved/)).toBeInTheDocument();
  });
});
