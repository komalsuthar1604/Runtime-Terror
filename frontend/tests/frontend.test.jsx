import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ApplyForm from "../components/ApplyForm";
import ApplicationStatus from "../components/ApplicationStatus";
import DecisionPanel from "../components/DecisionPanel";
import { AiSuggestionCard } from "../components/ReviewEvidence";
import { getApplication, resubmitDocuments, submitApplication, submitDecision, uploadDocument } from "../lib/api";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../lib/api", () => ({
  useMock: true, uploadDocument: vi.fn(), submitApplication: vi.fn(), getApplication: vi.fn(),
  resubmitDocuments: vi.fn(), submitDecision: vi.fn(),
}));

const clearExtraction = {
  ai_available: true, doc_type: "PAN", name: "R K Sharma", dob: "1990-04-15",
  id_number: "ABCDE1234F", readability: "clear", is_mock: true,
};

function fileUpload(extracted) {
  return { file_id: "upload-1", purpose: "ID_DOCUMENT", extracted };
}

async function reachUpload(user) {
  render(<ApplyForm />);
  await user.selectOptions(screen.getByLabelText("Fill with synthetic applicant details"), "CASE-01");
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByRole("heading", { name: "Upload documents" })).toBeInTheDocument();
}

async function uploadPan(user, extracted) {
  uploadDocument.mockResolvedValueOnce(fileUpload(extracted));
  const file = new File(["image"], "pan.png", { type: "image/png" });
  await user.upload(screen.getByLabelText("ID document file"), file);
  await screen.findByText("Upload complete");
}

describe("customer application", () => {
  it("prefills extracted details, marks corrections, and submits confirmed values with the file ID", async () => {
    const user = userEvent.setup();
    submitApplication.mockResolvedValueOnce({ id: "application-1" });
    await reachUpload(user);
    await uploadPan(user, clearExtraction);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "Check the details we read" })).toBeInTheDocument();
    const name = screen.getByRole("textbox", { name: "Name" });
    expect(name).toHaveValue("R K Sharma");
    expect(screen.getByLabelText("Document type")).toHaveValue("PAN");
    expect(screen.getByLabelText("Date of birth")).toHaveValue("1990-04-15");
    expect(screen.getByLabelText("ID number")).toHaveValue("ABCDE1234F");
    await user.clear(name);
    await user.type(name, "R. K. Sharma");
    expect(screen.getByText("You changed this")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "Review & submit" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "I confirm these details are correct" }));
    await user.click(screen.getByRole("button", { name: "Submit application" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/status/application-1"));
    expect(submitApplication).toHaveBeenCalledWith({
      application: expect.objectContaining({ name: "Rajesh Kumar Sharma", pan: "ABCDE1234F" }),
      document: { doc_type: "PAN", name: "R. K. Sharma", dob: "1990-04-15", address: "", id_number: "ABCDE1234F", file_id: "upload-1" },
      address_proof: null,
    });
  });

  // partly_readable now pre-fills the fields that were read (see tests/customer-flows.test.jsx).
  it.each([
    { ...clearExtraction, readability: "unreadable" },
    { ai_available: false, reason: "timeout" },
  ])("offers manual entry when extraction is unclear or unavailable (%j)", async (extracted) => {
    const user = userEvent.setup();
    await reachUpload(user);
    await uploadPan(user, extracted);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText(/We couldn't read this clearly/)).toBeInTheDocument();
    expect(screen.getByLabelText("Document type")).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("");
    expect(screen.getByLabelText("ID number")).toHaveValue("");
  });

  it("shows the field-level PAN validation error", async () => {
    const user = userEvent.setup();
    render(<ApplyForm />);
    await user.selectOptions(screen.getByLabelText("Fill with synthetic applicant details"), "CASE-01");
    const pan = screen.getByLabelText("PAN");
    await user.clear(pan);
    await user.type(pan, "12345");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("PAN must look like ABCDE1234F.")).toBeInTheDocument();
    expect(pan).toHaveAttribute("aria-invalid", "true");
  });
});

describe("staff review", () => {
  it("requires a reason to override AI and saves only after confirmation", async () => {
    const user = userEvent.setup();
    const onDecision = vi.fn();
    submitDecision.mockResolvedValueOnce({ id: "case-1", status: "APPROVED" });
    render(<DecisionPanel id="case-1" onDecision={onDecision} result={{
      ai_available: true, suggestion: "likely_different", customer_message_draft: "Please provide a clearer ID.",
    }} />);
    expect(screen.getByLabelText("Customer message")).toHaveValue("Please provide a clearer ID.");
    await user.click(screen.getByRole("radio", { name: "Approve" }));
    await user.click(screen.getByRole("button", { name: "Review decision" }));
    expect(screen.getByText("Enter a reason for disagreeing with the AI suggestion.")).toBeInTheDocument();
    expect(submitDecision).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Reason (required)"), "Verified the corrected ID.");
    const message = screen.getByLabelText("Customer message");
    await user.clear(message);
    await user.type(message, "Your application is approved.");
    await user.click(screen.getByRole("button", { name: "Review decision" }));
    expect(submitDecision).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(await screen.findByText("Decision saved. Approved.")).toBeInTheDocument();
    expect(submitDecision).toHaveBeenCalledWith("case-1", {
      decision: "APPROVE", reason: "Verified the corrected ID.", customer_message: "Your application is approved.",
    });
    expect(onDecision).toHaveBeenCalled();
  });

  it("labels simulated and untrusted AI results", () => {
    render(<AiSuggestionCard result={{
      ai_available: true, compared_with: "DOCUMENT", suggestion: "uncertain", confidence: "low",
      is_mock: true, untrusted: true, differences: [],
    }} />);
    expect(screen.getByText("Simulated AI")).toBeInTheDocument();
    expect(screen.getByText("Suspicious input — AI result untrusted")).toBeInTheDocument();
  });
});

it("loads INFO_REQUESTED and sends a checked replacement document", async () => {
  const user = userEvent.setup();
  getApplication.mockResolvedValueOnce({ id: "case-1", status: "INFO_REQUESTED", customer_message: "Please send a clearer PAN." })
    .mockResolvedValueOnce({ id: "case-1", status: "NEEDS_REVIEW", customer_message: "Your application is being reviewed." });
  resubmitDocuments.mockResolvedValueOnce({ id: "case-1", status: "NEEDS_REVIEW" });
  render(<ApplicationStatus id="case-1" />);
  expect(await screen.findByRole("heading", { name: "More information needed" })).toBeInTheDocument();
  expect(screen.getByText("Please send a clearer PAN.")).toBeInTheDocument();
  expect(screen.getByRole("form", { name: "Resubmit documents" })).toBeInTheDocument();
  await uploadPan(user, clearExtraction);
  await user.click(screen.getByRole("button", { name: "Submit replacement" }));
  expect(await screen.findByText("Replacement document submitted.")).toBeInTheDocument();
  expect(resubmitDocuments).toHaveBeenCalledWith("case-1", {
    document: expect.objectContaining({ file_id: "upload-1", name: "R K Sharma" }),
  });
  expect(screen.getByRole("heading", { name: "Under review" })).toBeInTheDocument();
});

