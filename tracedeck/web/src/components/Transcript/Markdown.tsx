import { memo, useEffect, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Assistant text: react-markdown + GFM, fenced code through shiki (loaded
 *  lazily, so the first paint never waits for the highlighter). */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="td-md text-[13px] leading-[var(--line-height-relaxed)] text-[var(--color-text-primary)]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const code = (typeof children === "string" ? children : Array.isArray(children) ? children.join("") : "").replace(/\n$/, "");
            const lang = /language-([\w+-]+)/.exec(className ?? "")?.[1];
            if (!lang && !code.includes("\n")) return <code className="td-code-inline">{children}</code>;
            return <CodeBlock code={code} lang={lang ?? "text"} />;
          },
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer" className="text-[var(--color-text-link)] hover:underline">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});

const htmlCache = new Map<string, string>();

export function CodeBlock({ code, lang }: { code: string; lang: string }): ReactNode {
  const cacheKey = `${lang}\u0000${code}`;
  const [html, setHtml] = useState<string | null>(() => htmlCache.get(cacheKey) ?? null);

  useEffect(() => {
    if (htmlCache.has(cacheKey)) return;
    let cancelled = false;
    void import("shiki")
      .then(({ codeToHtml }) => codeToHtml(code, { lang, theme: "github-dark-default" }).catch(() => codeToHtml(code, { lang: "text", theme: "github-dark-default" })))
      .then((out) => {
        htmlCache.set(cacheKey, out);
        if (!cancelled) setHtml(out);
      })
      .catch(() => {
        /* keep the plain fallback */
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, code, lang]);

  if (html) return <div className="td-shiki my-2 overflow-auto rounded-[var(--border-radius-md)] text-[12px]" dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <pre className="my-2 overflow-auto rounded-[var(--border-radius-md)] bg-[var(--color-bg-tertiary)] p-3 font-mono text-[12px] text-[var(--color-text-secondary)]">
      <code>{code}</code>
    </pre>
  );
}
