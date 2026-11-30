import { mockApi } from "./mockData";

export const useMock = process.env.NEXT_PUBLIC_USE_MOCK !== "false";
const baseUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");
const tokenKey = "kyc-staff-token";

export function getStaffToken() {
  return typeof window === "undefined" ? "" : sessionStorage.getItem(tokenKey) || "";
}

export function setStaffToken(value) {
  if (value) sessionStorage.setItem(tokenKey, value);
  else sessionStorage.removeItem(tokenKey);
}

function responseError(status, body) {
  const error = new Error(body?.error?.message || `The request failed (HTTP ${status}).`);
  error.code = body?.error?.code;
  error.status = status;
  return error;
}

async function checkResponse(response) {
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw responseError(response.status, body);
}

async function request(path, { method = "GET", body, staff = false, blob = false } = {}) {
  const headers = {};
  if (staff) headers["x-staff-token"] = getStaffToken();
  if (body) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Could not reach the application service. Please try again.");
  }
  await checkResponse(response);
  return blob ? response.blob() : response.json();
}

export async function uploadDocument(file, purpose, onProgress) {
  if (useMock) return mockApi.uploadDocument(file, purpose, onProgress);
  const body = new FormData();
  body.append("file", file);
  body.append("purpose", purpose);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${baseUrl}/api/uploads`);
    xhr.responseType = "json";
    xhr.timeout = 60_000;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) resolve(xhr.response);
      else reject(responseError(xhr.status, xhr.response));
    };
    xhr.onerror = () => reject(new Error("Could not upload the file. Check your connection and try again."));
    xhr.ontimeout = () => reject(new Error("The upload timed out. Please try again."));
    xhr.send(body);
  });
}

export function submitApplication(body) {
  return useMock ? mockApi.submitApplication(body) : request("/api/applications", { method: "POST", body });
}

export function getApplication(id) {
  return useMock ? mockApi.getApplication(id) : request(`/api/applications/${encodeURIComponent(id)}`);
}

export function resubmitDocuments(id, body) {
  return useMock ? mockApi.resubmitDocuments(id, body) : request(
    `/api/applications/${encodeURIComponent(id)}/documents`, { method: "POST", body },
  );
}

export function listCases(status) {
  return useMock ? mockApi.listCases(status, getStaffToken()) : request(
    `/api/review/cases?status=${encodeURIComponent(status)}`, { staff: true },
  );
}

export function getCase(id) {
  return useMock ? mockApi.getCase(id, getStaffToken()) : request(
    `/api/review/cases/${encodeURIComponent(id)}`, { staff: true },
  );
}

export function submitDecision(id, body) {
  return useMock ? mockApi.submitDecision(id, body, getStaffToken()) : request(
    `/api/review/cases/${encodeURIComponent(id)}/decision`, { method: "POST", staff: true, body },
  );
}

export async function getFileBlobUrl(fileId) {
  let file = useMock ? await mockApi.getFile(fileId, getStaffToken()) : await request(
    `/api/review/files/${encodeURIComponent(fileId)}`, { staff: true, blob: true },
  );
  if (typeof file === "string") file = await (await checkResponse(await fetch(file))).blob();
  return URL.createObjectURL(file);
}

