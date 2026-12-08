import React from "react";
import { Menu } from "lucide-react";
import { useLayout } from "../layouts/AppLayout";

export default function PageHeader({ icon: Icon, title, subtitle, actions }) {
  const { openSidebar } = useLayout();
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] bg-ink-900/70 px-4 py-4 backdrop-blur-xl md:px-8 md:py-5">
      <button onClick={openSidebar} className="icon-btn md:hidden" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
      {Icon && <div className="hidden h-10 w-10 place-items-center rounded-xl bg-violet-500/10 text-violet-300 sm:grid"><Icon className="h-5 w-5" /></div>}
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-xl font-bold text-white">{title}</h1>
        {subtitle && <p className="text-sm text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}
