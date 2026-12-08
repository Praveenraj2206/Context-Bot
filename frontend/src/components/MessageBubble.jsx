import React, { useCallback, useState } from "react";
import { AlertTriangle, Brain, Check, Copy, FileText, Loader2, Square, Volume2 } from "lucide-react";
import api, { errorMessage } from "../utils/api";
import { getContext, FORMATS } from "../utils/constants";
import Markdown from "./Markdown";
import { useToast } from "./ui";

// One global audio player so only one message speaks at a time (V1 behaviour).
let currentAudio = null;
let currentSetter = null;

function stopCurrent() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
  }
  currentSetter?.(false);
  currentAudio = null;
  currentSetter = null;
}

function Sources({ sources, highlight }) {
  if (!sources?.length) return null;
  return (
    <div className="mt-4 border-t border-white/[0.07] pt-3">
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
        <FileText className="h-3.5 w-3.5" /> Sources
      </p>
      <div className="grid items-start gap-2 sm:grid-cols-2">
        {sources.map((s) => (
          <details
            key={s.index}
            id={`src-${s.index}`}
            open={highlight === s.index}
            className={`group rounded-xl border bg-white/[0.02] px-3 py-2 text-xs transition ${
              highlight === s.index ? "border-[color:var(--accent)]" : "border-white/[0.07]"
            }`}
          >
            <summary className="flex cursor-pointer list-none items-center gap-2 text-slate-300">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md text-[10px] font-bold text-white" style={{ background: "color-mix(in srgb, var(--accent) 55%, transparent)" }}>
                {s.index}
              </span>
              <span className="truncate font-medium">{s.filename}</span>
              {s.page && <span className="ml-auto shrink-0 text-slate-500">p. {s.page}</span>}
            </summary>
            <p className="mt-2 whitespace-pre-line leading-relaxed text-slate-400">{s.snippet}</p>
          </details>
        ))}
      </div>
    </div>
  );
}

export default function MessageBubble({ message, streaming = false, allowVoice = true }) {
  const isUser = message.role === "user";
  const ctx = getContext(message.context);
  const { toast } = useToast();
  const [loadingVoice, setLoadingVoice] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [highlight, setHighlight] = useState(null);

  const onCite = useCallback((n) => {
    setHighlight(n);
    document.getElementById(`src-${n}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  const playVoice = async () => {
    if (isPlaying) {
      stopCurrent();
      return;
    }
    stopCurrent();
    try {
      setLoadingVoice(true);
      const res = await api.post("/tts", { text: message.content, context: message.context });
      const audio = new Audio(res.data.audio_url);
      currentAudio = audio;
      currentSetter = setIsPlaying;
      audio.onended = () => {
        setIsPlaying(false);
        currentAudio = null;
        currentSetter = null;
      };
      await audio.play();
      setIsPlaying(true);
    } catch (err) {
      toast(errorMessage(err, "Unable to generate voice."), "error");
    } finally {
      setLoadingVoice(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast("Couldn't copy to clipboard", "error");
    }
  };

  if (isUser) {
    const fmt = FORMATS.find((f) => f.id === message.format);
    return (
      <div className="flex justify-end animate-fade-up">
        <div className="max-w-[85%] md:max-w-[75%]">
          <div
            className="whitespace-pre-wrap rounded-2xl rounded-br-md px-4 py-3 text-[15px] leading-7 text-white shadow-soft"
            style={{ background: `linear-gradient(135deg, ${ctx.accent}e6, ${ctx.accent}99)` }}
          >
            {message.content}
          </div>
          {(message.document_ids?.length > 0 || (fmt && fmt.id !== "normal")) && (
            <div className="mt-1.5 flex justify-end gap-1.5">
              {message.document_ids?.length > 0 && (
                <span className="chip !py-0.5 !text-[10px]"><FileText className="h-3 w-3" />{message.document_ids.length} doc{message.document_ids.length > 1 ? "s" : ""}</span>
              )}
              {fmt && fmt.id !== "normal" && <span className="chip !py-0.5 !text-[10px]">{fmt.label}</span>}
            </div>
          )}
        </div>
      </div>
    );
  }

  const thinking = streaming && !message.content;
  return (
    <div className="flex gap-3 animate-fade-up" style={{ "--accent": ctx.accent }}>
      <div className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-white/10 bg-ink-700 text-base" aria-hidden="true">
        {ctx.emoji}
      </div>
      <div className="min-w-0 max-w-[92%] flex-1 md:max-w-[85%]">
        <div className="rounded-2xl rounded-tl-md border border-white/[0.07] bg-ink-800/85 px-4 py-3.5 shadow-soft backdrop-blur">
          {thinking ? (
            <div className="flex items-center gap-2 py-1 text-sm text-slate-400" aria-label="Assistant is typing">
              <span className="flex gap-1">
                {[0, 150, 300].map((d) => (
                  <span key={d} className="h-2 w-2 animate-bounce rounded-full" style={{ background: ctx.accent, animationDelay: `${d}ms` }} />
                ))}
              </span>
              {message.statusText || "Thinking…"}
            </div>
          ) : (
            <div className={streaming ? "cursor-blink" : ""}>
              <Markdown onCite={message.sources?.length ? onCite : undefined}>{message.content}</Markdown>
            </div>
          )}
          {message.interrupted && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-amber-300/90">
              <AlertTriangle className="h-3.5 w-3.5" /> Response was interrupted.
            </p>
          )}
          {!streaming && <Sources sources={message.sources} highlight={highlight} />}
        </div>

        {!streaming && message.content && (
          <div className="mt-1.5 flex items-center gap-0.5 pl-1 text-slate-500">
            <button onClick={copy} className="icon-btn h-7 w-7" title="Copy" aria-label="Copy response">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            {allowVoice && (
              <button onClick={playVoice} disabled={loadingVoice} className="icon-btn h-7 w-7" title={isPlaying ? "Stop" : "Play voice"} aria-label={isPlaying ? "Stop voice" : "Play voice"}>
                {loadingVoice ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isPlaying ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
            )}
            {message.memories_used > 0 && (
              <span className="ml-1 flex items-center gap-1 text-[11px]" title="Personal memories used as context">
                <Brain className="h-3 w-3" /> {message.memories_used} memor{message.memories_used > 1 ? "ies" : "y"} used
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
