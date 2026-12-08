import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Eye, File, FileText, FileType, MessageSquareText, Search, Trash2, UploadCloud } from "lucide-react";
import api, { errorMessage } from "../utils/api";
import { formatBytes, formatDate } from "../utils/constants";
import { useSessions } from "../context/SessionsContext";
import PageHeader from "../components/PageHeader";
import { ConfirmDialog, EmptyState, ErrorBanner, Modal, Spinner, useToast } from "../components/ui";

const TYPE_ICON = { pdf: FileType, docx: FileText, txt: File };
const TYPE_COLOR = { pdf: "text-rose-300 bg-rose-500/10", docx: "text-sky-300 bg-sky-500/10", txt: "text-slate-300 bg-white/[0.06]" };
const ACCEPT = ".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export default function Documents() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { refreshDocuments } = useSessions();
  const [docs, setDocs] = useState([]);
  const [limits, setLimits] = useState({ max_mb: 10, max_documents: 25 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploads, setUploads] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState([]);
  const [confirm, setConfirm] = useState(null);
  const [preview, setPreview] = useState(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get("/documents");
      setDocs(res.data.documents);
      setLimits(res.data.limits);
      setError("");
    } catch (err) {
      setError(errorMessage(err, "Couldn't load documents."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const uploadFiles = async (files) => {
    for (const file of Array.from(files)) {
      const id = `${file.name}-${Date.now()}-${Math.random()}`;
      const ext = file.name.split(".").pop().toLowerCase();
      if (!["pdf", "docx", "txt"].includes(ext)) {
        toast(`${file.name}: only PDF, DOCX and TXT files are supported`, "error");
        continue;
      }
      if (file.size > limits.max_mb * 1024 * 1024) {
        toast(`${file.name} is larger than ${limits.max_mb} MB`, "error");
        continue;
      }
      setUploads((u) => [...u, { id, name: file.name, progress: 0, status: "uploading" }]);
      const form = new FormData();
      form.append("file", file);
      try {
        await api.post("/documents", form, {
          onUploadProgress: (e) => {
            const pct = e.total ? Math.round((e.loaded / e.total) * 100) : 50;
            setUploads((u) => u.map((x) => (x.id === id ? { ...x, progress: pct, status: pct >= 100 ? "processing" : "uploading" } : x)));
          },
        });
        setUploads((u) => u.map((x) => (x.id === id ? { ...x, status: "done", progress: 100 } : x)));
        toast(`${file.name} is ready to chat with`, "success");
        load();
        refreshDocuments();
        setTimeout(() => setUploads((u) => u.filter((x) => x.id !== id)), 2500);
      } catch (err) {
        setUploads((u) => u.map((x) => (x.id === id ? { ...x, status: "error", error: errorMessage(err, "Upload failed") } : x)));
      }
    }
  };

  const remove = async () => {
    const doc = confirm;
    try {
      await api.delete(`/documents/${doc._id}`);
      setDocs((d) => d.filter((x) => x._id !== doc._id));
      setSelected((s) => s.filter((x) => x !== doc._id));
      refreshDocuments();
      toast("Document deleted", "success");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setConfirm(null);
    }
  };

  const openPreview = async (doc) => {
    setPreview({ ...doc, loading: true });
    try {
      const res = await api.get(`/documents/${doc._id}`);
      setPreview(res.data.document);
    } catch (err) {
      setPreview(null);
      toast(errorMessage(err), "error");
    }
  };

  const search = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await api.post("/documents/search", { query, document_ids: selected });
      setResults(res.data.results);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSearching(false);
    }
  };

  const askSelected = (ids) => navigate(`/chat?docs=${ids.join(",")}`);
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        icon={FileText}
        title="Documents"
        subtitle="Upload files and ask questions grounded in their content, with page citations."
        actions={selected.length > 0 && (
          <button className="btn-primary" onClick={() => askSelected(selected)}>
            <MessageSquareText className="h-4 w-4" /> Ask {selected.length} selected
          </button>
        )}
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
          {/* Dropzone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); uploadFiles(e.dataTransfer.files); }}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-label="Upload documents"
            className={`group relative cursor-pointer overflow-hidden rounded-3xl border-2 border-dashed p-8 text-center transition md:p-12 ${dragging ? "border-violet-400 bg-violet-500/10" : "border-white/10 bg-ink-800/40 hover:border-violet-400/50 hover:bg-ink-800/70"}`}
          >
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_0%,rgba(139,124,246,.12),transparent)]" />
            <div className="relative mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-violet-500/20 to-sky-500/20 text-violet-200 transition group-hover:scale-105">
              <UploadCloud className="h-7 w-7" />
            </div>
            <p className="relative font-display text-lg font-semibold text-white">Drop files here or click to browse</p>
            <p className="relative mt-1 text-sm text-slate-400">PDF, DOCX or TXT · up to {limits.max_mb} MB each · {docs.length}/{limits.max_documents} used</p>
            <input ref={inputRef} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => { uploadFiles(e.target.files); e.target.value = ""; }} />
          </div>

          {uploads.length > 0 && (
            <div className="space-y-2">
              {uploads.map((u) => (
                <div key={u.id} className="card flex items-center gap-3 p-3 animate-fade-up">
                  {u.status === "done" ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : u.status === "error" ? <FileText className="h-5 w-5 text-red-400" /> : <Spinner className="h-5 w-5 text-violet-300" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-white">{u.name}</p>
                    {u.status === "error" ? (
                      <p className="text-xs text-red-300">{u.error}</p>
                    ) : (
                      <>
                        <p className="text-xs text-slate-500">{u.status === "processing" ? "Extracting text & creating embeddings…" : u.status === "done" ? "Ready" : `Uploading ${u.progress}%`}</p>
                        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                          <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-sky-400 transition-all" style={{ width: `${u.status === "processing" ? 100 : u.progress}%` }} />
                        </div>
                      </>
                    )}
                  </div>
                  {u.status === "error" && <button className="btn-ghost !py-1 text-xs" onClick={() => setUploads((x) => x.filter((y) => y.id !== u.id))}>Dismiss</button>}
                </div>
              ))}
            </div>
          )}

          <ErrorBanner onRetry={load}>{error}</ErrorBanner>

          {/* Library */}
          {loading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-32" />)}</div>
          ) : docs.length === 0 ? (
            <EmptyState icon={FileText} title="No documents yet">Upload a PDF, Word document or text file, then ask questions about it in chat. Answers cite the document and page.</EmptyState>
          ) : (
            <section>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Your library</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {docs.map((d) => {
                  const Icon = TYPE_ICON[d.file_type] || File;
                  const isSel = selected.includes(d._id);
                  return (
                    <div key={d._id} className={`card group flex flex-col p-4 transition hover:border-white/15 ${isSel ? "!border-violet-400/60 ring-1 ring-violet-400/30" : ""}`}>
                      <div className="flex items-start gap-3">
                        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${TYPE_COLOR[d.file_type]}`}><Icon className="h-5 w-5" /></div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-white" title={d.filename}>{d.filename}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {d.file_type.toUpperCase()} · {formatBytes(d.size_bytes)}{d.page_count ? ` · ${d.page_count} pages` : ""}
                          </p>
                        </div>
                        <input type="checkbox" checked={isSel} onChange={() => toggle(d._id)} className="mt-1 h-4 w-4 accent-violet-500" aria-label={`Select ${d.filename}`} />
                      </div>
                      <p className="mt-3 text-xs text-slate-500">{d.chunk_count} chunks indexed · {formatDate(d.created_at)}</p>
                      <div className="mt-4 flex items-center gap-1 border-t border-white/[0.06] pt-3">
                        <button onClick={() => askSelected([d._id])} className="btn-ghost !px-2.5 !py-1.5 text-xs text-violet-200"><MessageSquareText className="h-3.5 w-3.5" /> Ask</button>
                        <button onClick={() => openPreview(d)} className="btn-ghost !px-2.5 !py-1.5 text-xs"><Eye className="h-3.5 w-3.5" /> Preview</button>
                        <div className="flex-1" />
                        <button onClick={() => setConfirm(d)} className="icon-btn h-8 w-8 hover:text-red-300" aria-label={`Delete ${d.filename}`}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {docs.length > 0 && (
            <section className="card p-5">
              <h2 className="font-display text-base font-semibold text-white">Test retrieval</h2>
              <p className="mt-1 text-sm text-slate-400">See which passages ContextBot would use to answer a question{selected.length ? " (searching selected documents)" : ""}. No AI credits used.</p>
              <form onSubmit={search} className="mt-4 flex gap-2">
                <input value={query} onChange={(e) => setQuery(e.target.value)} className="input" placeholder="e.g. What does the warranty cover?" aria-label="Search query" />
                <button className="btn-secondary shrink-0" disabled={searching || !query.trim()}>{searching ? <Spinner /> : <Search className="h-4 w-4" />} Search</button>
              </form>
              {results && (
                <div className="mt-4 space-y-2">
                  {results.length === 0 && <p className="text-sm text-slate-500">No matching passages.</p>}
                  {results.map((r) => (
                    <div key={`${r.document_id}-${r.index}`} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                      <div className="mb-1 flex items-center gap-2 text-xs text-slate-400">
                        <span className="font-medium text-slate-200">{r.filename}</span>
                        {r.page && <span>· page {r.page}</span>}
                        <span className="ml-auto">relevance {(r.score * 100).toFixed(0)}%</span>
                      </div>
                      <p className="text-sm leading-relaxed text-slate-300">{r.snippet}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      <ConfirmDialog open={!!confirm} title="Delete document?" message={confirm ? `"${confirm.filename}" and its search index will be permanently deleted.` : ""} onConfirm={remove} onCancel={() => setConfirm(null)} />

      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.filename || "Preview"} width="max-w-2xl">
        {preview?.loading ? (
          <div className="flex justify-center py-10"><Spinner className="h-6 w-6" /></div>
        ) : (
          <pre className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap rounded-xl bg-ink-950 p-4 font-body text-sm leading-relaxed text-slate-300">{preview?.preview || "No preview available."}</pre>
        )}
      </Modal>
    </div>
  );
}
