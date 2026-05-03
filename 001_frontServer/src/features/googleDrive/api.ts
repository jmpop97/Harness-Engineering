type JsonResult = { ok: boolean; status: number; json: any; text: string };

async function readJsonResult(res: Response): Promise<JsonResult> {
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // ignore
  }
  return { ok: res.ok, status: res.status, json, text };
}

export async function listDriveFiles(
  apiBase: string,
  params: {
    folderId?: string;
    q?: string;
    pageSize?: number;
    pageToken?: string;
    fields?: string;
  }
): Promise<JsonResult> {
  const sp = new URLSearchParams();
  if (params.folderId) sp.set("folderId", params.folderId);
  if (params.q) sp.set("q", params.q);
  if (params.pageSize) sp.set("pageSize", String(params.pageSize));
  if (params.pageToken) sp.set("pageToken", params.pageToken);
  if (params.fields) sp.set("fields", params.fields);

  const suffix = sp.toString() ? `?${sp.toString()}` : "";
  const res = await fetch(`${apiBase}/google/drive/files${suffix}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  return readJsonResult(res);
}

export async function getDriveFile(
  apiBase: string,
  fileId: string,
  params?: { fields?: string }
): Promise<JsonResult> {
  const sp = new URLSearchParams();
  if (params?.fields) sp.set("fields", params.fields);
  const suffix = sp.toString() ? `?${sp.toString()}` : "";

  const res = await fetch(`${apiBase}/google/drive/files/${encodeURIComponent(fileId)}${suffix}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  return readJsonResult(res);
}

export async function getDefaultDriveFile(
  apiBase: string,
  params?: { fields?: string }
): Promise<JsonResult> {
  const sp = new URLSearchParams();
  if (params?.fields) sp.set("fields", params.fields);
  const suffix = sp.toString() ? `?${sp.toString()}` : "";

  const res = await fetch(`${apiBase}/google/drive/files:default${suffix}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  return readJsonResult(res);
}

export async function uploadDriveFile(
  apiBase: string,
  file: File,
  params?: { folderId?: string; makePublic?: boolean }
): Promise<JsonResult> {
  const sp = new URLSearchParams();
  if (params?.folderId) sp.set("folderId", params.folderId);
  if (typeof params?.makePublic === "boolean") sp.set("makePublic", String(params.makePublic));

  const form = new FormData();
  form.append("file", file);

  const suffix = sp.toString() ? `?${sp.toString()}` : "";
  const res = await fetch(`${apiBase}/google/drive/files:upload${suffix}`, {
    method: "POST",
    body: form,
    headers: { Accept: "application/json" },
  });
  return readJsonResult(res);
}

export async function updateDriveFile(
  apiBase: string,
  fileId: string,
  body: { name?: string; addParents?: string; removeParents?: string }
): Promise<JsonResult> {
  const res = await fetch(`${apiBase}/google/drive/files/${encodeURIComponent(fileId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  return readJsonResult(res);
}

export async function deleteDriveFile(
  apiBase: string,
  fileId: string
): Promise<JsonResult> {
  const res = await fetch(`${apiBase}/google/drive/files/${encodeURIComponent(fileId)}`, {
    method: "DELETE",
    headers: { Accept: "application/json" },
  });
  return readJsonResult(res);
}
