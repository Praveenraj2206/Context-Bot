import React, { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { BarChart3, Brain, Check, FileText, LogOut, MessageSquarePlus, Pencil, Search, Trash2, X } from "lucide-react";
import api, { errorMessage } from "../utils/api";
import { formatDate, getContext } from "../utils/constants";
import { useAuth } from "../context/AuthContext";
import { useSessions } from "../context/SessionsContext";
import { ConfirmDialog, Logo, useToast } from "./ui";

function groupByDate(sessions) {
  const groups = { Today: [], Yesterday: [], "Previous 7 days": [], Older: [] };
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  for (const s of sessions) {
    const t = new Date(s.updated_at).getTime();
    if (t >= startToday) groups.Today.push(s);
    else if (t >= startToday - 86400000) groups.Yesterday.push(s);
    else if (t >= startToday - 7 * 86400000) groups["Previous 7 days"].push(s);
    else groups.Older.push(s);
  }
  return Object.entries(groups).filter(([, list]) => list.length);
}

function SessionRow({ session, active, onOpen, onDeleted }) {
  const { updateSession } = useSessions();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(session.title);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const ctx = getContext(session.context);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const save = async () => {
    const value = title.trim();
    if (!value || value === session.title) {
      setEditing(false);
      setTitle(session.title);
      return;
    }
    try {
      await api.put(`/sessions/${session._id}/rename`, { title: value });
      updateSession(session._id, { title: value, title_source: "user" });
      setEditing(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/sessions/${session._id}`);
      toast("Conversation deleted", "success");
      onDeleted(session._id);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1 rounded-xl bg-white/[0.06] px-2 py-1.5">
        <input
          ref={inputRef}
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") { setEditing(false); setTitle(session.title); }
          }}
          aria-label="Conversation title"
          className="min-w-0 flex-1 rounded-md bg-ink-900 px-2 py-1 text-sm text-white outline-none ring-1 ring-violet-400/50"
        />
        <button onClick={save} className="icon-btn h-7 w-7 text-emerald-300" aria-label="Save title"><Check className="h-3.5 w-3.5" /></button>
        <button onClick={() => { setEditing(false); setTitle(session.title); }} className="icon-btn h-7 w-7" aria-label="Cancel rename"><X className="h-3.5 w-3.5" /></button>
      </div>
    );
  }

  return (
    <>
      <div
        className={`group relative flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 transition ${active ? "bg-white/[0.08] text-white" : "text-slate-300 hover:bg-white/[0.04]"}`}
        onClick={() => onOpen(session._id)}
        onKeyDown={(e) => e.key === "Enter" && onOpen(session._id)}
        role="button"
        tabIndex={0}
        aria-current={active ? "page" : undefined}
      >
        {active && <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full" style={{ background: ctx.accent }} />}
        <span className="text-sm" aria-hidden="true">{ctx.emoji}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm">{session.title}</p>
          <p className="text-[10px] text-slate-500">{formatDate(session.updated_at)}</p>
        </div>
        <div className="flex shrink-0 opacity-100 transition md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100" onClick={(e) => e.stopPropagation()}>
          <button onClick={() => setEditing(true)} className="icon-btn h-7 w-7" title="Rename" aria-label={`Rename ${session.title}`}><Pencil className="h-3.5 w-3.5" /></button>
          <button onClick={() => setConfirm(true)} className="icon-btn h-7 w-7 hover:text-red-300" title="Delete" aria-label={`Delete ${session.title}`}><Trash2 className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Delete conversation?"
        message={`"${session.title}" and its summary and insights will be permanently deleted.`}
        onConfirm={remove}
        onCancel={() => setConfirm(false)}
        busy={busy}
      />
    </>
  );
}

export default function Sidebar({ onNavigate }) {
  const { sessions, loading, error, refresh, setSessions } = useSessions();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { sessionId } = useParams();
  const [query, setQuery] = useState("");
  const username = localStorage.getItem("username") || "You";

  const filtered = useMemo(
    () => sessions.filter((s) => s.title?.toLowerCase().includes(query.trim().toLowerCase())),
    [sessions, query]
  );

  const go = (path) => {
    navigate(path);
    onNavigate?.();
  };

  const onDeleted = (id) => {
    setSessions((list) => list.filter((s) => s._id !== id));
    if (id === sessionId) navigate("/chat");
  };

  const navClass = ({ isActive }) =>
    `flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${isActive ? "bg-white/[0.08] text-white" : "text-slate-400 hover:bg-white/[0.04] hover:text-white"}`;

  return (
    <aside className="flex h-full w-full flex-col border-r border-white/[0.06] bg-ink-850/95 backdrop-blur-xl">
      <div className="flex items-center justify-between px-4 pb-3 pt-4">
        <button onClick={() => go("/")} aria-label="ContextBot home"><Logo size={30} /></button>
      </div>

      <div className="px-3">
        <button onClick={() => go("/chat")} className="btn-primary w-full">
          <MessageSquarePlus className="h-4 w-4" /> New chat
        </button>
      </div>

      <nav className="mt-4 space-y-0.5 px-3" aria-label="Main">
        <NavLink to="/documents" className={navClass} onClick={onNavigate}><FileText className="h-4 w-4" /> Documents</NavLink>
        <NavLink to="/memory" className={navClass} onClick={onNavigate}><Brain className="h-4 w-4" /> Memory</NavLink>
        <NavLink to="/usage" className={navClass} onClick={onNavigate}><BarChart3 className="h-4 w-4" /> Profile & usage</NavLink>
      </nav>

      <div className="mx-3 mt-4 flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3">
        <Search className="h-3.5 w-3.5 text-slate-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search chats"
          aria-label="Search conversations"
          className="w-full bg-transparent py-2 text-sm text-white placeholder-slate-500 outline-none"
        />
      </div>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {loading ? (
          <div className="space-y-2 pt-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-10" />)}</div>
        ) : error ? (
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-200">
            {error} <button onClick={refresh} className="underline">Retry</button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-2 pt-6 text-center text-xs text-slate-500">{query ? "No matching conversations." : "Your conversations will appear here."}</p>
        ) : (
          groupByDate(filtered).map(([label, list]) => (
            <div key={label} className="mb-3">
              <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
              <div className="space-y-0.5">
                {list.map((s) => (
                  <SessionRow key={s._id} session={s} active={s._id === sessionId} onOpen={(id) => go(`/chat/${id}`)} onDeleted={onDeleted} />
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center gap-3 border-t border-white/[0.06] p-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-sky-500 text-sm font-semibold uppercase text-white">
          {username.slice(0, 1)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white">{username}</p>
          <p className="text-[11px] text-slate-500">Signed in</p>
        </div>
        <button
          onClick={() => {
            logout();
            navigate("/login");
          }}
          className="icon-btn hover:text-red-300"
          title="Log out"
          aria-label="Log out"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
