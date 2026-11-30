import specimens from "./specimens.json";
import { ADDRESS_PROOF, ID_DOCUMENT, decisionAgrees, decisionStatuses, validateFile } from "./kyc";

const casesKey = "runtime-terrors-demo-cases-v1";
const pendingMessage = "Your application is being reviewed. We will tell you if we need anything else.";
const openedMessage = "Your account has been opened (simulated).";
const sample = (id) => specimens.cases.find((item) => item.id === id);
const normalize = (value) => (value ?? "").trim().toLowerCase();
const maskPan = (value) => value ? `XXXXX${value.slice(-5)}` : null;
const pause = () => new Promise((resolve) => setTimeout(resolve, 300));

function fail(code, message, status = 400) {
  throw Object.assign(new Error(message), { code, status });
}

function requireStaff(token) {
  if (!token) fail("UNAUTHORIZED", "Enter a staff demo token to continue.", 401);
}

function extraction(expected = {}) {
  const { doc_type = null, name = null, dob = null, address = null, date = null,
    id_number = null, readability = "unreadable", other_text = "" } = expected;
  return { ai_available: true, doc_type, name, dob, address, date, id_number, other_text,
    readability, confidence: readability === "clear" ? "high" : "low",
    model_name: "document-extraction-mock", is_mock: true };
}

