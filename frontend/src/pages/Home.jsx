import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight, BarChart3, Brain, FileSearch, FileText, Layers, Lightbulb, LayoutList, Lock, Menu,
  Mic, Radio, Sparkles, Tag, X,
} from "lucide-react";
import api, { errorMessage } from "../utils/api";
import { CONTEXTS, getContext } from "../utils/constants";
import MessageBubble from "../components/MessageBubble";
import Composer from "../components/Composer";
import { Logo } from "../components/ui";

const GUEST_LIMIT = 5;

const FEATURES = [
  { icon: Radio, title: "Streaming answers", text: "Replies appear word by word, so you start reading instantly." },
  { icon: FileSearch, title: "Chat with documents", text: "Upload PDF, DOCX or TXT and get answers with page-level citations." },
  { icon: Brain, title: "Persistent memory", text: "Remembers your goals and preferences — and you can edit or delete anything." },
  { icon: FileText, title: "Smart summaries", text: "One click turns a long conversation into key points and conclusions." },
  { icon: Lightbulb, title: "Conversation insights", text: "See the topic, your intent, subtopics and where the discussion is heading." },
  { icon: Tag, title: "AI chat titles", text: "Every conversation is named automatically from what you actually discussed." },
  { icon: LayoutList, title: "Response formats", text: "Bullets, paragraphs, tables or step-by-step — you choose the shape." },
  { icon: Mic, title: "Voice in & out", text: "Dictate with your microphone and listen to replies with natural voices." },
  { icon: Lock, title: "Private by design", text: "Every chat, document and memory is locked to your account." },
];

const STEPS = [
  { n: "01", title: "Pick a context", text: "Choose an expert persona — from coding to relationships." },
  { n: "02", title: "Add your knowledge", text: "Optionally attach documents. They're chunked, embedded and indexed." },
  { n: "03", title: "Ask anything", text: "Get grounded, formatted answers that improve as ContextBot learns you." },
];

