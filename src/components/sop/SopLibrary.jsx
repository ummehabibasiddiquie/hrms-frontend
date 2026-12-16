import React, { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Download, FileText, Maximize2, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "react-hot-toast";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { getFriendlyErrorMessage } from "../../utils/errorMessages";
import {
  handleSopTocClick,
  markScrollableSopTables,
  openSopFullView,
  ORG_SOP_CSS,
  prepareOrgSopHtml,
  SOP_CSS,
} from "../common/TaskSopViewer";

const MAX_SOP_FILE_MB = 25;
const MAX_SOP_FILE_BYTES = MAX_SOP_FILE_MB * 1024 * 1024;

const emptyForm = { title: "", file: null };

export default function SopLibrary() {
  const { user } = useAuth();
  const userId = user?.user_id;
  const [topics, setTopics] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeTopicId, setActiveTopicId] = useState(null);
  const [topicForm, setTopicForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const sopArticleRef = useRef(null);

  const applyTopics = useCallback((next, preferredId) => {
    setTopics(next || []);
    setActiveTopicId((current) => {
      if (preferredId && next.some((topic) => topic.sop_topic_id === preferredId)) {
        return preferredId;
      }
      if (next.some((topic) => topic.sop_topic_id === current)) return current;
      return next[0]?.sop_topic_id ?? null;
    });
  }, []);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await api.post("/sop/list", { logged_in_user_id: userId });
      const data = res?.data?.data || {};
      setCanManage(Boolean(data.can_manage));
      applyTopics(data.topics || []);
    } catch (error) {
      toast.error(getFriendlyErrorMessage(error, "Could not load SOPs"));
    } finally {
      setLoading(false);
    }
  }, [userId, applyTopics]);

  useEffect(() => {
    load();
  }, [load]);

  const activeTopic = topics.find((topic) => topic.sop_topic_id === activeTopicId) || null;

  useEffect(() => {
    const id = window.requestAnimationFrame(() => markScrollableSopTables(sopArticleRef.current));
    return () => window.cancelAnimationFrame(id);
  }, [activeTopic?.html_body, activeTopicId]);

  const downloadTopicPdf = async (topic) => {
    if (!topic?.sop_topic_id) return;
    try {
      const res = await api.post(
        "/sop/export_pdf",
        {
          logged_in_user_id: userId,
          sop_topic_id: topic.sop_topic_id,
        },
        { responseType: "blob" }
      );
      const disposition = res.headers?.["content-disposition"] || "";
      const match = /filename\*?=(?:UTF-8''|")?([^\";]+)/i.exec(disposition);
      const fallback = String(topic.file_name || topic.title || "ORG_SOP")
        .replace(/\.(docx|doc|pdf)$/i, "");
      const name = match
        ? decodeURIComponent(match[1].replace(/"/g, "").trim())
        : `${fallback}.pdf`;
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      let message = "Could not download PDF file";
      try {
        const data = error?.response?.data;
        if (data instanceof Blob) {
          const text = await data.text();
          const parsed = JSON.parse(text);
          message = parsed?.message || message;
        } else if (typeof data?.message === "string") {
          message = data.message;
        }
      } catch {
        /* keep default */
      }
      toast.error(getFriendlyErrorMessage(error, message));
    }
  };

  const saveTopic = async (event) => {
    event.preventDefault();
    if (topicForm.file && Number(topicForm.file.size || 0) > MAX_SOP_FILE_BYTES) {
      toast.error(`SOP Word file is too large. Maximum allowed size is ${MAX_SOP_FILE_MB} MB.`);
      return;
    }
    if (!topicForm.sop_topic_id && !topicForm.file) {
      toast.error("Upload a Word document (.docx) or a PDF");
      return;
    }
    const pickedName = String(topicForm.file?.name || "").toLowerCase();
    if (topicForm.file && !pickedName.endsWith(".docx") && !pickedName.endsWith(".pdf")) {
      toast.error("Upload a Word document (.docx) or a PDF");
      return;
    }
    setSaving(true);
    try {
      const form = new FormData();
      form.append("logged_in_user_id", String(userId));
      if (topicForm.sop_topic_id) form.append("sop_topic_id", String(topicForm.sop_topic_id));
      form.append("title", topicForm.title);
      if (topicForm.file) form.append("file", topicForm.file);
      const res = await api.post("/sop/topic/save", form);
      const saved = res?.data?.data?.topics || [];
      const createdId = saved.reduce(
        (max, topic) => Math.max(max, Number(topic.sop_topic_id) || 0),
        0,
      );
      applyTopics(saved, topicForm.sop_topic_id || createdId || undefined);
      setTopicForm(null);
      toast.success("SOP saved");
    } catch (error) {
      toast.error(getFriendlyErrorMessage(error, "Could not save SOP"));
    } finally {
      setSaving(false);
    }
  };

  const removeTopic = async (topic) => {
    if (!window.confirm(`Remove the SOP “${topic.title}”?`)) return;
    try {
      const res = await api.post("/sop/topic/delete", {
        logged_in_user_id: userId,
        sop_topic_id: topic.sop_topic_id,
      });
      applyTopics(res?.data?.data?.topics || []);
      toast.success("SOP removed");
    } catch (error) {
      toast.error(getFriendlyErrorMessage(error, "Could not remove SOP"));
    }
  };

  const openFull = (topic) => {
    if (!topic?.html_body) {
      toast.error("Upload a Word document to view this SOP");
      return;
    }
    openSopFullView(
      { html_body: topic.html_body, original_file_name: topic.file_name, title: topic.title },
      { label: "ORG SOPs", org: true },
    );
  };

  return (
    <div className="space-y-4">
      <style>{SOP_CSS}{ORG_SOP_CSS}</style>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-blue-600" />
            ORG SOPs
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Company policies. Select a name to read it here. Saving publishes it immediately, with no approval and no email.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setTopicForm({ ...emptyForm })}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Plus className="w-4 h-4" />
            New ORG SOP
          </button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading SOPs…</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr] min-h-[560px]">
          <aside className="rounded-xl border border-slate-200 bg-white p-2 max-h-[calc(100vh-220px)] overflow-y-auto">
            {topics.length === 0 && (
              <p className="px-2 py-6 text-sm text-slate-500">No SOPs yet.</p>
            )}
            {topics.map((topic) => (
              <button
                key={topic.sop_topic_id}
                type="button"
                onClick={() => setActiveTopicId(topic.sop_topic_id)}
                className={`w-full rounded-lg px-3 py-2 text-left text-sm ${
                  topic.sop_topic_id === activeTopicId
                    ? "bg-blue-50 text-blue-700 font-medium"
                    : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span className="block truncate">{topic.title}</span>
                {!topic.html_body && (
                  <span className="text-xs text-amber-600">Word file needed</span>
                )}
              </button>
            ))}
          </aside>

          <section className="rounded-xl border border-slate-200 overflow-hidden min-h-[560px] max-h-[calc(100vh-220px)] flex flex-col bg-gradient-to-b from-indigo-50 to-slate-100">
            {!activeTopic && (
              <div className="flex-1 flex flex-col items-center justify-center text-center px-6 text-slate-500">
                <FileText className="w-8 h-8 mb-2 text-slate-300" />
                <p className="text-sm">
                  {canManage ? "Add an SOP, then upload its Word document." : "Nothing has been published yet."}
                </p>
              </div>
            )}
            {activeTopic && (
              <>
                <div className="shrink-0 flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-indigo-100 bg-white/90">
                  <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-700">ORG SOPs</p>
                    <p className="text-sm font-semibold text-slate-800 truncate">{activeTopic.title}</p>
                  </div>
                  {activeTopic.html_body && (
                    <button
                      type="button"
                      onClick={() => openFull(activeTopic)}
                      className="inline-flex items-center gap-1 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      Full view
                    </button>
                  )}
                  {(activeTopic.html_body || activeTopic.file_url) && (
                    <button
                      type="button"
                      onClick={() => downloadTopicPdf(activeTopic)}
                      className="inline-flex items-center gap-1 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  )}
                  {canManage && (
                    <>
                      <button
                        type="button"
                        onClick={() => setTopicForm({
                          sop_topic_id: activeTopic.sop_topic_id,
                          title: activeTopic.title,
                          file: null,
                        })}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => removeTopic(activeTopic)}
                        className="rounded-lg border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50"
                        aria-label="Remove SOP"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
                  {activeTopic.html_body ? (
                    <article
                      ref={sopArticleRef}
                      className="task-sop-html org-sop-html mx-auto max-w-5xl bg-white shadow-md border border-slate-200 rounded-2xl px-5 py-6 sm:px-8"
                      onClick={handleSopTocClick}
                      dangerouslySetInnerHTML={{ __html: prepareOrgSopHtml(activeTopic.html_body) }}
                    />
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-center px-6 text-slate-500">
                      <FileText className="w-8 h-8 mb-2 text-slate-300" />
                      <p className="text-sm">
                        {canManage
                          ? "Upload a Word document or a PDF. A PDF is saved here as a Word file and shown as formatted steps."
                          : "This SOP does not have a document yet."}
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {topicForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={saveTopic} className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-800">
              {topicForm.sop_topic_id ? "Edit ORG SOP" : "New ORG SOP"}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Upload a Word file (.docx) or a PDF. A PDF is converted to Word and that Word file is saved. Up to {MAX_SOP_FILE_MB} MB. It is published as soon as you save. No approval and no email.
            </p>
            <label className="mt-4 block text-sm text-slate-600">
              Title
              <input
                required
                value={topicForm.title}
                onChange={(event) => setTopicForm({ ...topicForm, title: event.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Leave and Attendance"
              />
            </label>
            <label className="mt-3 block text-sm text-slate-600">
              Word or PDF
              {topicForm.sop_topic_id ? " — leave empty to keep the current file" : ""}
              <span className="mt-1 flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-3 text-slate-500">
                <Upload className="w-4 h-4 shrink-0" />
                <input
                  required={!topicForm.sop_topic_id}
                  type="file"
                  accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={(event) => setTopicForm({ ...topicForm, file: event.target.files?.[0] || null })}
                  className="text-sm"
                />
              </span>
            </label>
            <a
              href="/templates/Task_SOP_Template.docx"
              download
              className="mt-2 inline-flex text-xs font-semibold text-blue-700 hover:underline"
            >
              Download SOP template
            </a>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setTopicForm(null)} className="rounded-lg px-3 py-2 text-sm text-slate-600">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-60">
                {saving ? "Saving…" : "Save SOP"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
