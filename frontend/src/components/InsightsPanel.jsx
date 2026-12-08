import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, Compass, FileText, Lightbulb, ListChecks, RefreshCw, Sparkles, Target, X } from "lucide-react";
import api, { errorMessage } from "../utils/api";
import { formatDate } from "../utils/constants";
import { EmptyState, ErrorBanner, Spinner } from "./ui";

function Section({ icon: Icon, title, items }) {
  if (!items?.length) return null;
  return (
    <section className="mt-5">
      <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
        <Icon className="h-3.5 w-3.5 text-[color:var(--accent)]" /> {title}
      </h4>
      <ul className="space-y-2">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2.5 text-sm leading-relaxed text-slate-300">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--accent)]" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Field({ icon: Icon, label, value }) {
  if (!value) return null;
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
      <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <p className="text-sm leading-relaxed text-slate-200">{value}</p>
    </div>
  );
}

function SummaryView({ data }) {
  const s = data.summary;
  return (
    <div className="animate-fade-in">
      <p className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 text-sm leading-7 text-slate-200">{s.overview}</p>
      <Section icon={ListChecks} title="Key points" items={s.key_points} />
      <Section icon={FileText} title="Important details" items={s.important_details} />
      <Section icon={Target} title="Conclusions" items={s.conclusions} />
      <Section icon={AlertCircle} title="Open questions & next steps" items={s.open_questions} />
    </div>
  );
}

function InsightsView({ data }) {
  const s = data.insights;
  return (
    <div className="space-y-3 animate-fade-in">
      <div className="grid gap-3">
        <Field icon={Sparkles} label="Main topic" value={s.main_topic} />
        <Field icon={Target} label="User intent" value={s.user_intent} />
        <Field icon={Compass} label="Direction" value={s.direction} />
      </div>
      {s.subtopics?.length > 0 && (
        <section className="mt-5">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Subtopics</h4>
          <div className="flex flex-wrap gap-1.5">{s.subtopics.map((t) => <span key={t} className="chip">{t}</span>)}</div>
        </section>
      )}
      <Section icon={Lightbulb} title="Key points" items={s.key_points} />
      <Section icon={ListChecks} title="Conclusions" items={s.conclusions} />
      {s.tone && <p className="pt-2 text-xs text-slate-500">Overall tone: <span className="text-slate-300">{s.tone}</span></p>}
    </div>
  );
}

const KINDS = {
  summary: { label: "Summary", endpoint: "summary", View: SummaryView, blurb: "A concise recap of the whole conversation: key points, details and conclusions." },
  insights: { label: "Insights", endpoint: "insights", View: InsightsView, blurb: "Topic, intent, subtopics and the direction of the conversation." },
};

export default function InsightsPanel({ sessionId, initialTab = "summary", onClose, onTabChange, messageCount }) {
  const [tab, setTab] = useState(initialTab);
  const [data, setData] = useState({});
  const [loading, setLoading] = useState({});
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const kind = KINDS[tab];

  useEffect(() => setTab(initialTab), [initialTab]);

  const load = useCallback(async (which) => {
    setLoading((l) => ({ ...l, [which]: true }));
    try {
      const res = await api.get(`/sessions/${sessionId}/${KINDS[which].endpoint}`);
      setData((d) => ({ ...d, [which]: res.data[which] }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading((l) => ({ ...l, [which]: false }));
    }
  }, [sessionId]);

  useEffect(() => {
    setData({});
    setError("");
    load("summary");
    load("insights");
  }, [sessionId, load]);

  const generate = async () => {
    setGenerating(true);
    setError("");
    try {
      const res = await api.post(`/sessions/${sessionId}/${kind.endpoint}`);
      setData((d) => ({ ...d, [tab]: res.data[tab] }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGenerating(false);
    }
  };

  const current = data[tab];
  const stale = current && (current.is_stale || (messageCount && messageCount !== current.message_count));

  return (
    <aside className="flex h-full w-full flex-col border-l border-white/[0.06] bg-ink-850/95 backdrop-blur-xl animate-slide-in-right" aria-label="Conversation analysis">
      <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
        <div className="flex rounded-xl bg-white/[0.04] p-1" role="tablist">
          {Object.entries(KINDS).map(([id, k]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => { setTab(id); onTabChange?.(id); }}
              className={`rounded-lg px-3 py-1.5 text-sm transition ${tab === id ? "bg-white/[0.1] text-white" : "text-slate-400 hover:text-white"}`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <button onClick={onClose} className="icon-btn" aria-label="Close panel"><X className="h-4 w-4" /></button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <ErrorBanner onRetry={current ? undefined : generate}>{error}</ErrorBanner>
        {loading[tab] ? (
          <div className="space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-14" />)}</div>
        ) : generating && !current ? (
          <div className="flex flex-col items-center gap-3 py-16 text-sm text-slate-400"><Spinner className="h-6 w-6" /> Analysing conversation…</div>
        ) : current ? (
          <>
            <div className="mb-4 flex items-center justify-between gap-2 text-xs text-slate-500">
              <span>Updated {formatDate(current.updated_at)} · {current.message_count} messages</span>
              {stale && <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-amber-300">New messages since</span>}
            </div>
            <kind.View data={current} />
          </>
        ) : (
          <EmptyState icon={tab === "summary" ? FileText : Lightbulb} title={`No ${kind.label.toLowerCase()} yet`}>
            {kind.blurb}
          </EmptyState>
        )}
      </div>

      <div className="border-t border-white/[0.06] p-4">
        <button onClick={generate} disabled={generating} className="btn-primary w-full">
          {generating ? <Spinner /> : current ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
          {generating ? "Generating…" : current ? `Refresh ${kind.label.toLowerCase()}` : `Generate ${kind.label.toLowerCase()}`}
        </button>
      </div>
    </aside>
  );
}