function HeroPreview() {
  return (
    <div className="relative mx-auto w-full max-w-xl">
      <div className="absolute -inset-6 rounded-[2rem] bg-gradient-to-tr from-violet-600/30 via-indigo-500/20 to-sky-400/20 blur-3xl" />
      <div className="card relative overflow-hidden p-0 shadow-soft">
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-red-400/70" /><span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
          <span className="ml-3 text-xs text-slate-500">💻 Coding · Warranty manual.pdf</span>
        </div>
        <div className="space-y-4 p-5 text-left text-sm">
          <div className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-md bg-gradient-to-br from-sky-500/90 to-sky-500/60 px-4 py-2.5 text-white">
            Summarise the warranty terms as a table
          </div>
          <div className="flex gap-3">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-white/10 bg-ink-700">🤖</div>
            <div className="flex-1 rounded-2xl rounded-tl-md border border-white/[0.07] bg-ink-750 p-3">
              <div className="overflow-hidden rounded-lg border border-white/10 text-xs">
                <div className="grid grid-cols-2 bg-white/[0.05] font-semibold text-white"><span className="px-3 py-1.5">Term</span><span className="px-3 py-1.5">Details</span></div>
                <div className="grid grid-cols-2 border-t border-white/[0.07] text-slate-300"><span className="px-3 py-1.5">Duration</span><span className="px-3 py-1.5">24 months <b className="rounded bg-violet-500/60 px-1 text-[9px] text-white">1</b></span></div>
                <div className="grid grid-cols-2 border-t border-white/[0.07] text-slate-300"><span className="px-3 py-1.5">Exclusions</span><span className="px-3 py-1.5">Water damage <b className="rounded bg-violet-500/60 px-1 text-[9px] text-white">2</b></span></div>
              </div>
              <div className="mt-3 flex gap-2 text-[10px] text-slate-400">
                <span className="chip !py-0.5">1 · manual.pdf p.2</span><span className="chip !py-0.5">2 · manual.pdf p.3</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function GuestDemo() {
  const navigate = useNavigate();
  const [context, setContext] = useState("generic");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [format, setFormat] = useState("normal");
  const [loading, setLoading] = useState(false);
  const [remaining, setRemaining] = useState(GUEST_LIMIT);
  const [error, setError] = useState("");
  const scrollRef = useRef(null);
  const ctx = getContext(context);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, loading]);

  const send = async () => {
    const text = input.trim();
    if (!text || loading || remaining <= 0) return;
    setError("");
    setInput("");
    setMessages((m) => [...m, { role: "user", content: text, context, format }, { role: "assistant", content: "", context, streaming: true }]);
    setLoading(true);
    try {
      const res = await api.post("/guest-chat", { message: text, context, format });
      setMessages((m) => [...m.slice(0, -1), { role: "assistant", content: res.data.reply, context }]);
      setRemaining((r) => r - 1);
    } catch (err) {
      setMessages((m) => m.slice(0, -2));
      setInput(text);
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="card overflow-hidden" style={{ "--accent": ctx.accent }}>
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] p-3">
        {CONTEXTS.map((c) => (
          <button
            key={c.id}
            onClick={() => { setContext(c.id); setMessages([]); }}
            className={`rounded-full px-3 py-1.5 text-xs transition ${c.id === context ? "text-white" : "text-slate-400 hover:bg-white/[0.05] hover:text-white"}`}
            style={c.id === context ? { background: `${c.accent}26`, boxShadow: `inset 0 0 0 1px ${c.accent}` } : undefined}
            aria-pressed={c.id === context}
          >
            {c.emoji} {c.name}
          </button>
        ))}
        <span className="ml-auto text-xs text-slate-500">{remaining} free message{remaining === 1 ? "" : "s"} left</span>
      </div>
      <div ref={scrollRef} className="h-[360px] space-y-5 overflow-y-auto p-4 md:p-6">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="text-4xl">{ctx.emoji}</div>
            <p className="mt-3 font-display text-lg font-semibold text-white">{ctx.headline}</p>
            <p className="mt-1 max-w-sm text-sm text-slate-400">{ctx.sub}</p>
          </div>
        ) : (
          messages.map((m, i) => <MessageBubble key={i} message={m} streaming={m.streaming} allowVoice={false} />)
        )}
      </div>
      <div className="border-t border-white/[0.06] p-3">
        {error && <p className="mb-2 text-center text-xs text-red-300" role="alert">{error}</p>}
        {remaining > 0 ? (
          <Composer value={input} onChange={setInput} onSend={send} streaming={loading} onStop={() => {}} format={format} onFormatChange={setFormat} placeholder={`Try the ${ctx.name.toLowerCase()} assistant…`} />
        ) : (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <p className="text-sm text-slate-300">You've used your free messages. Create a free account for unlimited chats, documents and memory.</p>
            <button onClick={() => navigate("/register")} className="btn-primary">Create free account <ArrowRight className="h-4 w-4" /></button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Home() {
  const navigate = useNavigate();
  const loggedIn = Boolean(localStorage.getItem("token"));
  const [menu, setMenu] = useState(false);

  const links = [["Features", "#features"], ["How it works", "#how"], ["Try it", "#try"]];

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-ink-900 text-slate-200">
      {/* Nav */}
      <header className="sticky top-0 z-40 border-b border-white/[0.05] bg-ink-900/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 md:px-6">
          <Link to="/" aria-label="ContextBot home"><Logo size={32} /></Link>
          <nav className="hidden flex-1 items-center gap-6 text-sm text-slate-400 md:flex" aria-label="Sections">
            {links.map(([l, h]) => <a key={h} href={h} className="transition hover:text-white">{l}</a>)}
          </nav>
          <div className="ml-auto hidden items-center gap-2 md:flex">
            {loggedIn ? (
              <button onClick={() => navigate("/chat")} className="btn-primary">Open app <ArrowRight className="h-4 w-4" /></button>
            ) : (
              <>
                <button onClick={() => navigate("/login")} className="btn-ghost">Sign in</button>
                <button onClick={() => navigate("/register")} className="btn-primary">Get started</button>
              </>
            )}
          </div>
          <button className="icon-btn ml-auto md:hidden" onClick={() => setMenu((m) => !m)} aria-label="Toggle menu" aria-expanded={menu}>
            {menu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {menu && (
          <div className="border-t border-white/[0.05] px-4 pb-4 md:hidden animate-fade-in">
            {links.map(([l, h]) => <a key={h} href={h} onClick={() => setMenu(false)} className="block py-2.5 text-slate-300">{l}</a>)}
            <div className="mt-2 grid grid-cols-2 gap-2">
              {loggedIn ? (
                <button onClick={() => navigate("/chat")} className="btn-primary col-span-2">Open app</button>
              ) : (
                <>
                  <button onClick={() => navigate("/login")} className="btn-secondary">Sign in</button>
                  <button onClick={() => navigate("/register")} className="btn-primary">Get started</button>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Hero */}
      <section className="relative">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_0%,rgba(139,124,246,.22),transparent)]" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.05]" style={{ backgroundImage: "url(/backgrounds/generic.svg)", backgroundSize: "600px" }} />
        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-4 pb-20 pt-14 md:px-6 md:pt-24 lg:grid-cols-2">
          <div className="animate-fade-up text-center lg:text-left">
            <span className="chip mx-auto mb-6 lg:mx-0"><Sparkles className="h-3.5 w-3.5 text-violet-300" /> Version 2 · RAG, memory & insights</span>
            <h1 className="font-display text-4xl font-bold leading-[1.08] text-white sm:text-5xl md:text-6xl">
              An AI assistant that <span className="gradient-text">gets your context.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-slate-400 md:text-lg lg:mx-0">
              Switch between expert personas, chat with your own documents, and let ContextBot remember what matters — with summaries and insights for every conversation.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
              <button onClick={() => navigate(loggedIn ? "/chat" : "/register")} className="btn-primary !px-6 !py-3 text-base">
                {loggedIn ? "Open ContextBot" : "Start for free"} <ArrowRight className="h-4 w-4" />
              </button>
              <a href="#try" className="btn-secondary !px-6 !py-3 text-base">Try without an account</a>
            </div>
            <div className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs text-slate-500 lg:justify-start">
              <span>✓ 7 expert contexts</span><span>✓ PDF · DOCX · TXT</span><span>✓ Voice input & output</span>
            </div>
          </div>
          <HeroPreview />
        </div>
      </section>

      {/* Contexts */}
      <section className="border-y border-white/[0.05] bg-ink-850/60 py-16">
        <div className="mx-auto max-w-6xl px-4 md:px-6">
          <p className="text-center text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Seven contexts, one assistant</p>
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {CONTEXTS.map((c) => (
              <div key={c.id} className="group rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4 transition hover:-translate-y-0.5 hover:border-white/15" style={{ "--c": c.accent }}>
                <div className="text-2xl">{c.emoji}</div>
                <p className="mt-2 font-medium text-white">{c.name}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">{c.desc}</p>
                <div className="mt-3 h-0.5 w-8 rounded-full transition-all group-hover:w-14" style={{ background: c.accent }} />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-24 md:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="font-display text-3xl font-bold text-white md:text-4xl">Everything you need from an AI assistant</h2>
          <p className="mt-4 text-slate-400">Built on fast open models via Groq, open-source embeddings and a private per-user data store.</p>
        </div>
        <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="card group p-6 transition hover:-translate-y-0.5 hover:border-violet-400/30">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-violet-500/20 to-sky-500/10 text-violet-200 transition group-hover:scale-105"><Icon className="h-5 w-5" /></div>
              <h3 className="mt-5 font-display text-lg font-semibold text-white">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-20 border-y border-white/[0.05] bg-ink-850/60 py-24">
        <div className="mx-auto max-w-6xl px-4 md:px-6">
          <h2 className="text-center font-display text-3xl font-bold text-white md:text-4xl">How it works</h2>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.n} className="relative rounded-2xl border border-white/[0.06] p-6">
                <span className="font-display text-4xl font-bold text-white/10">{s.n}</span>
                <h3 className="mt-3 font-display text-lg font-semibold text-white">{s.title}</h3>
                <p className="mt-2 text-sm text-slate-400">{s.text}</p>
              </div>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-500">
            <span className="chip"><Layers className="h-3.5 w-3.5" /> Hybrid semantic + keyword retrieval</span>
            <span className="chip"><BarChart3 className="h-3.5 w-3.5" /> Usage dashboard & fair-use limits</span>
            <span className="chip"><Lock className="h-3.5 w-3.5" /> Per-user data isolation</span>
          </div>
        </div>
      </section>

      {/* Try it */}
      <section id="try" className="mx-auto max-w-4xl scroll-mt-20 px-4 py-24 md:px-6">
        <div className="mb-10 text-center">
          <h2 className="font-display text-3xl font-bold text-white md:text-4xl">Try it now — no account needed</h2>
          <p className="mt-3 text-slate-400">Pick a context and send up to {GUEST_LIMIT} messages. Sign up to unlock documents, memory, voice and history.</p>
        </div>
        <GuestDemo />
      </section>

      {/* CTA */}
      <section className="px-4 pb-24 md:px-6">
        <div className="relative mx-auto max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-violet-600/30 via-indigo-600/20 to-sky-500/20 p-10 text-center md:p-16">
          <h2 className="font-display text-3xl font-bold text-white md:text-4xl">Ready for a smarter conversation?</h2>
          <p className="mx-auto mt-3 max-w-xl text-slate-300">Create your free account and pick up exactly where you left off — every time.</p>
          <button onClick={() => navigate(loggedIn ? "/chat" : "/register")} className="btn mt-8 bg-white !px-6 !py-3 text-base font-semibold text-ink-900 hover:bg-slate-100">
            {loggedIn ? "Open ContextBot" : "Get started free"} <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      <footer className="border-t border-white/[0.05] py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-slate-500 md:flex-row md:px-6">
          <Logo size={24} />
          <p>React · Flask · MongoDB · Groq · Murf</p>
          <p>© {new Date().getFullYear()} ContextBot</p>
        </div>
      </footer>
    </div>
  );
}
