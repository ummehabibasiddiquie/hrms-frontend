import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, Download, Eye, FileText, History, MessageSquareText, RotateCcw, Trash2, Upload, X } from "lucide-react";
import { toast } from "react-hot-toast";
import api from "../../../../services/api";
import { getFriendlyErrorMessage } from "../../../../utils/errorMessages";
import { FeedbackHistoryModal, openSopFullView } from "../../../common/TaskSopViewer";
import { formatISTDateTimeParts, todayISTISO } from "../../../../utils/dateTimeIST";

/** Keep in sync with backend task_sop.MAX_SOP_FILE_MB */
const MAX_SOP_FILE_MB = 25;
const MAX_SOP_FILE_BYTES = MAX_SOP_FILE_MB * 1024 * 1024;
const SOP_FILE_TOO_LARGE_MSG =
  `SOP Word file is too large. Maximum allowed size is ${MAX_SOP_FILE_MB} MB. Compress or remove large screenshots and try again.`;

export default function TaskSopEditor({ taskId, userId, onSopChanged, onDone }) {
  const [sop, setSop] = useState(null);
  const [canManage, setCanManage] = useState(false);
  const [file, setFile] = useState(null);
  const [changeNote, setChangeNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState([]);
  const [currentVersion, setCurrentVersion] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [viewingHistoryId, setViewingHistoryId] = useState(null);
  const [restoringHistoryId, setRestoringHistoryId] = useState(null);
  const [feedback, setFeedback] = useState([]);
  const [taskInfo, setTaskInfo] = useState(null);
  const [feedbackDate, setFeedbackDate] = useState(() => todayISTISO());
  const [feedbackText, setFeedbackText] = useState("");
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [deletingFeedbackId, setDeletingFeedbackId] = useState(null);
  const inputRef = useRef(null);

  const loadHistory = async () => {
    if (!taskId || !userId) return;
    setHistoryLoading(true);
    try {
      const res = await api.post("/task_sop/history", {
        logged_in_user_id: userId,
        task_id: taskId,
      });
      setCurrentVersion(res.data?.data?.current || null);
      setHistory(res.data?.data?.history || []);
    } catch {
      setCurrentVersion(null);
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const load = async () => {
    if (!taskId || !userId) return;
    setLoading(true);
    try {
      const res = await api.post("/task_sop/get", {
        logged_in_user_id: userId,
        task_id: taskId,
      });
      const data = res.data?.data || {};
      setSop(data.sop || null);
      setFeedback(data.feedback || []);
      setTaskInfo(data.task_info || null);
      const manageable = Boolean(data.can_manage);
      setCanManage(manageable);
      setFile(null);
      setChangeNote(data.sop?.draft_change_note || "");
      if (manageable) {
        loadHistory();
      } else {
        setHistory([]);
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Could not load task SOP"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, userId]);

  const handleAddFeedback = async () => {
    const text = (feedbackText || "").trim();
    if (!text) {
      toast.error("Please enter the feedback or update text");
      return;
    }
    const chosenDate = feedbackDate || todayISTISO();
    if (chosenDate > todayISTISO()) {
      toast.error("Future dates are not allowed for updates and feedback");
      return;
    }
    setFeedbackSaving(true);
    try {
      const res = await api.post("/task_sop/feedback/add", {
        logged_in_user_id: userId,
        task_id: taskId,
        feedback_date: chosenDate,
        feedback_text: text,
      });
      setFeedback(res.data?.data?.feedback || []);
      setFeedbackText("");
      setFeedbackDate(todayISTISO());
      toast.success("Feedback added");
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Could not add feedback"));
    } finally {
      setFeedbackSaving(false);
    }
  };

  const handleDeleteFeedback = async (item) => {
    if (!item?.feedback_id) return;
    const ok = window.confirm(
      `Delete feedback from ${item.feedback_date_label || item.feedback_date}?`
    );
    if (!ok) return;
    setDeletingFeedbackId(item.feedback_id);
    try {
      const res = await api.post("/task_sop/feedback/delete", {
        logged_in_user_id: userId,
        feedback_id: item.feedback_id,
      });
      setFeedback(res.data?.data?.feedback || []);
      toast.success("Feedback removed");
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Could not delete feedback"));
    } finally {
      setDeletingFeedbackId(null);
    }
  };

  const handleFile = (event) => {
    const next = event.target.files?.[0];
    event.target.value = "";
    if (!next) return;
    if (!String(next.name || "").toLowerCase().endsWith(".docx")) {
      toast.error("Only a Word document (.docx) is allowed");
      return;
    }
    if (Number(next.size || 0) > MAX_SOP_FILE_BYTES) {
      toast.error(SOP_FILE_TOO_LARGE_MSG);
      return;
    }
    setFile(next);
  };

  const applySop = (next) => {
    setSop(next || null);
    setFile(null);
    setChangeNote(next?.draft_change_note || "");
  };

  const uploadDocxToCloudinary = async (docxFile) => {
    const signRes = await api.post("/task_sop/cloudinary_sign", {
      logged_in_user_id: userId,
      task_id: taskId,
    });
    const sign = signRes.data?.data || {};
    if (!sign.upload_url || !sign.signature) {
      throw new Error(signRes.data?.message || "Could not prepare Cloudinary upload");
    }
    const body = new FormData();
    body.append("file", docxFile);
    body.append("api_key", sign.api_key);
    body.append("timestamp", String(sign.timestamp));
    body.append("signature", sign.signature);
    body.append("folder", sign.folder);
    body.append("public_id", sign.public_id);
    body.append("overwrite", "1");
    const up = await fetch(sign.upload_url, { method: "POST", body });
    const upJson = await up.json().catch(() => ({}));
    if (!up.ok || !upJson.secure_url) {
      throw new Error(upJson.error?.message || "Cloudinary upload failed");
    }
    return {
      cloudinary_url: upJson.secure_url,
      file_name: sign.file_name || docxFile.name,
    };
  };

  const handleSaveDraft = async () => {
    if (!file && !sop?.has_draft) {
      toast.error("Upload a Word document (.docx) to save as draft");
      return;
    }
    if (!changeNote.trim()) {
      toast.error("Please enter what changed in this SOP version");
      return;
    }
    if (file && Number(file.size || 0) > MAX_SOP_FILE_BYTES) {
      toast.error(SOP_FILE_TOO_LARGE_MSG);
      return;
    }
    setSaving(true);
    try {
      let payload = {
        logged_in_user_id: userId,
        task_id: taskId,
        change_note: changeNote,
      };
      if (file) {
        // Direct to Cloudinary folder hrms/task_sop (same pattern as other HRMS files).
        // Avoids Vercel 413 when the Word file is larger than ~4.5 MB.
        const uploaded = await uploadDocxToCloudinary(file);
        payload = { ...payload, ...uploaded };
      }
      const res = await api.post("/task_sop/save", payload);
      applySop(res.data?.data?.sop);
      toast.success("Saved as draft. Not live until another checker approves.");
      onSopChanged?.(res.data?.data?.sop);
      onDone?.();
    } catch (err) {
      const status = Number(err?.response?.status || 0);
      const apiMsg = err?.response?.data?.message || err?.message;
      const raw = String(apiMsg || err?.response?.statusText || "").toLowerCase();
      if (
        status === 413 ||
        raw.includes("too large") ||
        raw.includes("content too large") ||
        raw.includes("entity too large")
      ) {
        toast.error(
          typeof apiMsg === "string" && apiMsg.trim() && !/^<!doctype|^<html/i.test(apiMsg)
            ? apiMsg
            : SOP_FILE_TOO_LARGE_MSG
        );
      } else {
        toast.error(getFriendlyErrorMessage(err) || String(apiMsg || "Could not save draft"));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async () => {
    if (!sop?.has_draft) return;
    setSaving(true);
    try {
      const res = await api.post("/task_sop/approve", {
        logged_in_user_id: userId,
        task_id: taskId,
      });
      applySop(res.data?.data?.sop);
      loadHistory();
      toast.success("SOP approved. Agents now see this version.");
      onSopChanged?.(res.data?.data?.sop);
      onDone?.();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err) || "Could not approve SOP");
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardDraft = async () => {
    if (!sop?.has_draft) return;
    setSaving(true);
    try {
      const res = await api.post("/task_sop/discard_draft", {
        logged_in_user_id: userId,
        task_id: taskId,
      });
      applySop(res.data?.data?.sop);
      toast.success("Draft discarded");
      onSopChanged?.(res.data?.data?.sop);
      onDone?.();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err) || "Could not discard draft");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!sop) return;
    const ok = window.confirm(
      "Remove the live SOP for this task? It will be archived in Version History and agents will no longer see it."
    );
    if (!ok) return;
    setSaving(true);
    try {
      await api.post("/task_sop/delete", {
        logged_in_user_id: userId,
        task_id: taskId,
      });
      applySop(null);
      loadHistory();
      toast.success("Task SOP removed");
      onSopChanged?.(null);
      onDone?.();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err) || "Could not remove task SOP");
    } finally {
      setSaving(false);
    }
  };

  const handleViewVersion = async (ver) => {
    if (!ver?.history_id) return;
    setViewingHistoryId(ver.history_id);
    try {
      const res = await api.post("/task_sop/history/get", {
        logged_in_user_id: userId,
        history_id: ver.history_id,
      });
      const full = res.data?.data?.version;
      if (!full?.html_body) {
        toast.error("No HTML preview for this version. Download the Word file instead.");
        return;
      }
      openSopFullView({
        ...full,
        title: `v${full.version_no} — ${full.original_file_name || full.title || "Task SOP"}`,
      });
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Could not open SOP version"));
    } finally {
      setViewingHistoryId(null);
    }
  };

  const handleRestoreVersion = async (ver) => {
    if (!ver?.history_id) return;
    const ok = window.confirm(
      `Restore v${ver.version_no} (${ver.original_file_name || "SOP"}) as a draft?\n\nAnother checker will need to approve it before agents see it.`
    );
    if (!ok) return;
    setRestoringHistoryId(ver.history_id);
    try {
      const res = await api.post("/task_sop/restore", {
        logged_in_user_id: userId,
        history_id: ver.history_id,
      });
      applySop(res.data?.data?.sop);
      toast.success(
        res.data?.message || `v${ver.version_no} restored as draft. Another checker must approve it.`
      );
      onSopChanged?.(res.data?.data?.sop);
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Could not restore SOP version"));
    } finally {
      setRestoringHistoryId(null);
    }
  };

  const formatVersionDate = (value) => {
    if (!value) return "";
    const parts = formatISTDateTimeParts(value);
    return parts.time ? `${parts.date} · ${parts.time}` : parts.date;
  };

  if (!taskId) return null;

  return (
    <div className="md:col-span-2 mt-1 space-y-3">
      {canManage && !loading && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 space-y-2.5 text-left">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-amber-900 inline-flex items-center gap-1.5">
              <MessageSquareText className="w-4 h-4 text-amber-700" />
              Updates &amp; Feedback
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={feedbackDate}
                max={todayISTISO()}
                onChange={(e) => setFeedbackDate(e.target.value)}
                className="text-xs border border-amber-300 bg-white rounded-md px-2 py-1 text-slate-700"
              />
              <button
                type="button"
                onClick={() => setFeedbackModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 transition-colors"
              >
                <MessageSquareText className="w-3.5 h-3.5 text-amber-700" />
                View all ({feedback.length})
              </button>
            </div>
          </div>
          <textarea
            value={feedbackText}
            onChange={(e) => setFeedbackText(e.target.value)}
            rows={3}
            className="w-full text-sm border border-amber-200 bg-white rounded-lg px-2.5 py-2"
            placeholder="Paste client feedback or update as-is (shown to agents in Updates & Feedback and at clock-in)..."
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleAddFeedback}
              disabled={feedbackSaving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 disabled:opacity-50"
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              {feedbackSaving ? "Adding…" : "Add feedback"}
            </button>
          </div>
        </div>
      )}

      <div className="border border-blue-100 rounded-lg p-3 bg-white">
      <h4 className="text-sm font-bold text-slate-700 mb-2 text-left">Task SOP (Word only)</h4>
      <p className="text-xs text-slate-500 mb-2 text-left">
        Upload saves a <strong>draft</strong> to Cloudinary (<code>hrms/task_sop</code>) as
        <code>Task_ProjCode_SOP_date.docx</code>. Another checker must approve it (uploader cannot).
        Word file max size: <strong>{MAX_SOP_FILE_MB} MB</strong>.
      </p>
      <div className="text-xs text-slate-600 mb-3 text-left rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 space-y-1">
        <p className="font-semibold text-slate-700">Write the Word file like this:</p>
        <ul className="list-disc pl-4 space-y-0.5">
          <li><strong>Title</strong> style for the SOP name</li>
          <li><strong>Heading 1</strong> for sections (Before you start, Steps, Checks)</li>
          <li><strong>Heading 2</strong> for each step name</li>
          <li>Numbered list for the actions inside a step</li>
          <li>Paste the screenshot <em>under</em> the step it belongs to</li>
          <li>Start a line with <strong>Note:</strong>, <strong>Tip:</strong> or <strong>Warning:</strong> for callouts</li>
        </ul>
        <a
          href="/templates/Task_SOP_Template.docx"
          download
          className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline mt-1"
        >
          Download SOP template
        </a>
      </div>
      {loading ? (
        <p className="text-xs text-slate-500">Loading SOP…</p>
      ) : (
        <div className="space-y-3">
          {sop?.has_draft && !sop?.has_approved && (
            <div className="rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2 text-left">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-800">SOP-waiting for approval</p>
            </div>
          )}
          {sop?.has_approved && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <FileText className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="text-xs text-slate-700 truncate min-w-0 flex-1">
                Live (approved): {sop.original_file_name || "Current SOP"}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (!sop.html_body) {
                    toast.error("No HTML preview for this SOP yet. Download the Word file instead.");
                    return;
                  }
                  openSopFullView(sop);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-white"
              >
                <Eye className="w-3.5 h-3.5" />
                View
              </button>
              {sop.original_file_url ? (
                <a
                  href={sop.original_file_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={sop.original_file_name || "task-sop.docx"}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
              ) : null}
            </div>
          )}

          {sop?.has_draft && (
            <div className="rounded-lg border-2 border-dashed border-amber-400 bg-amber-50 px-3 py-2 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-amber-800">Draft — not live</p>
              <div className="flex flex-wrap items-center gap-2">
                <FileText className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="text-xs text-amber-950 truncate min-w-0 flex-1">
                  {sop.draft_file_name || "Pending SOP"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (!sop.draft_html_body) {
                      toast.error("No HTML preview for this draft yet.");
                      return;
                    }
                    openSopFullView(sop, { draft: true });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded-md"
                >
                  <Eye className="w-3.5 h-3.5" />
                  View draft
                </button>
                {sop.draft_file_url ? (
                  <a
                    href={sop.draft_file_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={sop.draft_file_name || "task-sop-draft.docx"}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded-md"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                ) : null}
              </div>
              {canManage && (
                <div className="flex flex-wrap justify-end gap-2 items-center">
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    disabled={saving}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-sm text-amber-900 border border-amber-300 rounded-lg bg-white hover:bg-amber-100"
                  >
                    Discard draft
                  </button>
                  {sop.can_approve ? (
                    <button
                      type="button"
                      onClick={handleApprove}
                      disabled={saving}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" />
                      Approve SOP
                    </button>
                  ) : (
                    <p className="text-xs text-amber-800">
                      You added this draft. Another checker must approve it.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1 text-left">Word document (.docx)</label>
            {file && (
              <div className="flex items-center gap-2 text-xs text-blue-700 mb-1">
                <span className="truncate">{file.name}</span>
                <button type="button" onClick={() => setFile(null)} disabled={saving}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {canManage && (
              <>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={handleFile}
                />
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm hover:bg-slate-50"
                >
                  <Upload className="w-4 h-4" />
                  {sop?.has_draft || sop?.has_approved ? "Upload new draft .docx" : "Upload .docx"}
                </button>
                <label className="block text-xs font-semibold text-slate-500 mt-2 mb-1 text-left">
                  What changed <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  rows={2}
                  maxLength={500}
                  required
                  className="w-full text-sm border border-slate-200 rounded-lg px-2 py-1.5"
                  placeholder="Required: describe what changed in this version (e.g. Initial SOP, updated step 4)..."
                />
              </>
            )}
          </div>
          {canManage && (
            <div className="flex justify-end gap-2">
              {sop?.has_approved && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={saving}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-sm text-red-700 border border-red-200 rounded-lg hover:bg-red-50"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete live SOP
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={saving}
                className="inline-flex items-center gap-1 px-4 py-1.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                <FileText className="w-4 h-4" />
                {saving ? "Saving…" : "Save as draft"}
              </button>
            </div>
          )}

          {canManage && (
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setHistoryOpen(true);
                  loadHistory();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-blue-300 hover:text-blue-700 transition-colors"
              >
                <History className="w-3.5 h-3.5 text-slate-500" />
                Version history ({historyLoading ? "…" : history.length + (currentVersion ? 1 : 0)})
              </button>
            </div>
          )}
        </div>
      )}

      {canManage && historyOpen && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50/80">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
                  <History className="w-4 h-4 text-blue-600" />
                </div>
                <div className="min-w-0 text-left">
                  <h4 className="text-sm font-bold text-slate-800 truncate">
                    SOP Version History
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {historyLoading
                      ? "Loading versions…"
                      : `${history.length + (currentVersion ? 1 : 0)} version${
                          history.length + (currentVersion ? 1 : 0) === 1 ? "" : "s"
                        }`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
                aria-label="Close version history"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-2.5">
              {historyLoading ? (
                <p className="text-xs text-slate-500 py-8 text-center">Loading version history…</p>
              ) : !currentVersion && history.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No approved SOP versions yet. Approved SOPs and previous versions appear here automatically.
                </p>
              ) : (
                <>
                  {currentVersion && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-left space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-bold">
                          v{currentVersion.version_no} · Current
                        </span>
                        <span className="text-xs font-semibold text-slate-800 truncate min-w-0 flex-1">
                          {currentVersion.original_file_name || currentVersion.title || `Version ${currentVersion.version_no}`}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (!sop?.html_body) {
                                toast.error("No HTML preview for this SOP yet. Download the Word file instead.");
                                return;
                              }
                              openSopFullView(sop);
                            }}
                            disabled={!currentVersion.has_html}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View
                          </button>
                          {currentVersion.original_file_url ? (
                            <a
                              href={currentVersion.original_file_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              download={currentVersion.original_file_name || `task-sop-v${currentVersion.version_no}.docx`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Download
                            </a>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                        {(currentVersion.added_at || currentVersion.added_by_name) && (
                          <span>
                            Added {currentVersion.added_at ? formatVersionDate(currentVersion.added_at) : ""}
                            {currentVersion.added_by_name ? ` by ${currentVersion.added_by_name}` : ""}
                          </span>
                        )}
                        {currentVersion.approved_at && (
                          <span>
                            Approved {formatVersionDate(currentVersion.approved_at)}
                            {currentVersion.approved_by_name ? ` by ${currentVersion.approved_by_name}` : ""}
                          </span>
                        )}
                      </div>
                      {currentVersion.change_note && (
                        <p className="text-xs text-slate-700 italic">“{currentVersion.change_note}”</p>
                      )}
                    </div>
                  )}
                  {history.map((ver) => (
                    <div
                      key={ver.history_id}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-200 text-slate-800 text-[11px] font-bold">
                          v{ver.version_no}
                        </span>
                        <span className="text-xs font-semibold text-slate-800 truncate min-w-0 flex-1">
                          {ver.original_file_name || ver.title || `Version ${ver.version_no}`}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleViewVersion(ver)}
                            disabled={viewingHistoryId === ver.history_id || !ver.has_html}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40"
                            title={ver.has_html ? "Preview this version" : "No HTML preview available"}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {viewingHistoryId === ver.history_id ? "…" : "View"}
                          </button>
                          {ver.original_file_url ? (
                            <a
                              href={ver.original_file_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              download={ver.original_file_name || `task-sop-v${ver.version_no}.docx`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Download
                            </a>
                          ) : null}
                          <button
                            type="button"
                            onClick={async () => {
                              await handleRestoreVersion(ver);
                              setHistoryOpen(false);
                            }}
                            disabled={saving || restoringHistoryId === ver.history_id}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-md hover:bg-amber-100 disabled:opacity-40"
                            title="Restore this version as a draft for approval"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {restoringHistoryId === ver.history_id ? "…" : "Restore"}
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                        {(ver.added_at || ver.added_by_name) && (
                          <span>
                            Added {ver.added_at ? formatVersionDate(ver.added_at) : ""}
                            {ver.added_by_name ? ` by ${ver.added_by_name}` : ""}
                          </span>
                        )}
                        {ver.approved_at && (
                          <span>
                            Approved {formatVersionDate(ver.approved_at)}
                            {ver.approved_by_name ? ` by ${ver.approved_by_name}` : ""}
                          </span>
                        )}
                        {ver.archived_at && (
                          <span>Archived {formatVersionDate(ver.archived_at)}</span>
                        )}
                      </div>
                      {ver.change_note && (
                        <p className="text-xs text-slate-600 italic">“{ver.change_note}”</p>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>

            <div className="flex justify-end px-5 py-3 border-t border-slate-200 bg-slate-50/80">
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      <FeedbackHistoryModal
        open={feedbackModalOpen}
        onClose={() => setFeedbackModalOpen(false)}
        feedback={feedback}
        projectName={taskInfo?.project_name}
        taskName={taskInfo?.task_name}
        onDelete={handleDeleteFeedback}
        deletingId={deletingFeedbackId}
      />
      </div>
    </div>
  );
}
