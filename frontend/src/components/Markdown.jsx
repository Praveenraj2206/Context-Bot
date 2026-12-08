import React, { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";

function CodeBlock({ children, className }) {
  const [copied, setCopied] = useState(false);
  const lang = /language-(\w+)/.exec(className || "")?.[1];
  const text = String(children).replace(/\n$/, "");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <div className="group relative">
      <div className="flex items-center justify-between rounded-t-xl border border-b-0 border-white/10 bg-white/[0.03] px-4 py-1.5 text-[11px] uppercase tracking-wider text-slate-500">
        <span>{lang || "code"}</span>
        <button onClick={copy} className="flex items-center gap-1 normal-case tracking-normal text-slate-400 hover:text-white" aria-label="Copy code">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="!mt-0 !rounded-t-none">
        <code className={className}>{text}</code>
      </pre>
    </div>
  );
}

// Turn "[1]" citation markers into styled superscripts.
function withCitations(children, onCite) {
  return React.Children.map(children, (child) => {
    if (typeof child !== "string" || !onCite) return child;
    const parts = child.split(/(\[\d{1,2}\])/g);
    if (parts.length === 1) return child;
    return parts.map((part, i) => {
      const m = /^\[(\d{1,2})\]$/.exec(part);
      if (!m) return part;
      return (
        <button
          key={i}
          type="button"
          onClick={() => onCite(Number(m[1]))}
          className="mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-0.5 items-center justify-center rounded-md px-1 align-baseline text-[10px] font-semibold text-white"
          style={{ background: "color-mix(in srgb, var(--accent) 55%, transparent)" }}
          title={`Source ${m[1]}`}
        >
          {m[1]}
        </button>
      );
    });
  });
}

export default function Markdown({ children, onCite }) {
  const components = useMemo(() => {
    const cite = (Tag) =>
      function Cited({ node, children: kids, ...props }) {
        return <Tag {...props}>{withCitations(kids, onCite)}</Tag>;
      };
    return {
          code({ inline, className, children: kids, ...props }) {
            const isBlock = !inline && (/language-/.test(className || "") || String(kids).includes("\n"));
            return isBlock ? <CodeBlock className={className}>{kids}</CodeBlock> : <code {...props}>{kids}</code>;
          },
          pre: ({ children: kids }) => <>{kids}</>,
          table: ({ children: kids }) => (
            <div className="table-wrap">
              <table>{kids}</table>
            </div>
          ),
          a: ({ children: kids, ...props }) => (
            <a {...props} target="_blank" rel="noreferrer noopener">{kids}</a>
          ),
          p: cite("p"),
          li: cite("li"),
          td: cite("td"),
    };
  }, [onCite]);
  return (
    <div className="prose-chat">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children || ""}
      </ReactMarkdown>
    </div>
  );
}
