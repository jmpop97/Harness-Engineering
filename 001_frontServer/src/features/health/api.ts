export async function getHealth(apiBase: string): Promise<{ ok: boolean }> {
  const res = await fetch(`${apiBase}/health/check`);
  if (!res.ok) throw new Error("health failed");
  return res.json();
}
