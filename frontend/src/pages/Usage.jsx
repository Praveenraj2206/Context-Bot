import React, { useEffect, useState } from "react";
import { Activity, BarChart3, Clock, Cpu, Mail, ShieldCheck, User, Zap } from "lucide-react";
import api, { errorMessage } from "../utils/api";
import PageHeader from "../components/PageHeader";
import BarChart from "../components/BarChart";
import { ErrorBanner } from "../components/ui";

const FEATURE_LABELS = {
  chat: "Chat replies", rag_chat: "Document Q&A", mood: "Mood detection", title: "Chat titles",
  memory: "Memory extraction", summary: "Summaries", insights: "Insights", tts: "Voice (TTS)",
  document_upload: "Document uploads",
};

function Stat({ icon: Icon, label, value, hint }) {
  return (
    <div className="card p-4">
      <p className="flex items-center gap-1.5 text-xs text-slate-400"><Icon className="h-3.5 w-3.5" /> {label}</p>
      <p className="mt-2 font-display text-2xl font-bold text-white">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function Meter({ label, used, limit }) {
  const pct = Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
  const tone = pct >= 90 ? "bg-red-400" : pct >= 70 ? "bg-amber-400" : "bg-green-500";
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-sm">
        <span className="text-slate-300">{label}</span>
        <span className="text-slate-400"><span className="font-semibold text-white">{used.toLocaleString()}</span> / {limit.toLocaleString()}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={`h-full rounded-full ${tone} transition-all`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-slate-500">{pct}% used{pct >= 90 ? " — you're close to today's limit" : ""}</p>
    </div>
  );
}

export default function Usage() {
  const [profile, setProfile] = useState(null);
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState("");

  const load = async () => {
    setError("");
    try {
      const [p, u] = await Promise.all([api.get("/auth/me"), api.get("/usage")]);
      setProfile(p.data);
      setUsage(u.data);
    } catch (err) {
      setError(errorMessage(err, "Couldn't load usage."));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const resetsIn = usage ? Math.max(0, Math.round((new Date(usage.resets_at) - Date.now()) / 3600000)) : 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader icon={BarChart3} title="Profile & usage" subtitle="Your account and how much of today's AI allowance you've used." />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
          <ErrorBanner onRetry={load}>{error}</ErrorBanner>
          {!usage && !error ? (
            <div className="grid gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)}</div>
          ) : usage && (
            <>
              {profile && (
                <div className="card flex flex-wrap items-center gap-4 p-5">
                  <div className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-[#238636] to-[#3fb950] font-display text-xl font-bold uppercase text-white">{profile.username?.[0]}</div>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-display text-lg font-semibold text-white"><User className="h-4 w-4 text-slate-400" /> {profile.username}</p>
                    <p className="flex items-center gap-2 text-sm text-slate-400"><Mail className="h-3.5 w-3.5" /> {profile.email}</p>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    {profile.created_at && <p>Member since {new Date(profile.created_at).toLocaleDateString([], { month: "long", year: "numeric" })}</p>}
                    <p className="mt-1 flex items-center justify-end gap-1"><ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Memory {profile.memory_enabled ? "on" : "off"}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat icon={Activity} label="Requests today" value={usage.today.requests.toLocaleString()} />
                <Stat icon={Zap} label="Tokens today" value={usage.today.tokens.toLocaleString()} />
                <Stat icon={Cpu} label="AI calls (all time)" value={usage.totals.llm_calls.toLocaleString()} hint={`${usage.totals.failed_calls} failed`} />
                <Stat icon={BarChart3} label="Tokens (all time)" value={usage.totals.tokens.toLocaleString()} hint={`${usage.totals.prompt_tokens.toLocaleString()} in · ${usage.totals.completion_tokens.toLocaleString()} out`} />
              </div>

              <div className="card space-y-5 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-white">Daily allowance</h2>
                  <span className="flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3.5 w-3.5" /> resets in ~{resetsIn}h (midnight UTC)</span>
                </div>
                <Meter label="Requests" used={usage.today.requests} limit={usage.limits.daily_requests} />
                <Meter label="Tokens" used={usage.today.tokens} limit={usage.limits.daily_tokens} />
                <p className="text-xs text-slate-500">Rate limits: {usage.limits.chat_per_minute} messages/minute · {usage.limits.heavy_per_minute} summaries, insights or uploads/minute.</p>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="card p-5">
                  <h2 className="mb-4 font-display text-base font-semibold text-white">Requests per day</h2>
                  <BarChart data={usage.daily} valueKey="requests" label="Requests per day, last 14 days" />
                </div>
                <div className="card p-5">
                  <h2 className="mb-4 font-display text-base font-semibold text-white">Tokens per day</h2>
                  <BarChart data={usage.daily} valueKey="tokens" label="Tokens per day, last 14 days" format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `${v}`)} />
                </div>
              </div>

              <div className="card overflow-hidden">
                <h2 className="px-5 pt-5 font-display text-base font-semibold text-white">Breakdown by feature</h2>
                {usage.by_feature.length === 0 ? (
                  <p className="p-5 text-sm text-slate-500">No AI usage yet. Start a chat to see your stats.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="mt-3 w-full text-sm">
                      <thead><tr className="text-left text-xs uppercase tracking-wider text-slate-500"><th className="px-5 py-2 font-medium">Feature</th><th className="px-5 py-2 text-right font-medium">Requests</th><th className="px-5 py-2 text-right font-medium">Tokens</th></tr></thead>
                      <tbody>
                        {usage.by_feature.map((f) => (
                          <tr key={f.feature} className="border-t border-white/[0.05]">
                            <td className="px-5 py-2.5 text-slate-200">{FEATURE_LABELS[f.feature] || f.feature}</td>
                            <td className="px-5 py-2.5 text-right tabular-nums text-slate-300">{f.requests ? f.requests.toLocaleString() : "—"}</td>
                            <td className="px-5 py-2.5 text-right tabular-nums text-slate-300">{f.tokens ? f.tokens.toLocaleString() : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
