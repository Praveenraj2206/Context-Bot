import React from "react";
import { Link } from "react-router-dom";
import { Brain, FileText, Sparkles } from "lucide-react";
import { Logo } from "./ui";

const POINTS = [
  { icon: Sparkles, title: "Seven expert contexts", text: "Coding, math, mentor, love and more — each with its own personality." },
  { icon: FileText, title: "Chat with your documents", text: "Answers grounded in your PDFs and notes, with page citations." },
  { icon: Brain, title: "Remembers what matters", text: "Private memory that makes every conversation feel continuous." },
];

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-[100dvh] bg-ink-900 lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden border-r border-white/[0.06] lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_30%_20%,rgba(139,124,246,.25),transparent),radial-gradient(50%_40%_at_80%_80%,rgba(56,189,248,.15),transparent)]" />
        <div className="absolute inset-0 opacity-[0.06]" style={{ backgroundImage: "url(/backgrounds/generic.svg)", backgroundSize: "600px" }} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Link to="/"><Logo size={36} /></Link>
          <div>
            <h2 className="max-w-md font-display text-4xl font-bold leading-tight text-white">
              The assistant that <span className="gradient-text">understands your context.</span>
            </h2>
            <div className="mt-10 space-y-5">
              {POINTS.map(({ icon: Icon, title, text }) => (
                <div key={title} className="flex gap-4">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-violet-300"><Icon className="h-5 w-5" /></div>
                  <div>
                    <p className="font-medium text-white">{title}</p>
                    <p className="text-sm text-slate-400">{text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-600">© {new Date().getFullYear()} ContextBot</p>
        </div>
      </div>

      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm animate-fade-up">
          <Link to="/" className="mb-10 inline-block lg:hidden"><Logo size={34} /></Link>
          <h1 className="font-display text-3xl font-bold text-white">{title}</h1>
          <p className="mt-2 text-sm text-slate-400">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <div className="mt-8 text-center text-sm text-slate-400">{footer}</div>
        </div>
      </div>
    </div>
  );
}
