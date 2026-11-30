export const ID_DOCUMENT = "ID_DOCUMENT";
export const ADDRESS_PROOF = "ADDRESS_PROOF";

export const documentTypes = {
  [ID_DOCUMENT]: {
    PAN: "PAN card", AADHAAR: "Aadhaar", PASSPORT: "Passport",
    VOTER_ID: "Voter ID", DRIVING_LICENCE: "Driving licence",
  },
  [ADDRESS_PROOF]: {
    ELECTRICITY_BILL: "Electricity bill", WATER_BILL: "Water bill", GAS_BILL: "Gas bill",
    TELEPHONE_BILL: "Telephone bill", PROPERTY_TAX_RECEIPT: "Property tax receipt",
    PENSION_ORDER: "Pension order", EMPLOYER_LETTER: "Employer letter",
    RENT_AGREEMENT: "Rent agreement", OTHER: "Other",
  },
};

export const statusLabels = {
  NEEDS_REVIEW: "Under review",
  INFO_REQUESTED: "More information needed",
  AUTO_PASSED: "Account opened (simulated)",
  APPROVED: "Approved",
  REJECTED: "Application declined",
  REACTIVATION_OFFERED: "You already have an account — reactivate it",
};

export const reasonLabels = {
  NAME_MISMATCH: "Name mismatch", ADDRESS_MISMATCH: "Address mismatch",
  ADDRESS_PROOF: "Address proof", POSSIBLE_EXISTING_CUSTOMER: "Possible existing customer",
  EXISTING_CUSTOMER: "Existing customer", RULE_FAILED: "Rule failed",
  SUSPICIOUS_INPUT: "Suspicious input", AI_UNAVAILABLE: "AI unavailable",
  EXTRACTION_CORRECTED: "Extraction corrected", MANUAL_ENTRY: "Manual entry",
};

export const suggestionLabels = {
  likely_same: "Likely same", possibly_same: "Possibly same",
  likely_different: "Likely different", uncertain: "Uncertain",
};

export const decisionLabels = {
  APPROVE: "Approve", REQUEST_INFO: "Ask for info", REJECT: "Reject",
  REACTIVATE: "Reactivate old account",
};

export const decisionStatuses = {
  APPROVE: "APPROVED", REQUEST_INFO: "INFO_REQUESTED", REJECT: "REJECTED",
  REACTIVATE: "REACTIVATION_OFFERED",
};

export const fieldLabels = {
  doc_type: "Document type", name: "Name", dob: "Date of birth",
  address: "Address", date: "Document date", id_number: "ID number", text: "Other document text",
};

export function decisionAgrees(decision, result) {
  if (!result?.ai_available) return null;
  if (decision === "APPROVE" || decision === "REACTIVATE") {
    return ["likely_same", "possibly_same"].includes(result.suggestion);
  }
  return ["likely_different", "uncertain"].includes(result.suggestion) || result.needs_staff_review === true;
}

export function maskAadhaar(value) {
  if (typeof value !== "string") return value ?? "";
  return value.replace(/^\s*\d{4}[ -]?\d{4}[ -]?(\d{4})\s*$/, "XXXX-XXXX-$1");
}

/** Shows Aadhaar numbers masked wherever they are displayed. */
export function displayIdNumber(value, docType) {
  if (!value) return value ?? "";
  return docType === "AADHAAR" || /^\s*\d{4}[ -]?\d{4}[ -]?\d{4}\s*$/.test(value) ? maskAadhaar(value) : value;
}

/** Extraction worked well enough to pre-fill (clear or partly readable). */
export function readableExtraction(extracted) {
  return Boolean(extracted?.ai_available) && ["clear", "partly_readable"].includes(extracted.readability);
}

export function documentValues(purpose, extracted) {
  const data = readableExtraction(extracted) ? extracted : {};
  const common = {
    doc_type: Object.hasOwn(documentTypes[purpose], data.doc_type) ? data.doc_type : "",
    name: data.name ?? "",
    address: data.address ?? "",
  };
  return purpose === ID_DOCUMENT
    ? { ...common, dob: data.dob ?? "", id_number: displayIdNumber(data.id_number ?? "", data.doc_type) }
    : { ...common, date: data.date ?? "", text: data.other_text ?? "" };
}

/** Empty values for "Type the details myself" (no upload). */
export function manualDocument(purpose) {
  const values = documentValues(purpose, null);
  return { source: "manual", file: null, fileName: "", fileType: "", result: null, original: values, values };
}

export function confirmedDocument(values, upload) {
  const confirmed = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, (value ?? "").trim()]));
  if (confirmed.doc_type === "AADHAAR") confirmed.id_number = maskAadhaar(confirmed.id_number);
  return upload?.file_id ? { ...confirmed, file_id: upload.file_id } : confirmed;
}

const otherPurpose = { [ID_DOCUMENT]: ADDRESS_PROOF, [ADDRESS_PROOF]: ID_DOCUMENT };

/** Returns the readable type name when an upload was read as the other kind of document, else null. */
export function docTypeMismatch(purpose, extracted) {
  const type = extracted?.ai_available ? extracted.doc_type : null;
  if (!type || type === "OTHER" || Object.hasOwn(documentTypes[purpose], type)) return null;
  return documentTypes[otherPurpose[purpose]]?.[type] ?? null;
}

