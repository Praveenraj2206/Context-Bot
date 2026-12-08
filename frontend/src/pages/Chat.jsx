import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FileText, Lightbulb, Lock, Menu, Sparkles } from "lucide-react";
import api, { errorMessage } from "../utils/api";
import { streamChat } from "../utils/stream";
import { BACKGROUNDS, CONTEXTS, getContext } from "../utils/constants";
import { useSessions } from "../context/SessionsContext";
import { useLayout } from "../layouts/AppLayout";
import Composer from "../components/Composer";
import MessageBubble from "../components/MessageBubble";
import InsightsPanel from "../components/InsightsPanel";
import { ErrorBanner, useToast } from "../components/ui";

const ANIMATIONS = { love: "bg-love", environment: "bg-environment", robotics: "bg-robotics", coding: "bg-coding", math: "bg-math", mentor: "bg-mentor" };

function Welcome({ context, onContext, onStarter }) {
  const ctx = getContext(context);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-4 pb-6 pt-6 text-center md:pb-8 md:pt-16 animate-fade-up">
      <div className="mb-4 grid h-14 w-14 md:mb-5 md:h-16 md:w-16 place-items-center rounded-3xl border border-white/10 bg-ink-800 text-3xl shadow-soft" style={{ boxShadow: `0 10px 50px -10px ${ctx.accent}66` }}>
        {ctx.emoji}
      </div>
      <h1 className="font-display text-2xl font-bold text-white md:text-4xl">{ctx.headline}</h1>
      <p className="mt-2 max-w-xl text-sm text-slate-400 md:mt-3 md:text-base">{ctx.sub}</p>

      <div className="mt-6 w-full md:mt-8">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Choose a context</p>
        <div className="grid grid-cols-4 gap-2 md:grid-cols-7" role="radiogroup" aria-label="Chat context">
          {CONTEXTS.map((c) => {
            const active = c.id === context;
            return (
              <button
                key={c.id}
                role="radio"
                aria-checked={active}
                onClick={() => onContext(c.id)}
                title={c.desc}
                className={`flex flex-col items-center gap-1 rounded-2xl border px-1 py-2 text-[11px] transition md:px-2 md:py-3 md:text-xs ${active ? "text-white" : "border-white/[0.07] bg-white/[0.02] text-slate-400 hover:border-white/20 hover:text-white"}`}
                style={active ? { borderColor: c.accent, background: `${c.accent}1f` } : undefined}
              >
                <span className="text-lg md:text-xl">{c.emoji}</span>
                {c.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 grid w-full gap-2 sm:grid-cols-3 md:mt-6">
        {ctx.starters.map((s) => (
          <button key={s} onClick={() => onStarter(s)} className="rounded-xl md:rounded-2xl border border-white/[0.07] bg-ink-800/70 px-4 py-2.5 text-left text-sm text-slate-300 transition hover:border-white/20 md:py-3 hover:bg-ink-750 hover:text-white">
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Chat() {
  const { sessionId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { sessions, refresh, updateSession, documents, refreshDocuments } = useSessions();
  const { openSidebar } = useLayout();
  const { toast } = useToast();

  const [messages, setMessages] = useState([]);
  const [context, setContext] = useState("generic");
  const [format, setFormat] = useState("normal");
  const [selectedDocs, setSelectedDocs] = useState([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState(null);
  const [lastFailed, setLastFailed] = useState(null);

  const scrollRef = useRef(null);
  const stickToBottom = useRef(true);
  const abortRef = useRef(null);
  const createdHere = useRef(null);

  const session = sessions.find((s) => s._id === sessionId);
  const ctx = getContext(session?.context || context);

  // Pre-select documents passed from the Documents page (?docs=id1,id2)
  useEffect(() => {
    const docs = searchParams.get("docs");
    if (docs) {
      setSelectedDocs(docs.split(",").filter(Boolean));
      searchParams.delete("docs");
      setSearchParams(searchParams, { replace: true });
      refreshDocuments();
    }
  }, [searchParams, setSearchParams, refreshDocuments]);

  // Load history when the URL changes (skip the session we just created while streaming)
  useEffect(() => {
    setError("");
    if (!sessionId) {
      if (!streaming) setMessages([]);
      setPanel(null);
      return;
    }
    if (createdHere.current === sessionId) {
      createdHere.current = null; // created by this page while streaming: messages already shown
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    setMessages([]);
    api
      .get(`/history/${sessionId}`)
      .then((res) => {
        if (cancelled) return;
        setMessages(res.data.messages);
        if (res.data.session?.context) setContext(res.data.session.context);
        stickToBottom.current = true;
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.response?.status === 404) {
          toast("That conversation doesn't exist or isn't yours.", "error");
          navigate("/chat", { replace: true });
        } else setError(errorMessage(err, "Couldn't load this conversation."));
      })
      .finally(() => !cancelled && setLoadingHistory(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Auto-scroll while streaming unless the user scrolled up
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (messages.length === 0) el.scrollTop = 0;
    else if (stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  const patchLast = useCallback((patch) => {
    setMessages((list) => {
      const copy = list.slice();
      const last = copy[copy.length - 1];
      if (last?.role === "assistant") copy[copy.length - 1] = { ...last, ...(typeof patch === "function" ? patch(last) : patch) };
      return copy;
    });
  }, []);

  const send = async (textOverride) => {
    const text = (textOverride ?? input).trim();
    if (!text || streaming) return;
    const activeContext = session?.context || context;
    const docs = selectedDocs.filter((id) => documents.length === 0 || documents.some((d) => d._id === id));
    setError("");
    setLastFailed(null);
    setInput("");
    stickToBottom.current = true;
    setMessages((list) => [
      ...list,
      { role: "user", content: text, context: activeContext, format, document_ids: docs },
      { role: "assistant", content: "", context: activeContext, format, streaming: true, statusText: docs.length ? "Searching your documents…" : "Thinking…" },
    ]);
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let currentId = sessionId;

    try {
      await streamChat(
        { message: text, context: activeContext, format, session_id: sessionId || null, document_ids: docs },
        {
          signal: controller.signal,
          onEvent: ({ event, data }) => {
            if (event === "meta") {
              patchLast({ sources: data.sources, memories_used: data.memories_used, mood: data.mood, statusText: "Writing…" });
              if (!sessionId && data.session_id) {
                currentId = data.session_id;
                createdHere.current = data.session_id;
                navigate(`/chat/${data.session_id}`, { replace: true });
                refresh();
              }
            } else if (event === "delta") {
              patchLast((m) => ({ content: m.content + data.text }));
            } else if (event === "done") {
              patchLast({ streaming: false });
              updateSession(currentId, { updated_at: new Date().toISOString() });
            } else if (event === "title") {
              updateSession(data.session_id, { title: data.title });
            } else if (event === "memory") {
              toast(`Saved ${data.added} new memor${data.added > 1 ? "ies" : "y"} about you`, "info");
            }
          },
        }
      );
      refresh();
    } catch (err) {
      if (err.name === "AbortError") {
        patchLast((m) => ({ streaming: false, interrupted: true, content: m.content || "_Stopped._" }));
      } else {
        let removed = false;
        setMessages((list) => {
          const last = list[list.length - 1];
          if (last?.role === "assistant" && !last.content) {
            removed = true;
            return list.slice(0, -2);
          }
          return list.map((m, i) => (i === list.length - 1 ? { ...m, streaming: false, interrupted: true } : m));
        });
        setError(err.message || "Something went wrong.");
        if (!err.partialSaved) {
          setLastFailed(text);
          if (removed || !currentId) setInput(text);
        }
      }
      if (currentId) refresh();
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const stop = () => abortRef.current?.abort();

  const newChatContext = (id) => {
    if (!sessionId) setContext(id);
  };

  const userMsgCount = messages.filter((m) => m.role === "user").length;

  return (
    <div className="flex h-full min-h-0" style={{ "--accent": ctx.accent }}>
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Theme background (V1 feature) */}
        <div
          className={`pointer-events-none absolute inset-0 ${ANIMATIONS[ctx.id] || ""}`}
          style={{ backgroundImage: `url(${BACKGROUNDS[ctx.id]})`, backgroundRepeat: "repeat", backgroundSize: "600px", opacity: 0.07 }}
          aria-hidden="true"
        />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-72" style={{ background: `radial-gradient(60% 100% at 50% 0%, ${ctx.accent}22, transparent)` }} aria-hidden="true" />

        {/* Header */}
        <header className="relative z-10 flex h-14 shrink-0 items-center gap-2 border-b border-white/[0.06] bg-ink-900/70 px-3 backdrop-blur-xl md:px-5">
          <button onClick={openSidebar} className="icon-btn md:hidden" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <span className="text-lg" aria-hidden="true">{ctx.emoji}</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-white">{session?.title || (sessionId ? "Conversation" : `New ${ctx.name.toLowerCase()} chat`)}</h2>
            <p className="flex items-center gap-1 text-[11px] text-slate-500">
              {ctx.name} assistant {sessionId && <><span>·</span><Lock className="h-3 w-3" /> context locked</>}
            </p>
          </div>
          {sessionId && (
            <>
              <button onClick={() => setPanel(panel === "summary" ? null : "summary")} className={`btn-ghost !px-3 !py-2 ${panel === "summary" ? "bg-white/[0.08] text-white" : ""}`} aria-pressed={panel === "summary"}>
                <FileText className="h-4 w-4" /> <span className="hidden sm:inline">Summary</span>
              </button>
              <button onClick={() => setPanel(panel === "insights" ? null : "insights")} className={`btn-ghost !px-3 !py-2 ${panel === "insights" ? "bg-white/[0.08] text-white" : ""}`} aria-pressed={panel === "insights"}>
                <Lightbulb className="h-4 w-4" /> <span className="hidden sm:inline">Insights</span>
              </button>
            </>
          )}
        </header>

        {/* Messages */}
        <div ref={scrollRef} onScroll={onScroll} className="relative z-0 min-h-0 flex-1 overflow-y-auto">
          {!sessionId && messages.length === 0 ? (
            <Welcome context={context} onContext={newChatContext} onStarter={(s) => send(s)} />
          ) : loadingHistory ? (
            <div className="mx-auto max-w-3xl space-y-4 px-4 py-8">
              {[0, 1, 2].map((i) => <div key={i} className={`skeleton h-16 ${i % 2 ? "ml-auto w-2/3" : "w-4/5"}`} />)}
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 md:py-8">
              {messages.map((m, i) => (
                <MessageBubble key={m._id || i} message={m} streaming={m.streaming} />
              ))}
              {sessionId && !streaming && messages.length === 0 && !error && (
                <p className="py-16 text-center text-sm text-slate-500">No messages in this conversation yet.</p>
              )}
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="relative z-10 shrink-0 bg-gradient-to-t from-ink-900 via-ink-900/95 to-transparent px-3 pb-3 pt-2 md:px-6 md:pb-5">
          {error && (
            <div className="mx-auto mb-3 max-w-3xl">
              <ErrorBanner onRetry={lastFailed ? () => send(lastFailed) : undefined}>{error}</ErrorBanner>
            </div>
          )}
          <Composer
            value={input}
            onChange={setInput}
            onSend={() => send()}
            onStop={stop}
            streaming={streaming}
            format={format}
            onFormatChange={setFormat}
            documents={documents}
            selectedDocs={selectedDocs}
            onSelectedDocsChange={(ids) => {
              setSelectedDocs(ids);
              if (ids.length && !documents.length) refreshDocuments();
            }}
            placeholder={selectedDocs.length ? "Ask a question about your documents…" : `Message your ${ctx.name.toLowerCase()} assistant…`}
            autoFocus
          />
          {userMsgCount === 0 && !sessionId && (
            <p className="mx-auto mt-1 hidden max-w-3xl items-center justify-center md:flex gap-1 text-[11px] text-slate-600">
              <Sparkles className="h-3 w-3" /> Titles, memory and summaries are generated automatically as you chat.
            </p>
          )}
        </div>
      </div>

      {panel && sessionId && (
        <>
          <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setPanel(null)} />
          <div className="fixed inset-y-0 right-0 z-40 w-[min(92vw,420px)] lg:static lg:z-auto lg:w-[400px] lg:shrink-0">
            <InsightsPanel sessionId={sessionId} initialTab={panel} onTabChange={setPanel} onClose={() => setPanel(null)} messageCount={messages.filter((m) => !m.streaming).length} />
          </div>
        </>
      )}
    </div>
  );
}
