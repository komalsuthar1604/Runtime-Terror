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
  return value.replace(/^\d{4}[ -]?\d{4}[ -]?(\d{4})$/, "XXXX-XXXX-$1");
}

export function documentValues(purpose, extracted) {
  const clear = extracted?.ai_available && extracted.readability === "clear";
  const data = clear ? extracted : {};
  const common = {
    doc_type: Object.hasOwn(documentTypes[purpose], data.doc_type) ? data.doc_type : "",
    name: data.name ?? "",
    address: data.address ?? "",
  };
  return purpose === ID_DOCUMENT
    ? { ...common, dob: data.dob ?? "", id_number: data.id_number ?? "" }
    : { ...common, date: data.date ?? "", text: data.other_text ?? "" };
}

export function confirmedDocument(values, upload) {
  const confirmed = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.trim()]));
  if (confirmed.doc_type === "AADHAAR") confirmed.id_number = maskAadhaar(confirmed.id_number);
  return { ...confirmed, file_id: upload.file_id };
}

export function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateApplication(values) {
  const errors = {};
  if (!values.name.trim()) errors.name = "Enter your full name.";
  if (!isDate(values.dob)) errors.dob = "Enter a valid date of birth (YYYY-MM-DD).";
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