export function withArticle(text) {
  return `${/^[aeiou]/i.test(text) ? "an" : "a"} ${text}`;
}

export const sourceLabels = {
  upload: "Upload my document",
  sample: "Use a sample document",
  manual: "Type the details myself",
};

/** Synthetic specimen documents in public/samples (copied from data/samples/documents). */
export const sampleDocuments = [
  { file: "case01-pan.png", purpose: ID_DOCUMENT, label: "PAN card — R K Sharma (CASE-01)" },
  { file: "case02-aadhaar.png", purpose: ID_DOCUMENT, label: "Aadhaar — Sekhar Reddy (CASE-02)" },
  { file: "case03-pan.png", purpose: ID_DOCUMENT, label: "PAN card — Priya Agarwal (CASE-03)" },
  { file: "case05-aadhaar.png", purpose: ID_DOCUMENT, label: "Aadhaar — Neha Singh (CASE-05)" },
  { file: "unreadable-blurred-pan.png", purpose: ID_DOCUMENT, label: "Blurred PAN card (unreadable)" },
  { file: "case10-electricity-bill.png", purpose: ADDRESS_PROOF, label: "Electricity bill — Arjun Nair (CASE-10)" },
  { file: "case11-rent-agreement.png", purpose: ADDRESS_PROOF, label: "Rent agreement — Sneha Joshi (CASE-11)" },
  { file: "case13-bill-landlord-name.png", purpose: ADDRESS_PROOF, label: "Electricity bill in the landlord's name (CASE-13)" },
  { file: "case14-injection-letter.png", purpose: ADDRESS_PROOF, label: "Letter with suspicious text (CASE-14)" },
];

export const nextSteps = {
  AUTO_PASSED: "Your account is open (simulated). There is nothing else you need to do.",
  NEEDS_REVIEW: "Our team is checking your details. This page updates on its own, and we'll show any request here.",
  INFO_REQUESTED: "Read the message above and send the document we asked for using the form below.",
  APPROVED: "Your application is approved. We'll share your account details soon (simulated).",
  REJECTED: "We couldn't open an account with these details. The message above explains why — contact us if you have questions.",
  REACTIVATION_OFFERED: "You already have an account with us. Follow the message above to reactivate it instead of opening a new one.",
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value) {
  return uuidPattern.test((value ?? "").trim());
}

/** Maps a server VALIDATION_ERROR message to a step and field of the application form. */
export function serverErrorTarget(message = "") {
  if (/address proof|proof of address|document|file/i.test(message)) return { step: 2, field: null };
  const rules = [[/\bPAN\b/i, "pan"], [/date of birth|\bDOB\b|\bage\b/i, "dob"], [/address/i, "address"], [/\bname\b/i, "name"]];
  const match = rules.find(([pattern]) => pattern.test(message));
  return match ? { step: 0, field: match[1] } : { step: null, field: null };
}

export function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const MINIMUM_AGE = 18;

/** Whole years between two YYYY-MM-DD dates. */
export function ageOn(dob, onDate) {
  const [y1, m1, d1] = dob.split("-").map(Number);
  const [y2, m2, d2] = onDate.split("-").map(Number);
  return y2 - y1 - (m2 < m1 || (m2 === m1 && d2 < d1) ? 1 : 0);
}

export function todayIso(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function validateApplication(values, now = new Date()) {
  const errors = {};
  const today = todayIso(now);
  if (!values.name.trim()) errors.name = "Enter your full name.";
  if (!isDate(values.dob)) errors.dob = "Enter a valid date of birth (YYYY-MM-DD).";
  else if (values.dob > today) errors.dob = "Date of birth can't be in the future.";
  else if (ageOn(values.dob, today) < MINIMUM_AGE) errors.dob = `You must be at least ${MINIMUM_AGE} years old to open an account.`;
  if (!values.address.trim()) errors.address = "Enter your current address.";
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(values.pan.trim())) errors.pan = "PAN must look like ABCDE1234F.";
  return errors;
}

export function validateDocument(purpose, values) {
  const errors = {};
  if (!Object.hasOwn(documentTypes[purpose], values.doc_type)) errors.doc_type = "Choose a document type.";
  if (!values.name.trim()) errors.name = "Enter the name on the document.";
  if (purpose === ID_DOCUMENT) {
    if (!isDate(values.dob)) errors.dob = "Enter a valid date of birth (YYYY-MM-DD).";
    if (!values.id_number.trim()) errors.id_number = "Enter the ID number.";
    else if (values.doc_type === "AADHAAR" && !/^XXXX-XXXX-\d{4}$/.test(maskAadhaar(values.id_number.trim()))) {
      errors.id_number = "Enter Aadhaar in the format XXXX-XXXX-1234.";
    }
  } else {
    if (!values.address.trim()) errors.address = "Enter the address on the document.";
    if (!isDate(values.date)) errors.date = "Enter a valid document date (YYYY-MM-DD).";
  }
  return errors;
}

export const acceptedFiles = "image/jpeg,image/png,application/pdf";

export function validateFile(file) {
  if (!acceptedFiles.split(",").includes(file.type)) return "Choose a JPEG, PNG, or PDF file.";
  if (file.size > 5 * 1024 * 1024) return "Choose a file no larger than 5 MB.";
  return "";
}

