export async function getGoogleForm(apiBase: string, formId: string) {
  const res = await fetch(`${apiBase}/google/forms/${encodeURIComponent(formId)}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // ignore
  }

  return { ok: res.ok, status: res.status, json, text };
}

export async function getDefaultGoogleFormId(apiBase: string) {
  const res = await fetch(`${apiBase}/google/forms`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // ignore
  }

  const formId = String(json?.formId ?? "");
  return { ok: res.ok, status: res.status, formId, json, text };
}

export async function batchUpdateGoogleForm(apiBase: string, formId: string, body: any) {
  const res = await fetch(`${apiBase}/google/forms/${encodeURIComponent(formId)}:batchUpdate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // ignore
  }

  return { ok: res.ok, status: res.status, json, text };
}

export async function uploadGoogleImage(apiBase: string, file: File) {
  const form = new FormData();
  form.append("file", file);

  const res = await fetch(`${apiBase}/google/images:upload`, {
    method: "POST",
    body: form,
    headers: { Accept: "application/json" },
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // ignore
  }

  return { ok: res.ok, status: res.status, json, text };
}
