import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  deleteDriveFile,
  getDriveFile,
  listDriveFiles,
  updateDriveFile,
  uploadDriveFile,
} from "../features/googleDrive/api";

type Props = {
  apiBase: string;
  navigate: (to: string) => void;
};

function fmtDate(s: any) {
  const v = String(s || "").trim();
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString();
}

export function GoogleDrivePage(props: Props) {
  const { apiBase, navigate } = props;

  const [folderId, setFolderId] = useState("");
  const [q, setQ] = useState("");
  const [pageSize, setPageSize] = useState(50);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [files, setFiles] = useState<any[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string>("");

  const [selectedId, setSelectedId] = useState<string>("");
  const [selectedLoading, setSelectedLoading] = useState(false);
  const [selectedError, setSelectedError] = useState<string | null>(null);
  const [selected, setSelected] = useState<any>(null);

  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadFolderId, setUploadFolderId] = useState("");
  const [uploadMakePublic, setUploadMakePublic] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<any>(null);

  const [renameTo, setRenameTo] = useState("");
  const [addParents, setAddParents] = useState("");
  const [removeParents, setRemoveParents] = useState("");
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateResult, setUpdateResult] = useState<any>(null);

  const [deletingId, setDeletingId] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const effectiveUploadFolderId = useMemo(
    () => (uploadFolderId.trim() ? uploadFolderId.trim() : folderId.trim()),
    [uploadFolderId, folderId]
  );

  const load = useCallback(
    async (opts: { reset: boolean }) => {
      if (loading) return;
      setLoading(true);
      setLoadError(null);
      setDeleteError(null);

      try {
        const token = opts.reset ? "" : nextPageToken;
        const r = await listDriveFiles(apiBase, {
          folderId: folderId.trim() || undefined,
          q: q.trim() || undefined,
          // Treat the UI default pageSize=50 as "unspecified" unless user changes it.
          pageSize: pageSize !== 50 ? pageSize : undefined,
          pageToken: token || undefined,
        });

        if (!r.ok) {
          setLoadError(`GET failed (${r.status})`);
          if (opts.reset) {
            setFiles([]);
            setNextPageToken("");
          }
          return;
        }

        const nextFiles = Array.isArray(r.json?.files) ? r.json.files : [];
        const nextToken = String(r.json?.nextPageToken ?? "");
        setFiles((prev) => (opts.reset ? nextFiles : [...prev, ...nextFiles]));
        setNextPageToken(nextToken);

        if (opts.reset && !selectedId) {
          const firstId = String(nextFiles?.[0]?.id ?? "").trim();
          if (firstId) setSelectedId(firstId);
        }
      } catch (e: any) {
        setLoadError(e?.message || "load error");
        if (opts.reset) {
          setFiles([]);
          setNextPageToken("");
        }
      } finally {
        setLoading(false);
      }
    },
    [apiBase, folderId, q, pageSize, nextPageToken, loading, selectedId]
  );

  useEffect(() => {
    // Initial load (default folder)
    load({ reset: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase]);

  // Default selection is handled by `load()`.

  useEffect(() => {
    if (!selectedId) {
      setSelected(null);
      setSelectedError(null);
      setSelectedLoading(false);
      return;
    }

    let cancelled = false;
    setSelectedLoading(true);
    setSelectedError(null);
    setSelected(null);
    setRenameTo("");
    setAddParents("");
    setRemoveParents("");
    setUpdateError(null);
    setUpdateResult(null);

    getDriveFile(apiBase, selectedId)
      .then((r) => {
        if (cancelled) return;
        if (!r.ok || !r.json) {
          setSelectedError(`GET failed (${r.status})`);
          return;
        }
        setSelected(r.json);
      })
      .catch((e: any) => {
        if (cancelled) return;
        setSelectedError(e?.message || "load error");
      })
      .finally(() => {
        if (cancelled) return;
        setSelectedLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [apiBase, selectedId]);

  const onUpload = async () => {
    if (uploading) return;
    if (!uploadFile) return;
    setUploading(true);
    setUploadError(null);
    setUploadResult(null);
    try {
      const r = await uploadDriveFile(apiBase, uploadFile, {
        folderId: effectiveUploadFolderId || undefined,
        makePublic: uploadMakePublic,
      });
      if (!r.ok) {
        setUploadError(`POST failed (${r.status})`);
        return;
      }
      setUploadResult(r.json);
      setUploadFile(null);
      await load({ reset: true });
    } catch (e: any) {
      setUploadError(e?.message || "upload error");
    } finally {
      setUploading(false);
    }
  };

  const onUpdateSelected = async () => {
    const fileId = selectedId.trim();
    if (!fileId) return;
    if (updating) return;
    setUpdating(true);
    setUpdateError(null);
    setUpdateResult(null);
    try {
      const body: { name?: string; addParents?: string; removeParents?: string } = {};
      if (renameTo.trim()) body.name = renameTo.trim();
      if (addParents.trim()) body.addParents = addParents.trim();
      if (removeParents.trim()) body.removeParents = removeParents.trim();

      const r = await updateDriveFile(apiBase, fileId, body);
      if (!r.ok) {
        setUpdateError(`PATCH failed (${r.status})`);
        return;
      }
      setUpdateResult(r.json);
      setSelected(r.json);
      setRenameTo("");
      setAddParents("");
      setRemoveParents("");
      await load({ reset: true });
    } catch (e: any) {
      setUpdateError(e?.message || "update error");
    } finally {
      setUpdating(false);
    }
  };

  const onDelete = async (fileId: string) => {
    const id = fileId.trim();
    if (!id) return;
    if (deletingId) return;
    const ok = window.confirm(`Delete file?\n\n${id}`);
    if (!ok) return;
    setDeletingId(id);
    setDeleteError(null);
    try {
      const r = await deleteDriveFile(apiBase, id);
      if (!r.ok) {
        setDeleteError(`DELETE failed (${r.status})`);
        return;
      }
      if (selectedId === id) setSelectedId("");
      await load({ reset: true });
    } catch (e: any) {
      setDeleteError(e?.message || "delete error");
    } finally {
      setDeletingId("");
    }
  };

  return (
    <div className="page">
      <div className="title-row">
        <h1 className="h1">Google Drive</h1>
        <a
          className="link text-13"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate("/");
          }}
        >
          Home
        </a>
        <div className="ml-auto subtle text-13">apiBase: {apiBase}</div>
      </div>

      <div className="mt-12 card">
        <div className="section-title">List</div>
        <div className="grid-2 mt-8">
          <div className="label">folderId</div>
          <input
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
            placeholder="(optional) default from backend env"
            className="input"
          />

          <div className="label">q</div>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder='(optional) e.g. name contains "report"'
            className="input"
          />

          <div className="label">pageSize</div>
          <input
            value={String(pageSize)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (!Number.isFinite(n)) return;
              setPageSize(Math.max(1, Math.min(1000, Math.floor(n))));
            }}
            className="input"
            inputMode="numeric"
          />
        </div>

        <div className="mt-12 row">
          <button
            type="button"
            onClick={() => load({ reset: true })}
            className="btn-primary"
            disabled={loading}
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
          <button
            type="button"
            onClick={() => load({ reset: false })}
            className="btn"
            disabled={loading || !nextPageToken}
            title={!nextPageToken ? "No nextPageToken" : ""}
          >
            Load more
          </button>
          <div className="ml-auto subtle text-13">
            {files.length} file(s){nextPageToken ? " (more available)" : ""}
          </div>
        </div>

        {loadError ? <div className="mt-10 error text-13">Load error: {loadError}</div> : null}
        {deleteError ? <div className="mt-10 error text-13">Delete error: {deleteError}</div> : null}

        <div className="mt-12 stack-sm">
          {files.map((f) => {
            const id = String(f?.id ?? "");
            const name = String(f?.name ?? "");
            const mimeType = String(f?.mimeType ?? "");
            const webViewLink = String(f?.webViewLink ?? "");
            const modifiedTime = fmtDate(f?.modifiedTime);
            const active = !!selectedId && selectedId === id;
            const key = id || name || "unknown";
            return (
              <div key={key} className={`drive-row ${active ? "drive-row-active" : ""}`}>
                <div className="drive-name">
                  {webViewLink ? (
                    <a className="link" href={webViewLink} target="_blank" rel="noreferrer">
                      {name || "(no name)"}
                    </a>
                  ) : (
                    <span>{name || "(no name)"}</span>
                  )}
                  <div className="pill">
                    {id ? `id: ${id}` : ""}
                    {mimeType ? `  |  ${mimeType}` : ""}
                    {modifiedTime ? `  |  modified: ${modifiedTime}` : ""}
                  </div>
                </div>
                <div className="drive-actions">
                  <button type="button" className="btn" onClick={() => setSelectedId(id)} disabled={!id}>
                    Details
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onDelete(id)}
                    disabled={!id || !!deletingId}
                    title={deletingId ? "Busy" : ""}
                  >
                    {deletingId === id ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </div>
            );
          })}
          {!files.length && !loading ? <div className="subtle text-13">No files</div> : null}
        </div>
      </div>

      <div className="mt-16 card">
        <div className="section-title">Create (Upload)</div>
        <div className="grid-2 mt-8">
          <div className="label">file</div>
          <input
            type="file"
            onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
            className="input"
          />

          <div className="label">folderId</div>
          <input
            value={uploadFolderId}
            onChange={(e) => setUploadFolderId(e.target.value)}
            placeholder={folderId.trim() ? `(blank uses list folderId: ${folderId.trim()})` : "(blank uses list folderId / backend default)"}
            className="input"
          />

          <div className="label">makePublic</div>
          <select
            className="select"
            value={uploadMakePublic ? "true" : "false"}
            onChange={(e) => setUploadMakePublic(e.target.value === "true")}
          >
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
        </div>

        <div className="mt-12 row">
          <button type="button" className="btn-primary" onClick={onUpload} disabled={uploading || !uploadFile}>
            {uploading ? "Uploading..." : "Upload"}
          </button>
          {uploadError ? <div className="error text-13">Upload error: {uploadError}</div> : null}
          {uploadResult ? <div className="success text-13">Uploaded</div> : null}
        </div>

        {uploadResult ? (
          <details className="mt-10">
            <summary className="summary">Last upload response</summary>
            <pre className="pre">{JSON.stringify(uploadResult, null, 2)}</pre>
          </details>
        ) : null}
      </div>

      <div className="mt-16 card">
        <div className="section-title">Read / Update / Delete</div>
        <div className="mt-8 subtle text-13">
          selectedId: <code>{selectedId || "(none)"}</code>
        </div>

        {selectedLoading ? <div className="mt-10 subtle text-13">Loading details...</div> : null}
        {selectedError ? <div className="mt-10 error text-13">Details error: {selectedError}</div> : null}

        {selected ? (
          <>
            <div className="grid-2 mt-12">
              <div className="label">rename</div>
              <input
                value={renameTo}
                onChange={(e) => setRenameTo(e.target.value)}
                placeholder={String(selected?.name ?? "")}
                className="input"
              />

              <div className="label">addParents</div>
              <input
                value={addParents}
                onChange={(e) => setAddParents(e.target.value)}
                placeholder="folder id(s) (comma-separated not supported by backend)"
                className="input"
              />

              <div className="label">removeParents</div>
              <input
                value={removeParents}
                onChange={(e) => setRemoveParents(e.target.value)}
                placeholder="folder id(s) (comma-separated not supported by backend)"
                className="input"
              />
            </div>

            <div className="mt-12 row">
              <button
                type="button"
                className="btn-primary"
                onClick={onUpdateSelected}
                disabled={updating || (!renameTo.trim() && !addParents.trim() && !removeParents.trim())}
              >
                {updating ? "Updating..." : "Update"}
              </button>
              <button type="button" className="btn" onClick={() => onDelete(selectedId)} disabled={!selectedId || !!deletingId}>
                Delete selected
              </button>
              {updateError ? <div className="error text-13">Update error: {updateError}</div> : null}
              {updateResult ? <div className="success text-13">Updated</div> : null}
            </div>

            {updateResult ? (
              <details className="mt-10">
                <summary className="summary">Last update response</summary>
                <pre className="pre">{JSON.stringify(updateResult, null, 2)}</pre>
              </details>
            ) : null}

            <details className="mt-12">
              <summary className="summary">Raw file JSON</summary>
              <pre className="pre">{JSON.stringify(selected, null, 2)}</pre>
            </details>
          </>
        ) : (
          <div className="mt-10 subtle text-13">Pick a file from the list to view details.</div>
        )}
      </div>
    </div>
  );
}
