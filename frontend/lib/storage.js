/* Browser storage helpers. Every access is wrapped: storage can be blocked or full. */

export const DEMO_OWNER = "demo";
const applicationsPrefix = "kyc-my-applications:";
const draftPrefix = "kyc-apply-draft-v1:";

function read(storage, key, fallback) {
  try {
    const raw = storage().getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(storage, key, value) {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the app keeps working without persistence.
  }
}

const local = () => window.localStorage;
const session = () => window.sessionStorage;
const ownerKey = (owner) => owner || DEMO_OWNER;

// ---------- "My applications" (localStorage, per signed-in user) ----------

export function listSavedApplications(owner) {
  const list = read(local, applicationsPrefix + ownerKey(owner), []);
  return Array.isArray(list) ? list.filter((item) => item && typeof item.id === "string") : [];
}

export function saveApplicationId(owner, id) {
  const list = listSavedApplications(owner);
  if (!list.some((item) => item.id === id)) list.unshift({ id, saved_at: new Date().toISOString() });
  write(local, applicationsPrefix + ownerKey(owner), list);
  return list;
}

export function removeApplicationId(owner, id) {
  const list = listSavedApplications(owner).filter((item) => item.id !== id);
  write(local, applicationsPrefix + ownerKey(owner), list);
  return list;
}

// ---------- application draft (sessionStorage) ----------

/** Upload state without the File object (it can't be stored). */
export function serializeUpload(upload) {
  if (!upload) return null;
  const { file, ...rest } = upload;
  return { ...rest, fileName: upload.fileName || file?.name || "", fileType: upload.fileType || file?.type || "" };
}

export function loadDraft(owner) {
  return read(session, draftPrefix + ownerKey(owner), null);
}

export function saveDraft(owner, draft) {
  write(session, draftPrefix + ownerKey(owner), draft);
}

export function clearDraft(owner) {
  write(session, draftPrefix + ownerKey(owner), null);
}
