import React, { useState } from "react";

/**
 * Single-series bar chart (no legend needed). Thin bars with 4px rounded
 * data-ends anchored to the baseline, recessive grid, per-bar hover tooltip,
 * and an accessible table fallback for screen readers.
 */
export default function BarChart({ data, valueKey, label, color = "#8b7cf6", height = 160, format = (v) => v.toLocaleString() }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...data.map((d) => d[valueKey]));
  const niceMax = (() => {
    const pow = 10 ** Math.floor(Math.log10(max));
    return Math.ceil(max / pow) * pow;
  })();
  const ticks = [0, niceMax / 2, niceMax];
  const W = 100 / data.length;

  return (
    <figure className="relative">
      <figcaption className="sr-only">{label}</figcaption>
      <div className="flex gap-2">
        <div className="flex flex-col justify-between py-0 text-right text-[10px] text-slate-500" style={{ height }}>
          {[...ticks].reverse().map((t) => <span key={t}>{format(t)}</span>)}
        </div>
        <div className="relative flex-1" style={{ height }} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 border-t border-white/[0.05]" style={{ bottom: `${(t / niceMax) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex items-end">
            {data.map((d, i) => {
              const h = (d[valueKey] / niceMax) * 100;
              return (
                <div key={d.date} className="relative flex h-full items-end justify-center" style={{ width: `${W}%`, padding: "0 1px" }} onMouseEnter={() => setHover(i)}>
                  <div
                    className="w-full max-w-[22px] rounded-t transition-opacity"
                    style={{ height: `${Math.max(h, d[valueKey] ? 2 : 0)}%`, background: color, opacity: hover === null || hover === i ? 1 : 0.45 }}
                  />
                </div>
              );
            })}
          </div>
          {hover !== null && (
            <div
              className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-white/10 bg-ink-700 px-2.5 py-1.5 text-xs shadow-soft"
              style={{ left: `${(hover + 0.5) * W}%` }}
            >
              <span className="text-slate-400">{new Date(data[hover].date + "T00:00:00").toLocaleDateString([], { month: "short", day: "numeric" })}</span>
              <span className="ml-2 font-semibold text-white">{format(data[hover][valueKey])}</span>
            </div>
          )}
        </div>
      </div>
      <div className="ml-8 mt-1.5 flex justify-between text-[10px] text-slate-500">
        <span>{new Date(data[0].date + "T00:00:00").toLocaleDateString([], { month: "short", day: "numeric" })}</span>
        <span>Today</span>
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {data.map((d) => <tr key={d.date}><th>{d.date}</th><td>{d[valueKey]}</td></tr>)}
        </tbody>
      </table>
    </figure>
  );
}
