import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function liveApi() {
  vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "false");
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://localhost:4000");
  return import("../lib/api");
}

it("sends the staff review token only on staff requests and preserves contract errors", async () => {
  const api = await liveApi();
  api.setStaffToken("test-token");
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ cases: [] })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "Application not found." } }), { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  await expect(api.listCases("NEEDS_REVIEW")).resolves.toEqual({ cases: [] });
  await expect(api.getApplication("case-1")).rejects.toMatchObject({
    status: 404, code: "NOT_FOUND", message: "Application not found.",
  });
  expect(fetch).toHaveBeenNthCalledWith(1, "http://localhost:4000/api/review/cases?status=NEEDS_REVIEW",
    expect.objectContaining({ headers: { "x-staff-token": "test-token" } }));
  expect(fetch).toHaveBeenNthCalledWith(2, "http://localhost:4000/api/applications/case-1",
    expect.objectContaining({ headers: {} }));
});

it("sends a multipart upload and displays the upload error returned by the API", async () => {
  const api = await liveApi();
  const request = {
    open: vi.fn(),
    upload: {},
    send: vi.fn(() => request.onload()),
    status: 400,
    response: { error: { code: "UNSUPPORTED_FILE", message: "The file content is unsupported." } },
  };
  vi.stubGlobal("XMLHttpRequest", function XMLHttpRequest() { return request; });
  const file = new File(["bad file"], "pan.png", { type: "image/png" });
  await expect(api.uploadDocument(file, "ID_DOCUMENT")).rejects.toMatchObject({
    status: 400, code: "UNSUPPORTED_FILE", message: "The file content is unsupported.",
  });
  expect(request.open).toHaveBeenCalledWith("POST", "http://localhost:4000/api/uploads");
  const [form] = request.send.mock.calls[0];
  expect(form.get("purpose")).toBe("ID_DOCUMENT");
  expect(form.get("file").name).toBe("pan.png");
});