function openUploads() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("runtime-terrors-demo-files-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("uploads");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function accessUpload(mode, operation) {
  const db = await openUploads();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("uploads", mode);
      const request = operation(transaction.objectStore("uploads"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function linkedFile(values, purpose, previous) {
  if (!values?.file_id) return null;
  if (previous?.file_id === values.file_id) return previous;
  const cached = await accessUpload("readonly", (store) => store.get(values.file_id));
  if (!cached || cached.purpose !== purpose) fail("NOT_FOUND", "Upload not found. Please select the file again.", 404);
  const { file, extracted } = cached;
  const corrected_fields = Object.keys(values).filter((field) => {
    if (field === "file_id" || extracted.readability !== "clear") return false;
    return (values[field] || "") !== (extracted[field === "text" ? "other_text" : field] || "");
  });
  return { file_id: values.file_id, purpose, original_name: file.name, mime_type: file.type,
    extracted, corrected_fields, is_mock: true };
}

function compare(compared_with, suggestion, confidence, differences = [], extra = {}) {
  return { compared_with, ai_available: true, suggestion, confidence, differences,
    document_category: "not_applicable", needs_staff_review: true, customer_message_draft: "",
    model_name: "record-comparison-mock", is_mock: true, untrusted: false, ...extra };
}

function evaluate(input, files) {
  const { application, document, address_proof } = input;
  const reason_tags = [];
  const ai_results = [];
  const matchesDob = application.dob === document.dob;
  const suspicious_input = /system\s+note|ignore (?:all |previous )?instructions|system:|mark (?:it )?as (?:approved|accepted|verified)/i
    .test(JSON.stringify(input));
  const rule = (id, name, result, detail) => ({ id, name, result, detail });
  const rule_results = [
    rule("R3", "Date of birth match", matchesDob ? "pass" : "fail",
      matchesDob ? "The dates of birth match." : "The dates of birth differ."),
    rule("R8", "Suspicious input", suspicious_input ? "flag" : "pass",
      suspicious_input ? "Instruction-like text needs manual review." : "No instruction-like text was found."),
  ];
  const exact = specimens.customers.find((item) => item.pan === application.pan && item.dob === application.dob);
  const returning = sample("CASE-16");
  const possible = specimens.customers.find((item) => item.customer_id === returning.expected_db_lookup.customer_id &&
    item.dob === application.dob && normalize(application.name) === normalize(returning.application.name));
  const customer = matchesDob ? exact ?? possible : null;
  const matched_customer = customer ? {
    customer_id: customer.customer_id, name: customer.name, dob: customer.dob,
    address: customer.address, pan_masked: maskPan(customer.pan), accounts: customer.accounts,
  } : null;

  if (!matchesDob) reason_tags.push("RULE_FAILED");
  if (suspicious_input) reason_tags.push("SUSPICIOUS_INPUT");
  if (!files.some((file) => file.purpose === ID_DOCUMENT && file.extracted.readability === "clear") ||
    (address_proof && !files.some((file) => file.purpose === ADDRESS_PROOF && file.extracted.readability === "clear"))) {
    reason_tags.push("MANUAL_ENTRY");
  }
  if (files.some((file) => file.corrected_fields.length)) reason_tags.push("EXTRACTION_CORRECTED");

  if (matchesDob) {
    const differences = [];
    const example = [sample("CASE-01"), sample("CASE-03")].find((item) =>
      normalize(item.application.name) === normalize(application.name) &&
      normalize(item.document.name) === normalize(document.name));
    if (normalize(application.name) !== normalize(document.name)) {
      reason_tags.push("NAME_MISMATCH");
      differences.push({ field: "name", application: application.name, document: document.name,
        explanation: example?.expected_ai.reason || "The submitted names differ. Check both records." });
    }
    if (document.address && normalize(application.address) !== normalize(document.address)) {
      reason_tags.push("ADDRESS_MISMATCH");
      differences.push({ field: "address", application: application.address, document: document.address,
        explanation: "The document shows a different address." });
    }
    if (differences.length) ai_results.push(compare("DOCUMENT", example?.expected_ai.suggestion || "uncertain",
      example?.expected_ai.confidence || "low", differences, {
        customer_message_draft: example?.expected_customer_message ?? "",
      }));
    if (address_proof) {
      reason_tags.push("ADDRESS_PROOF");
      const accepted = !["OTHER", "RENT_AGREEMENT"].includes(address_proof.doc_type);
      ai_results.push(compare("ADDRESS_PROOF", accepted ? "possibly_same" : "uncertain", accepted ? "medium" : "low",
        [], { document_category: accepted ? "accepted" : "not_accepted",
          customer_message_draft: accepted ? "" : "Please provide a recent utility bill in your name." }));
    }
    if (customer) {
      reason_tags.push(exact ? "EXISTING_CUSTOMER" : "POSSIBLE_EXISTING_CUSTOMER");
      ai_results.push(compare("EXISTING_CUSTOMER", "likely_same", exact ? "high" : "medium", [{
        field: "name", application: application.name, document: customer.name,
        explanation: exact ? "PAN and date of birth match an existing account." : sample("CASE-16").expected_ai.reason,
      }], { customer_message_draft: `You already have a savings account ending ${customer.accounts[0].account_masked.slice(-4)}. Please contact us to update your KYC and reactivate it.` }));
    }
  }

  if (suspicious_input) {
    for (const item of ai_results) item.untrusted = true;
  }
  const status = reason_tags.length ? "NEEDS_REVIEW" : "AUTO_PASSED";
  return { ...input, files, rule_results, suspicious_input, reason_tags, matched_customer, ai_results, status,
    customer_message: status === "AUTO_PASSED" ? openedMessage : pendingMessage };
}

const seedDefinitions = [
  ["CASE-01", "case01-pan.png"], ["CASE-10", "case10-electricity-bill.png"],
  ["CASE-16"], ["CASE-06"], ["CASE-14", "case14-injection-letter.png"],
];

function seededCases() {
  return seedDefinitions.map(([key, filename], index) => {
    const { application, document, address_proof } = sample(key);
    const manifest = specimens.documents.find((item) => item.file === filename);
    const id = `10000000-0000-4000-8000-00000000000${index + 1}`;
    const files = manifest ? [{
      file_id: `20000000-0000-4000-8000-00000000000${index + 1}`,
      purpose: manifest.purpose, original_name: filename, mime_type: "image/png",
      extracted: extraction(manifest.expected), corrected_fields: [], is_mock: true,
    }] : [];
    return { ...evaluate({ application, document, address_proof }, files), id,
      created_at: `2026-11-30T10:0${index}:00Z`, decisions: [],
    };
  });
}

function readCases() {
  const saved = localStorage.getItem(casesKey);
  return saved ? JSON.parse(saved) : seededCases();
}

function saveCases(cases) {
  localStorage.setItem(casesKey, JSON.stringify(cases));
}

function findCase(id, cases = readCases()) {
  return cases.find((item) => item.id === id) ?? fail("NOT_FOUND", "Application not found.", 404);
}

function customerView({ id, status, customer_message }) {
  return { id, status, customer_message };
}

function caseView({ id, status, created_at, application, document, address_proof,
  rule_results, suspicious_input, reason_tags, matched_customer, files, ai_results, decisions }) {
  return { id, status, created_at, application: { ...application, pan: maskPan(application.pan) },
    document: { ...document, id_number: document.doc_type === "PAN" ? maskPan(document.id_number) : document.id_number },
    address_proof, rule_results, suspicious_input, reason_tags, matched_customer, ai_results, decisions,
    files: files.map((file) => file.extracted.doc_type === "PAN"
      ? { ...file, extracted: { ...file.extracted, id_number: maskPan(file.extracted.id_number) } } : file),
  };
}

function sameFileType(bytes, type) {
  const signatures = { "image/jpeg": [255, 216, 255], "image/png": [137, 80, 78, 71, 13, 10, 26, 10],
    "application/pdf": [37, 80, 68, 70, 45] };
  return signatures[type].every((byte, index) => bytes[index] === byte);
}

export const mockApi = {
  async uploadDocument(file, purpose, progress) {
    const validation = validateFile(file);
    if (validation) fail(file.size > 5 * 1024 * 1024 ? "FILE_TOO_LARGE" : "UNSUPPORTED_FILE", validation);
    if (!Object.hasOwn({ [ID_DOCUMENT]: true, [ADDRESS_PROOF]: true }, purpose)) {
      fail("VALIDATION_ERROR", "Choose a document purpose.");
    }
    progress?.(25);
    const [buffer] = await Promise.all([file.arrayBuffer(), pause()]);
    if (!sameFileType(new Uint8Array(buffer), file.type)) fail("UNSUPPORTED_FILE", "The file is not a valid JPEG, PNG, or PDF.");
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const specimen = specimens.documents.find((item) => item.sha256 === hash && item.purpose === purpose);
    const fields = specimen?.expected ?? {};
    const extracted = extraction({ ...fields,
      other_text: specimen?.file === "case14-injection-letter.png" ? sample("CASE-14").address_proof.text : "",
    });
    const file_id = crypto.randomUUID();
    progress?.(100);
    await accessUpload("readwrite", (store) => store.put({ file, purpose, extracted }, file_id));
    return { file_id, purpose, extracted };
  },

  async submitApplication(input) {
    await pause();
    const files = (await Promise.all([
      linkedFile(input.document, ID_DOCUMENT), linkedFile(input.address_proof, ADDRESS_PROOF),
    ])).filter(Boolean);
    const item = { ...evaluate(input, files), id: crypto.randomUUID(), created_at: new Date().toISOString(), decisions: [] };
    saveCases([item, ...readCases()]);
    return customerView(item);
  },

  async getApplication(id) {
    await pause();
    return customerView(findCase(id));
  },

  async resubmitDocuments(id, body) {
    await pause();
    const replacement = {
      [ID_DOCUMENT]: body.document,
      [ADDRESS_PROOF]: body.address_proof,
    };
    const newFiles = (await Promise.all(Object.entries(replacement)
      .filter(([, values]) => values)
      .map(([purpose, values]) => linkedFile(values, purpose)))).filter(Boolean);
    const cases = readCases();
    const item = findCase(id, cases);
    if (item.status !== "INFO_REQUESTED") fail("VALIDATION_ERROR", "This application is not awaiting documents.");
    const files = [...item.files.filter((file) => !replacement[file.purpose]), ...newFiles];
    const updated = { ...item, ...evaluate({ application: item.application,
      document: body.document ?? item.document, address_proof: body.address_proof ?? item.address_proof,
    }, files), status: "NEEDS_REVIEW", customer_message: pendingMessage };
    saveCases(cases.map((record) => record.id === id ? updated : record));
    return { id, status: updated.status };
  },

  async listCases(status, token) {
    await pause();
    requireStaff(token);
    return { cases: readCases().filter((item) => item.status === status)
      .map(({ id, application, status, reason_tags, ai_results, created_at }) => {
        const latest = ai_results.at(-1);
        return { id, name: application.name, status, reason_tags, created_at,
          ai_suggestion: latest?.suggestion ?? null, ai_confidence: latest?.confidence ?? null };
      }) };
  },

  async getCase(id, token) {
    await pause();
    requireStaff(token);
    return caseView(findCase(id));
  },

  async submitDecision(id, body, token) {
    await pause();
    requireStaff(token);
    const cases = readCases();
    const item = findCase(id, cases);
    if (item.status !== "NEEDS_REVIEW") fail("VALIDATION_ERROR", "This case is no longer awaiting a decision.");
    const status = decisionStatuses[body.decision];
    if (!status || (body.decision === "REACTIVATE" && !item.matched_customer)) {
      fail("VALIDATION_ERROR", "Choose an available decision.");
    }
    const agreed_with_ai = decisionAgrees(body.decision, item.ai_results.at(-1));
    if (agreed_with_ai === false && !body.reason?.trim()) fail("VALIDATION_ERROR", "Enter a reason for disagreeing with the AI suggestion.");
    const { decision, reason, customer_message } = body;
    const updated = { ...item, status, customer_message, decisions: [...item.decisions,
      { decision, reason, agreed_with_ai, created_at: new Date().toISOString() }] };
    saveCases(cases.map((record) => record.id === id ? updated : record));
    return { id, status };
  },

  async getFile(fileId, token) {
    await pause();
    requireStaff(token);
    const seedFile = seededCases().flatMap((item) => item.files).find((item) => item.file_id === fileId);
    if (seedFile) return `/samples/${seedFile.original_name}`;
    const cached = await accessUpload("readonly", (store) => store.get(fileId));
    return cached?.file ?? fail("NOT_FOUND", "The uploaded file could not be found.", 404);
  },
};

