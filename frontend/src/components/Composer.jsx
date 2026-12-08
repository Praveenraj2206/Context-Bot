import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUp, Check, ChevronDown, FileText, LayoutList, Mic, MicOff, Paperclip, Square, X } from "lucide-react";
import { FORMATS } from "../utils/constants";
import useSpeechRecognition from "../hooks/useSpeechRecognition";

function useOutside(ref, onClose, open) {
  useEffect(() => {
    if (!open) return undefined;
    const handler = (e) => ref.current && !ref.current.contains(e.target) && onClose();
    const esc = (e) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", esc);
    };
  }, [ref, onClose, open]);
}

export function FormatSelector({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const current = FORMATS.find((f) => f.id === value) || FORMATS[0];
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition ${
          value !== "normal" ? "border-[color:var(--accent)] text-white" : "border-white/10 text-slate-400 hover:text-white"
        }`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Response format: ${current.label}`}
      >
        <LayoutList className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{current.label}</span>
        <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <div role="listbox" className="absolute bottom-10 left-0 z-30 w-56 overflow-hidden rounded-xl border border-white/10 bg-ink-750 p-1 shadow-soft animate-fade-up">
          <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Response format</p>
          {FORMATS.map((f) => (
            <button
              key={f.id}
              role="option"
              aria-selected={f.id === value}
              onClick={() => {
                onChange(f.id);
                setOpen(false);
              }}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-white/[0.06]"
            >
              <span className="flex-1">
                <span className="block text-slate-200">{f.label}</span>
                <span className="block text-xs text-slate-500">{f.hint}</span>
              </span>
              {f.id === value && <Check className="h-4 w-4 text-[color:var(--accent)]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function DocumentPicker({ documents, selected, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const toggle = (id) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id].slice(0, 10));
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition ${
          selected.length ? "border-[color:var(--accent)] text-white" : "border-white/10 text-slate-400 hover:text-white"
        }`}
        aria-label="Ask your documents"
        aria-expanded={open}
      >
        <Paperclip className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{selected.length ? `${selected.length} doc${selected.length > 1 ? "s" : ""}` : "Documents"}</span>
      </button>
      {open && (
        <div className="absolute bottom-10 left-0 z-30 w-72 rounded-xl border border-white/10 bg-ink-750 p-1 shadow-soft animate-fade-up">
          <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Answer from documents</p>
          {documents.length === 0 ? (
            <div className="px-3 py-4 text-sm text-slate-400">
              No documents yet.{" "}
              <Link to="/documents" className="text-violet-300 underline">Upload one</Link>
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto">
              {documents.map((d) => (
                <button key={d._id} onClick={() => toggle(d._id)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-white/[0.06]">
                  <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${selected.includes(d._id) ? "border-transparent bg-[color:var(--accent)]" : "border-white/20"}`}>
                    {selected.includes(d._id) && <Check className="h-3 w-3 text-white" />}
                  </span>
                  <FileText className="h-4 w-4 shrink-0 text-slate-500" />
                  <span className="truncate text-slate-200">{d.filename}</span>
                </button>
              ))}
            </div>
          )}
          {selected.length > 0 && (
            <button onClick={() => onChange([])} className="mt-1 w-full rounded-lg px-3 py-2 text-left text-xs text-slate-400 hover:bg-white/[0.06]">
              Clear selection
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function Composer({
  value, onChange, onSend, onStop, streaming, format, onFormatChange,
  documents = [], selectedDocs = [], onSelectedDocsChange, placeholder, autoFocus,
}) {
  const textRef = useRef(null);
  const speech = useSpeechRecognition({
    onText: (text) => onChange((prev) => (prev ? `${prev.trimEnd()} ${text}` : text)),
  });

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

  useEffect(() => {
    if (autoFocus) textRef.current?.focus();
  }, [autoFocus]);

  const submit = () => {
    if (streaming || !value.trim()) return;
    if (speech.listening) speech.stop();
    onSend();
  };

  const selectedNames = documents.filter((d) => selectedDocs.includes(d._id));

  return (
    <div className="mx-auto w-full max-w-3xl">
      {(speech.error || speech.listening) && (
        <div className={`mb-2 flex items-center gap-2 rounded-xl px-3 py-2 text-xs animate-fade-in ${speech.error ? "border border-amber-500/30 bg-amber-500/10 text-amber-200" : "border border-white/10 bg-ink-800 text-slate-300"}`} role="status">
          {speech.error ? (
            <>
              <MicOff className="h-3.5 w-3.5" /> <span className="flex-1">{speech.error}</span>
              <button onClick={speech.clearError} aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button>
            </>
          ) : (
            <>
              <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" /></span>
              <span className="flex-1 truncate">Listening… {speech.interim && <em className="text-slate-500">{speech.interim}</em>}</span>
              <button onClick={speech.stop} className="font-medium text-white">Stop</button>
            </>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-white/10 bg-ink-800/90 p-2 shadow-soft backdrop-blur-xl transition focus-within:border-[color:var(--accent)]">
        {selectedNames.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-2 pt-1">
            {selectedNames.map((d) => (
              <span key={d._id} className="chip">
                <FileText className="h-3 w-3" /> <span className="max-w-[160px] truncate">{d.filename}</span>
                <button onClick={() => onSelectedDocsChange(selectedDocs.filter((x) => x !== d._id))} aria-label={`Remove ${d.filename}`}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={textRef}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          aria-label="Message"
          maxLength={4000}
          className="block max-h-[220px] w-full resize-none bg-transparent px-3 py-2.5 text-[15px] leading-6 text-white placeholder-slate-500 focus:outline-none"
        />
        <div className="flex items-center gap-1.5 px-1">
          <FormatSelector value={format} onChange={onFormatChange} />
          {onSelectedDocsChange && <DocumentPicker documents={documents} selected={selectedDocs} onChange={onSelectedDocsChange} />}
          <div className="flex-1" />
          <button
            type="button"
            onClick={speech.toggle}
            className={`icon-btn h-9 w-9 ${speech.listening ? "bg-red-500/15 text-red-300" : ""}`}
            title={speech.supported ? (speech.listening ? "Stop recording" : "Voice input") : "Voice input not supported in this browser"}
            aria-label={speech.listening ? "Stop voice input" : "Start voice input"}
            aria-pressed={speech.listening}
          >
            {speech.listening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          {streaming ? (
            <button onClick={onStop} className="grid h-9 w-9 place-items-center rounded-xl bg-white text-ink-900 transition hover:bg-slate-200" aria-label="Stop generating" title="Stop generating">
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              onClick={submit}
              disabled={!value.trim()}
              className="grid h-9 w-9 place-items-center rounded-xl text-white transition hover:brightness-110 disabled:opacity-30"
              style={{ background: "var(--accent)" }}
              aria-label="Send message"
              title="Send (Enter)"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      <p className="mt-2 hidden text-center text-[11px] text-slate-600 sm:block">Enter to send · Shift + Enter for a new line · AI can make mistakes</p>
    </div>
  );
}
