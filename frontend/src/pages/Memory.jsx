import React, { useEffect, useMemo, useState } from "react";
import { Brain, Check, Pencil, Plus, Star, Trash2, X } from "lucide-react";
import api, { errorMessage } from "../utils/api";
import { formatDate } from "../utils/constants";
import PageHeader from "../components/PageHeader";
import { ConfirmDialog, EmptyState, ErrorBanner, Spinner, useToast } from "../components/ui";

const CATEGORY_STYLE = {
  personal: "bg-sky-500/10 text-sky-300",
  preference: "bg-fuchsia-500/10 text-fuchsia-300",
  goal: "bg-amber-500/10 text-amber-300",
  project: "bg-emerald-500/10 text-emerald-300",
  skill: "bg-violet-500/10 text-violet-300",
  other: "bg-white/[0.06] text-slate-300",
};

function Importance({ value, onChange }) {
  return (
    <div className="flex" role="radiogroup" aria-label="Importance">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange?.(n)} disabled={!onChange} className="p-0.5 disabled:cursor-default" aria-label={`Importance ${n}`}>
          <Star className={`h-3.5 w-3.5 ${n <= value ? "fill-amber-300 text-amber-300" : "text-slate-600"}`} />
        </button>
      ))}
    </div>
  );
}

export default function Memory() {
  const { toast } = useToast();
  const [memories, setMemories] = useState([]);
  const [categories, setCategories] = useState([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [draft, setDraft] = useState({ content: "", category: "preference", importance: 4 });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirm, setConfirm] = useState(null);

  const load = async () => {
    try {
      const res = await api.get("/memories");
      setMemories(res.data.memories);
      setCategories(res.data.categories);
      setEnabled(res.data.enabled);
      setError("");
    } catch (err) {
      setError(errorMessage(err, "Couldn't load memories."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const shown = useMemo(() => (filter === "all" ? memories : memories.filter((m) => m.category === filter)), [memories, filter]);

  const toggleEnabled = async () => {
    try {
      const res = await api.put("/memories/settings", { enabled: !enabled });
      setEnabled(res.data.enabled);
      toast(res.data.enabled ? "Memory turned on" : "Memory turned off — nothing new will be remembered", "info");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const add = async (e) => {
    e.preventDefault();
    if (!draft.content.trim()) return;
    setAdding(true);
    try {
      await api.post("/memories", draft);
      setDraft({ ...draft, content: "" });
      toast("Memory saved", "success");
      load();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setAdding(false);
    }
  };

  const saveEdit = async () => {
    try {
      const res = await api.put(`/memories/${editing._id}`, { content: editing.content, category: editing.category, importance: editing.importance });
      setMemories((list) => list.map((m) => (m._id === editing._id ? res.data.memory : m)));
      setEditing(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const remove = async () => {
    try {
      if (confirm === "all") {
        await api.delete("/memories");
        setMemories([]);
        toast("All memories cleared", "success");
      } else {
        await api.delete(`/memories/${confirm._id}`);
        setMemories((list) => list.filter((m) => m._id !== confirm._id));
      }
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setConfirm(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        icon={Brain}
        title="Memory"
        subtitle="Durable facts ContextBot remembers about you across conversations. Only you can see them."
        actions={
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-300">
            <span className="hidden sm:inline">{enabled ? "On" : "Off"}</span>
            <button role="switch" aria-checked={enabled} aria-label="Memory enabled" onClick={toggleEnabled} className={`relative h-6 w-11 rounded-full transition ${enabled ? "bg-violet-500" : "bg-white/10"}`}>
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${enabled ? "left-[22px]" : "left-0.5"}`} />
            </button>
          </label>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
          {!enabled && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              Memory is off. Existing memories are kept but not used, and nothing new is saved.
            </div>
          )}

          <form onSubmit={add} className="card p-4 md:p-5">
            <label className="label" htmlFor="new-memory">Add a memory</label>
            <div className="flex flex-col gap-2 md:flex-row">
              <input id="new-memory" className="input" maxLength={300} placeholder="e.g. I prefer short answers with code examples" value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
              <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className="input md:w-40" aria-label="Category">
                {(categories.length ? categories : ["preference"]).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <button className="btn-primary shrink-0" disabled={adding || !draft.content.trim()}>{adding ? <Spinner /> : <Plus className="h-4 w-4" />} Add</button>
            </div>
          </form>

          <ErrorBanner onRetry={load}>{error}</ErrorBanner>

          <div className="flex flex-wrap items-center gap-2">
            {["all", ...categories].map((c) => (
              <button key={c} onClick={() => setFilter(c)} className={`rounded-full px-3 py-1 text-xs capitalize transition ${filter === c ? "bg-white/[0.12] text-white" : "text-slate-400 hover:bg-white/[0.05]"}`}>
                {c} {c === "all" ? `(${memories.length})` : `(${memories.filter((m) => m.category === c).length})`}
              </button>
            ))}
            <div className="flex-1" />
            {memories.length > 0 && <button onClick={() => setConfirm("all")} className="btn-ghost !py-1.5 text-xs hover:text-red-300"><Trash2 className="h-3.5 w-3.5" /> Clear all</button>}
          </div>

          {loading ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-16" />)}</div>
          ) : shown.length === 0 ? (
            <EmptyState icon={Brain} title={memories.length ? "Nothing in this category" : "No memories yet"}>
              As you chat, ContextBot saves useful facts — like your goals, preferences and projects — so future conversations feel continuous.
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {shown.map((m) => (
                <li key={m._id} className="card group p-4 animate-fade-in">
                  {editing?._id === m._id ? (
                    <div className="space-y-3">
                      <input className="input" value={editing.content} maxLength={300} onChange={(e) => setEditing({ ...editing, content: e.target.value })} aria-label="Edit memory" autoFocus />
                      <div className="flex flex-wrap items-center gap-3">
                        <select value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} className="input !w-40 !py-2" aria-label="Category">
                          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <Importance value={editing.importance} onChange={(n) => setEditing({ ...editing, importance: n })} />
                        <div className="flex-1" />
                        <button className="btn-secondary !py-2" onClick={() => setEditing(null)}><X className="h-4 w-4" /> Cancel</button>
                        <button className="btn-primary !py-2" onClick={saveEdit} disabled={!editing.content.trim()}><Check className="h-4 w-4" /> Save</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-100">{m.content}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span className={`rounded-full px-2 py-0.5 capitalize ${CATEGORY_STYLE[m.category] || CATEGORY_STYLE.other}`}>{m.category}</span>
                          <Importance value={m.importance} />
                          <span>{m.source === "manual" ? "Added by you" : "Learned from chat"}</span>
                          <span>· {formatDate(m.updated_at)}</span>
                          {m.use_count > 0 && <span>· used {m.use_count}×</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 opacity-100 transition md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                        <button onClick={() => setEditing({ ...m })} className="icon-btn h-8 w-8" aria-label="Edit memory"><Pencil className="h-3.5 w-3.5" /></button>
                        <button onClick={() => setConfirm(m)} className="icon-btn h-8 w-8 hover:text-red-300" aria-label="Delete memory"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={!!confirm}
        title={confirm === "all" ? "Clear all memories?" : "Delete memory?"}
        message={confirm === "all" ? "Every stored memory will be permanently deleted." : "This memory will be permanently deleted."}
        confirmLabel={confirm === "all" ? "Clear all" : "Delete"}
        onConfirm={remove}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
