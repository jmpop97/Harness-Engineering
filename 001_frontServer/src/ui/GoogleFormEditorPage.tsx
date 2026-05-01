import React, { useEffect, useMemo, useState } from "react";
import { batchUpdateGoogleForm, getGoogleForm, uploadGoogleImage } from "../features/googleForms/api";

type Props = {
  apiBase: string;
  formId: string;
};

function shallowClone<T>(v: T): T {
  // This is only used for JSON payloads; structuredClone may not exist in older envs.
  return JSON.parse(JSON.stringify(v));
}

function normalizeEscapedNewlines(s: string) {
  // Some stored values come back with literal "\n" sequences instead of actual newlines.
  // Treat those as newlines in the editor.
  return s.replace(/\\n/g, "\n");
}

export function GoogleFormEditorPage(props: Props) {
  const { apiBase, formId } = props;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveResult, setSaveResult] = useState<any>(null);
  const [saveCooldownUntilMs, setSaveCooldownUntilMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [uploadingForItemId, setUploadingForItemId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [original, setOriginal] = useState<any>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftItemTitles, setDraftItemTitles] = useState<Record<string, string>>({});
  const [draftChoiceOptions, setDraftChoiceOptions] = useState<Record<string, string[]>>({});
  const [draftQuestionImages, setDraftQuestionImages] = useState<
    Record<string, { sourceUri: string; altText: string; alignment: string; width: string }>
  >({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    setSaveResult(null);

    getGoogleForm(apiBase, formId)
      .then((r) => {
        if (cancelled) return;
        if (!r.ok || !r.json) {
          setLoadError(`GET failed (${r.status})`);
          setOriginal(null);
          return;
        }

        setOriginal(r.json);
        setDraftTitle(normalizeEscapedNewlines(String(r.json?.info?.title || "")));
        setDraftDescription(normalizeEscapedNewlines(String(r.json?.info?.description || "")));

        const next: Record<string, string> = {};
        const nextOptions: Record<string, string[]> = {};
        const nextImages: Record<string, { sourceUri: string; altText: string; alignment: string; width: string }> = {};
        const items = Array.isArray(r.json?.items) ? r.json.items : [];
        for (const it of items) {
          if (!it) continue;
          const id = String(it.itemId ?? "");
          if (!id) continue;
          next[id] = normalizeEscapedNewlines(String(it.title ?? ""));

          const opts = it?.questionItem?.question?.choiceQuestion?.options;
          if (Array.isArray(opts)) {
            nextOptions[id] = opts.map((o: any) => String(o?.value ?? ""));
          }

          // Question-level image (QuestionItem.image). For update we use sourceUri (input-only).
          if (it?.questionItem) {
            const img = it?.questionItem?.image;
            const props = img?.properties;
            nextImages[id] = {
              sourceUri: "",
              altText: String(img?.altText ?? ""),
              alignment: String(props?.alignment ?? "LEFT"),
              width: String(props?.width ?? ""),
            };
          }
        }
        setDraftItemTitles(next);
        setDraftChoiceOptions(nextOptions);
        setDraftQuestionImages(nextImages);
      })
      .catch((e) => {
        if (cancelled) return;
        setLoadError(e?.message || "load error");
        setOriginal(null);
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [apiBase, formId]);

  const items = useMemo(() => (Array.isArray(original?.items) ? original.items : []), [original]);

  const cooldownRemainingMs = Math.max(0, saveCooldownUntilMs - nowMs);
  const inCooldown = cooldownRemainingMs > 0;
  const cooldownRemainingSec = Math.ceil(cooldownRemainingMs / 1000);

  useEffect(() => {
    if (!inCooldown) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [inCooldown]);

  const onSave = async () => {
    if (!original) return;
    const now = Date.now();
    if (saving) return;
    if (now < saveCooldownUntilMs) return;
    setSaveCooldownUntilMs(now + 5000);
    setNowMs(now);
    setSaving(true);
    setSaveError(null);
    setSaveResult(null);

    try {
      const requests: any[] = [];

      const origTitle = normalizeEscapedNewlines(String(original?.info?.title || ""));
      const origDesc = normalizeEscapedNewlines(String(original?.info?.description || ""));

      if (draftTitle !== origTitle || draftDescription !== origDesc) {
        const updateMaskParts: string[] = [];
        if (draftTitle !== origTitle) updateMaskParts.push("title");
        if (draftDescription !== origDesc) updateMaskParts.push("description");

        requests.push({
          updateFormInfo: {
            info: { title: draftTitle, description: draftDescription },
            updateMask: updateMaskParts.join(","),
          },
        });
      }

      // Item title edits (question titles).
      // We send the full item with a narrow updateMask so the API updates only changed fields.
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const itemId = String(it?.itemId ?? "");
        if (!itemId) continue;

        const updateMaskParts: string[] = [];
        const nextItem = shallowClone(it);

        const origItemTitle = normalizeEscapedNewlines(String(it?.title ?? ""));
        const nextItemTitle = String(draftItemTitles[itemId] ?? origItemTitle);
        if (nextItemTitle !== origItemTitle) {
          nextItem.title = nextItemTitle;
          updateMaskParts.push("title");
        }

        const hasChoice = !!it?.questionItem?.question?.choiceQuestion;
        const origOptsRaw = it?.questionItem?.question?.choiceQuestion?.options;
        const origOpts = Array.isArray(origOptsRaw) ? origOptsRaw.map((o: any) => String(o?.value ?? "")) : null;
        const nextOpts = draftChoiceOptions[itemId] ?? null;

        if (hasChoice && origOpts && nextOpts) {
          const cleaned = nextOpts.map((s) => String(s ?? "").trim()).filter((s) => s.length > 0);
          const origCleaned = origOpts.map((s) => String(s ?? "").trim()).filter((s) => s.length > 0);
          const changed = cleaned.length !== origCleaned.length || cleaned.some((v, idx) => v !== origCleaned[idx]);

          if (changed) {
            if (!nextItem.questionItem) nextItem.questionItem = {};
            if (!nextItem.questionItem.question) nextItem.questionItem.question = {};
            if (!nextItem.questionItem.question.choiceQuestion) nextItem.questionItem.question.choiceQuestion = {};
            nextItem.questionItem.question.choiceQuestion.options = cleaned.map((value) => ({ value }));
            updateMaskParts.push("questionItem.question.choiceQuestion.options");
          }
        }

        // Question-level image update/add.
        const imgDraft = draftQuestionImages[itemId];
        if (imgDraft && it?.questionItem) {
          const src = String(imgDraft.sourceUri ?? "").trim();
          const alt = String(imgDraft.altText ?? "");
          const alignment = String(imgDraft.alignment ?? "LEFT");
          const widthNum = Number(String(imgDraft.width ?? "").trim());

          const hasExistingImage = !!it?.questionItem?.image;
          const existingAlt = String(it?.questionItem?.image?.altText ?? "");
          const existingAlign = String(it?.questionItem?.image?.properties?.alignment ?? "");
          const existingWidth = Number(it?.questionItem?.image?.properties?.width ?? NaN);

          const wantsImage = src.length > 0 || hasExistingImage;
          const propsChanged =
            (alignment && alignment !== existingAlign) ||
            (Number.isFinite(widthNum) && widthNum !== existingWidth) ||
            alt !== existingAlt ||
            src.length > 0;

          if (wantsImage && propsChanged) {
            if (!nextItem.questionItem) nextItem.questionItem = {};
            nextItem.questionItem.image = {
              ...(nextItem.questionItem.image ?? {}),
              ...(src.length > 0 ? { sourceUri: src } : {}),
              altText: alt,
              properties: {
                ...(nextItem.questionItem.image?.properties ?? {}),
                alignment: alignment || undefined,
                ...(Number.isFinite(widthNum) ? { width: widthNum } : {}),
              },
            };

            const imageMaskParts: string[] = [];
            if (src.length > 0) imageMaskParts.push("questionItem.image.sourceUri");
            if (alt !== existingAlt) imageMaskParts.push("questionItem.image.altText");
            if (alignment && alignment !== existingAlign) imageMaskParts.push("questionItem.image.properties.alignment");
            if (Number.isFinite(widthNum) && widthNum !== existingWidth) imageMaskParts.push("questionItem.image.properties.width");
            updateMaskParts.push(...imageMaskParts);
          }
        }

        if (updateMaskParts.length === 0) continue;

        requests.push({
          updateItem: {
            item: nextItem,
            location: { index: i },
            updateMask: updateMaskParts.join(","),
          },
        });
      }

      if (requests.length === 0) {
        setSaveResult({ ok: true, note: "no changes" });
        return;
      }

      const r = await batchUpdateGoogleForm(apiBase, formId, { requests });
      if (!r.ok) {
        setSaveError(`batchUpdate failed (${r.status})`);
        setSaveResult(r.json ?? r.text);
        return;
      }

      setSaveResult(r.json ?? { ok: true });
      window.alert("Saved");

      // Reload to reflect latest server state.
      const latest = await getGoogleForm(apiBase, formId);
      if (latest.ok && latest.json) {
        setOriginal(latest.json);
      }
    } catch (e: any) {
      setSaveError(e?.message || "save error");
    } finally {
      setSaving(false);
    }
  };

  const onUploadImage = async (itemId: string, file: File) => {
    if (!itemId) return;
    setUploadError(null);
    setUploadingForItemId(itemId);
    try {
      const r = await uploadGoogleImage(apiBase, file);
      if (!r.ok) {
        setUploadError(`upload failed (${r.status})`);
        return;
      }
      const url = String(r.json?.url ?? "").trim();
      if (!url) {
        setUploadError("upload succeeded but no url returned");
        return;
      }
      setDraftQuestionImages((prev) => ({
        ...prev,
        [itemId]: {
          sourceUri: url,
          altText: prev[itemId]?.altText ?? "",
          alignment: prev[itemId]?.alignment ?? "LEFT",
          width: prev[itemId]?.width ?? "",
        },
      }));
    } catch (e: any) {
      setUploadError(e?.message || "upload error");
    } finally {
      setUploadingForItemId((cur) => (cur === itemId ? null : cur));
    }
  };

  return (
    <div className="page">
      <div className="title-row">
        <h1 className="h1">Google Form Editor</h1>
        <div className="muted text-13">id: {formId}</div>
        <a href="/" className="link ml-auto text-13">
          Home
        </a>
      </div>

      <div className="mt-8 subtle text-13">apiBase: {apiBase}</div>

      {loading ? (
        <div className="mt-12 muted">(loading...)</div>
      ) : loadError ? (
        <div className="mt-12 error">Load error: {loadError}</div>
      ) : !original ? (
        <div className="mt-12 error">No form data</div>
      ) : (
        <>
          <div className="grid-2">
            <div className="label">Title</div>
            <input
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              className="input"
            />

            <div className="label">Description</div>
            <textarea
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              rows={3}
              className="textarea"
            />
          </div>

          <div className="mt-18">
            <div className="section-title">Questions</div>
            <div className="mt-8 stack">
              {items.length === 0 ? (
                <div className="muted text-13">(no items)</div>
              ) : (
                items.map((it: any, idx: number) => {
                  const itemId = String(it?.itemId ?? "");
                  const cur = itemId ? String(draftItemTitles[itemId] ?? String(it?.title ?? "")) : String(it?.title ?? "");
                  const rows = Math.min(14, Math.max(2, cur.split("\n").length + 1));
                  const isChoice = !!it?.questionItem?.question?.choiceQuestion;
                  const choiceOptions = itemId ? draftChoiceOptions[itemId] : undefined;
                  return (
                    <div key={itemId || String(idx)} className="card">
                      <div className="title-row" style={{ alignItems: "baseline" }}>
                        <div className="pill">#{idx}</div>
                        <div className="pill">itemId: {itemId || "(none)"}</div>
                        <div className="pill">
                          type: {it?.questionItem ? "questionItem" : it?.textItem ? "textItem" : "item"}
                        </div>
                      </div>
                      <textarea
                        value={cur}
                        onChange={(e) => {
                          if (!itemId) return;
                          const v = e.target.value;
                          setDraftItemTitles((prev) => ({ ...prev, [itemId]: v }));
                        }}
                        disabled={!itemId}
                        rows={rows}
                        className={`textarea textarea-tight mt-8 ${itemId ? "" : "disabled"}`}
                      />

                      {isChoice && itemId ? (
                        <div className="mt-10">
                          <div className="text-12 subtle" style={{ fontWeight: 600 }}>
                            Options
                          </div>
                          <div className="mt-6 stack-sm">
                            {(choiceOptions ?? []).map((opt, optIdx) => (
                              <div key={`${itemId}-opt-${optIdx}`} className="row">
                                <input
                                  value={opt}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setDraftChoiceOptions((prev) => {
                                      const next = { ...prev };
                                      const arr = Array.isArray(next[itemId]) ? [...next[itemId]] : [];
                                      arr[optIdx] = v;
                                      next[itemId] = arr;
                                      return next;
                                    });
                                  }}
                                  className="input input-sm"
                                  style={{ flex: 1 }}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDraftChoiceOptions((prev) => {
                                      const next = { ...prev };
                                      const arr = Array.isArray(next[itemId]) ? [...next[itemId]] : [];
                                      arr.splice(optIdx, 1);
                                      next[itemId] = arr;
                                      return next;
                                    });
                                  }}
                                  className="btn text-12"
                                >
                                  Remove
                                </button>
                              </div>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setDraftChoiceOptions((prev) => {
                                const next = { ...prev };
                                const arr = Array.isArray(next[itemId]) ? [...next[itemId]] : [];
                                arr.push("");
                                next[itemId] = arr;
                                return next;
                              });
                            }}
                            className="btn text-12 mt-8"
                          >
                            Add option
                          </button>
                        </div>
                      ) : null}

                      {itemId && it?.questionItem ? (
                        <div className="mt-12">
                          <div className="text-12 subtle" style={{ fontWeight: 600 }}>
                            Image
                          </div>
                          <div className="mt-6 muted text-12">
                            current:{" "}
                            {it?.questionItem?.image?.contentUri ? (
                              <div>
                                <div className="mt-6">
                                  {/**
                                   * Note:
                                   * - `contentUri` is output-only (served by Google). Some googleusercontent URLs can 403
                                   *   when a Referer header is present, so we use `referrerPolicy="no-referrer"` to make
                                   *   the preview reliably display.
                                   */}
                                  <img
                                    src={String(it.questionItem.image.contentUri)}
                                    alt={String(it?.questionItem?.image?.altText ?? "question image")}
                                    loading="lazy"
                                    style={{
                                      display: "block",
                                      maxWidth: "100%",
                                      height: "auto",
                                      border: "1px solid var(--border)",
                                      borderRadius: 6,
                                      width: Number.isFinite(Number(it?.questionItem?.image?.properties?.width))
                                        ? `${Number(it?.questionItem?.image?.properties?.width)}px`
                                        : undefined,
                                      marginLeft:
                                        String(it?.questionItem?.image?.properties?.alignment ?? "LEFT") === "CENTER"
                                          ? "auto"
                                          : String(it?.questionItem?.image?.properties?.alignment ?? "LEFT") === "RIGHT"
                                            ? "auto"
                                            : undefined,
                                      marginRight:
                                        String(it?.questionItem?.image?.properties?.alignment ?? "LEFT") === "CENTER"
                                          ? "auto"
                                          : undefined,
                                    }}
                                  />
                                </div>
                                <div className="mt-6" style={{ wordBreak: "break-all" }}>
                                  {String(it.questionItem.image.contentUri)}
                                </div>
                              </div>
                            ) : (
                              "(none)"
                            )}
                          </div>

                          {/**
                           * Preview the draft source URL too (this is what the user actually edits).
                           * This lets you validate that the URL is publicly fetchable before saving.
                           */}
                          {String(draftQuestionImages[itemId]?.sourceUri ?? "").trim().length > 0 ? (
                            <div className="mt-10">
                              <div className="text-12 subtle" style={{ fontWeight: 600 }}>
                                preview (source URL)
                              </div>
                              <div className="mt-6">
                                <img
                                  src={String(draftQuestionImages[itemId]?.sourceUri ?? "").trim()}
                                  alt={String(draftQuestionImages[itemId]?.altText ?? "draft question image")}
                                  loading="lazy"
                                  style={{
                                    display: "block",
                                    maxWidth: "100%",
                                    height: "auto",
                                    border: "1px solid var(--border)",
                                    borderRadius: 6,
                                  }}
                                  onError={(e) => {
                                    // Avoid broken-image icon taking over the UI; just hide.
                                    (e.currentTarget as HTMLImageElement).style.display = "none";
                                  }}
                                />
                              </div>
                            </div>
                          ) : null}

                          <div className="mt-10">
                            <div className="text-12 subtle" style={{ fontWeight: 600 }}>
                              Upload
                            </div>
                            <div className="mt-6 row" style={{ gap: 10, alignItems: "center" }}>
                              <input
                                type="file"
                                accept="image/*"
                                disabled={saving || uploadingForItemId === itemId}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  // allow re-selecting the same file
                                  e.currentTarget.value = "";
                                  if (!f) return;
                                  onUploadImage(itemId, f);
                                }}
                                className="input input-sm"
                              />
                              {uploadingForItemId === itemId ? <div className="muted text-12">Uploading...</div> : null}
                            </div>
                            {uploadError && uploadingForItemId === null ? (
                              <div className="error text-12 mt-6">Upload error: {uploadError}</div>
                            ) : null}
                          </div>

                          <div className="mt-8 grid-2-tight">
                            <div className="label-12">Source URL (from upload)</div>
                            <div className="row" style={{ gap: 8, alignItems: "center" }}>
                              <input
                                value={draftQuestionImages[itemId]?.sourceUri ?? ""}
                                readOnly
                                placeholder="Upload an image to generate a URL"
                                className="input input-sm"
                                style={{ flex: 1 }}
                              />
                              <button
                                type="button"
                                className="btn text-12"
                                disabled={saving || uploadingForItemId === itemId}
                                onClick={() => {
                                  setDraftQuestionImages((prev) => ({
                                    ...prev,
                                    [itemId]: {
                                      sourceUri: "",
                                      altText: prev[itemId]?.altText ?? "",
                                      alignment: prev[itemId]?.alignment ?? "LEFT",
                                      width: prev[itemId]?.width ?? "",
                                    },
                                  }));
                                }}
                                title="Clear uploaded URL"
                              >
                                Clear
                              </button>
                            </div>

                            <div className="label-12">Alt text</div>
                            <input
                              value={draftQuestionImages[itemId]?.altText ?? ""}
                              onChange={(e) => {
                                const v = e.target.value;
                                setDraftQuestionImages((prev) => ({
                                  ...prev,
                                  [itemId]: {
                                    sourceUri: prev[itemId]?.sourceUri ?? "",
                                    altText: v,
                                    alignment: prev[itemId]?.alignment ?? "LEFT",
                                    width: prev[itemId]?.width ?? "",
                                  },
                                }));
                              }}
                              className="input input-sm"
                            />

                            <div className="label-12">Alignment</div>
                            <select
                              value={draftQuestionImages[itemId]?.alignment ?? "LEFT"}
                              onChange={(e) => {
                                const v = e.target.value;
                                setDraftQuestionImages((prev) => ({
                                  ...prev,
                                  [itemId]: {
                                    sourceUri: prev[itemId]?.sourceUri ?? "",
                                    altText: prev[itemId]?.altText ?? "",
                                    alignment: v,
                                    width: prev[itemId]?.width ?? "",
                                  },
                                }));
                              }}
                              className="select input-sm"
                            >
                              <option value="LEFT">LEFT</option>
                              <option value="CENTER">CENTER</option>
                              <option value="RIGHT">RIGHT</option>
                            </select>

                            <div className="label-12">Width</div>
                            <input
                              value={draftQuestionImages[itemId]?.width ?? ""}
                              onChange={(e) => {
                                const v = e.target.value;
                                setDraftQuestionImages((prev) => ({
                                  ...prev,
                                  [itemId]: {
                                    sourceUri: prev[itemId]?.sourceUri ?? "",
                                    altText: prev[itemId]?.altText ?? "",
                                    alignment: prev[itemId]?.alignment ?? "LEFT",
                                    width: v,
                                  },
                                }));
                              }}
                              placeholder="e.g. 740"
                              className="input input-sm"
                            />
                          </div>

                          <div className="mt-6 muted text-12">
                            Note: Forms API image updates use <code>sourceUri</code> (input-only). Some URLs (e.g. Google Drive share links) may fail
                            to fetch unless they are directly accessible.
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="mt-16 row">
            <button
              type="button"
              onClick={onSave}
              disabled={saving || inCooldown}
              className="btn-primary"
            >
              {saving ? "Saving..." : inCooldown ? `Save (${cooldownRemainingSec}s)` : "Save (batchUpdate)"}
            </button>
            {saveError ? <div className="error text-13">Save error: {saveError}</div> : null}
            {saveResult ? <div className="success text-13">Saved</div> : null}
          </div>

          {saveResult ? (
            <details className="mt-10">
              <summary className="summary">Last save response</summary>
              <pre className="pre">{JSON.stringify(saveResult, null, 2)}</pre>
            </details>
          ) : null}

          <details className="mt-12">
            <summary className="summary">Raw form JSON</summary>
            <pre className="pre">{JSON.stringify(original, null, 2)}</pre>
          </details>
        </>
      )}
    </div>
  );
}
