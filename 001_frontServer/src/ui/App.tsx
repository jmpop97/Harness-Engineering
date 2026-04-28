import React, { useEffect, useMemo, useState } from "react";
import { getHealth } from "../features/health/api";

export function App() {
  const apiBase = useMemo(() => import.meta.env.VITE_API_BASE || "/api", []);
  const [health, setHealth] = useState<string>("(loading)");

  useEffect(() => {
    getHealth(apiBase)
      .then((r) => setHealth(r.ok ? "ok" : "not ok"))
      .catch(() => setHealth("error"));
  }, [apiBase]);

  return (
    <div style={{ fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Arial", padding: 16, maxWidth: 720 }}>
      <h1 style={{ margin: 0, fontSize: 18 }}>FrontServer</h1>
      <div style={{ marginTop: 8, color: "#444" }}>health: {health}</div>
    </div>
  );
}
