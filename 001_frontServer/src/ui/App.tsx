import React, { useCallback, useEffect, useMemo, useState } from "react";
import { getHealth } from "../features/health/api";
import { getDefaultGoogleFormId } from "../features/googleForms/api";
import { GoogleFormEditorPage } from "./GoogleFormEditorPage";

function usePathname() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname) return;
    window.history.pushState(null, "", to);
    setPathname(to);
  }, []);

  return { pathname, navigate };
}

export function App() {
  const apiBase = useMemo(() => import.meta.env.VITE_API_BASE || "/api", []);
  const [health, setHealth] = useState<string>("(loading)");
  const { pathname, navigate } = usePathname();

  useEffect(() => {
    // When URL is /google/form/ treat it like /google/form/{id} with id="" and fetch default from backend (.env).
    if (!/^\/google\/form\/?$/.test(pathname)) return;
    let cancelled = false;

    getDefaultGoogleFormId(apiBase)
      .then((r) => {
        if (cancelled) return;
        const id = (r.formId || "").trim();
        if (!id) return;
        navigate(`/google/form/${encodeURIComponent(id)}`);
      })
      .catch(() => {
        // ignore
      });

    return () => {
      cancelled = true;
    };
  }, [apiBase, pathname, navigate]);

  useEffect(() => {
    getHealth(apiBase)
      .then((r) => setHealth(r.ok ? "ok" : "not ok"))
      .catch(() => setHealth("error"));
  }, [apiBase]);

  // Routes
  // - /google/form/:id (id may be empty for /google/form/)
  const googleFormMatch = pathname.match(/^\/google\/form\/([^/]*)\/?$/);
  if (googleFormMatch) {
    const formId = decodeURIComponent(googleFormMatch[1] || "");
    if (!formId) {
      return (
        <div className="page-sm">
          <div className="subtle text-13">Loading...</div>
        </div>
      );
    }
    return <GoogleFormEditorPage apiBase={apiBase} formId={formId} />;
  }

  return (
    <div className="page-sm">
      <h1 className="h1">FrontServer</h1>
      <div className="mt-8 subtle">health: {health}</div>
      <div className="mt-12">
        <div className="subtle text-13">Routes</div>
        <button
          type="button"
          onClick={() => navigate("/google/form/")}
          className="btn mt-6"
        >
          Open default form
        </button>
      </div>
    </div>
  );
}
