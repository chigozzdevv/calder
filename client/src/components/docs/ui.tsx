import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CopyButton } from "@/components/docs/copy-button";
import { highlight, languageLabel } from "@/components/docs/highlight";

function slugify(value: React.ReactNode): string {
  const text = React.Children.toArray(value)
    .map((child) => (typeof child === "string" || typeof child === "number" ? String(child) : ""))
    .join("");
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

export function H2({ id, children }: { id?: string; children: React.ReactNode }) {
  const anchor = id ?? slugify(children);
  return (
    <h2 id={anchor} className="group mt-12 mb-4 scroll-mt-20 text-[22px] font-medium tracking-[-0.02em] text-[#F3F4F8] first:mt-0">
      <a href={`#${anchor}`} className="no-underline">
        {children}
      </a>
    </h2>
  );
}

export function H3({ id, children }: { id?: string; children: React.ReactNode }) {
  const anchor = id ?? slugify(children);
  return (
    <h3 id={anchor} className="mt-8 mb-3 scroll-mt-20 text-[16px] font-medium text-[#F3F4F8]">
      {children}
    </h3>
  );
}

export function P({ children }: { children: React.ReactNode }) {
  return <p className="my-4 text-[15px] leading-7 text-[#c4c7d6]">{children}</p>;
}

export function C({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded-[5px] border border-[#2e2e46] bg-[#1d1c2f] px-[0.4em] py-[0.12em] font-mono text-[0.85em] break-words text-[#eceef5]">
      {children}
    </code>
  );
}

export function A({ href, children }: { href: string; children: React.ReactNode }) {
  const external = /^https?:\/\//.test(href);
  const className =
    "font-medium text-[#F3F4F8] underline decoration-[#EA6A32]/50 underline-offset-4 transition-colors hover:decoration-[#EA6A32]";
  if (external) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

export function Ul({ children }: { children: React.ReactNode }) {
  return (
    <ul className="my-4 list-disc space-y-2 pl-5 text-[15px] leading-7 text-[#c4c7d6] marker:text-[#6f6f8c]">
      {children}
    </ul>
  );
}

export function Ol({ children }: { children: React.ReactNode }) {
  return (
    <ol className="my-4 list-decimal space-y-2 pl-5 text-[15px] leading-7 text-[#c4c7d6] marker:text-[#8a97aa]">
      {children}
    </ol>
  );
}

export async function Code({ children, title, lang }: { children: string; title?: string; lang?: string }) {
  const code = children.replace(/^\n+|\s+$/g, "");
  const label = languageLabel(lang);
  const html = await highlight(code, lang);
  return (
    <figure className="docs-code my-5 overflow-hidden rounded-xl border border-[#2e2e46] bg-[#121220]">
      <figcaption className="flex h-10 items-center justify-between gap-3 border-b border-[#232336] bg-[#171725] pr-1.5 pl-4">
        <span className="min-w-0 truncate font-mono text-[12.5px] text-[#d6dae4]">{title ?? label}</span>
        <span className="flex shrink-0 items-center gap-2">
          {title && label ? <span className="text-[11px] font-medium tracking-wide text-[#8a97aa] uppercase">{label}</span> : null}
          <CopyButton value={code} />
        </span>
      </figcaption>
      <div dangerouslySetInnerHTML={{ __html: html }} />
    </figure>
  );
}

export function Table({ head, rows }: { head: React.ReactNode[]; rows: React.ReactNode[][] }) {
  return (
    <div className="my-5 overflow-x-auto rounded-xl border border-[#26263a]">
      <table className="w-full min-w-[520px] border-collapse text-left text-[14px]">
        <thead className="bg-[#171725] text-[12.5px] text-[#9ea3b8]">
          <tr>
            {head.map((cell, index) => (
              <th key={index} className="border-b border-[#26263a] px-4 py-2.5 font-medium">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-[#c4c7d6]">
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-[#1f1f30] last:border-b-0 align-top">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className={`px-4 py-2.5 leading-6 ${cellIndex === 0 ? "text-[#e4e4f0]" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Callout({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <aside className="my-5 rounded-xl border border-[#33324a] border-l-2 border-l-[#EA6A32] bg-[#161624] px-4 py-3 text-[14.5px] leading-6 text-[#c4c7d6]">
      {title ? <p className="mb-1 font-medium text-[#F3F4F8]">{title}</p> : null}
      <div className="[&>p]:my-0">{children}</div>
    </aside>
  );
}

export function Steps({ children }: { children: React.ReactNode }) {
  return <div className="docs-steps my-6 ml-3 border-l border-[#2b2b42] pl-7 [counter-reset:step]">{children}</div>;
}

export function Step({ title, children }: { title: string; children: React.ReactNode }) {
  const anchor = slugify(title);
  return (
    <section className="relative pb-6 [counter-increment:step] last:pb-0">
      <span
        aria-hidden="true"
        className="absolute top-0 -left-[42px] flex h-7 w-7 items-center justify-center rounded-full border border-[#38374f] bg-[#171725] font-mono text-[12px] text-[#EA6A32] before:content-[counter(step)]"
      />
      <h3 id={anchor} className="scroll-mt-20 pt-0.5 text-[16px] font-medium text-[#F3F4F8]">
        {title}
      </h3>
      <div className="[&>*:first-child]:mt-2">{children}</div>
    </section>
  );
}

export function Cards({ children }: { children: React.ReactNode }) {
  return <div className="my-5 grid gap-3 sm:grid-cols-2">{children}</div>;
}

export function Card({ href, title, children }: { href: string; title: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-1 rounded-xl border border-[#26263a] bg-[#141421] px-4 py-3 transition-colors hover:border-[#45445f] hover:bg-[#181827]"
    >
      <span className="flex items-center justify-between gap-2 text-[14px] font-medium text-[#F3F4F8]">
        {title}
        <ArrowRight className="h-3.5 w-3.5 text-[#6c6c88] transition-transform group-hover:translate-x-0.5 group-hover:text-[#EA6A32]" />
      </span>
      <span className="text-[13px] leading-5 text-[#9ea3b8]">{children}</span>
    </Link>
  );
}
