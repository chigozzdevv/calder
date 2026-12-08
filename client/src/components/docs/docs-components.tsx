import React from "react";
import Link from "next/link";

export function DocsPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <article className="min-w-0 max-w-[820px] space-y-9 pb-12">
      <header className="border-b border-[#232336] pb-6">
        <h1 className="font-heading text-[30px] leading-tight font-medium tracking-[-0.03em] text-[#F3F4F8] sm:text-[38px]">
          {title}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-[#9c9cb4]">{description}</p>
      </header>
      {children}
    </article>
  );
}

export function DocsSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 space-y-3">
      <h2 className="text-lg font-medium tracking-[-0.01em] text-[#F3F4F8]">{title}</h2>
      <div className="space-y-3 text-[13px] leading-6 text-[#a7a7bd]">{children}</div>
    </section>
  );
}

export function DocsNotice({ children }: { children: React.ReactNode }) {
  return (
    <aside className="rounded-lg border border-[#33324a] bg-[#171725] px-4 py-3 text-[12px] leading-5 text-[#b8b8cb]">
      {children}
    </aside>
  );
}

export function DocsCode({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-lg border border-[#2b2b42] bg-[#10101b] p-4 font-mono-num text-xs leading-5 text-[#d6d6e6]">
      <code>{children}</code>
    </pre>
  );
}

export function DocsInlineCode({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-white/[0.06] px-1 py-0.5 font-mono-num text-[0.9em] text-[#d6d6e6]">{children}</code>;
}

export function DocsStep({
  number,
  title,
  children,
}: {
  number: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#38374f] text-[10px] font-medium text-[#EA6A32]">
        {number}
      </span>
      <div className="min-w-0">
        <h3 className="text-[13px] font-medium leading-5 text-[#F3F4F8]">{title}</h3>
        <div className="mt-1 text-[12px] leading-5 text-[#9c9cb4]">{children}</div>
      </div>
    </li>
  );
}

export function DocsNext({
  href,
  label,
  detail,
}: {
  href: string;
  label: string;
  detail: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center justify-between gap-4 rounded-lg border border-[#2b2b42] bg-[#171725] px-4 py-3 transition-colors hover:border-[#49486c]"
    >
      <span>
        <span className="block text-[13px] font-medium text-[#F3F4F8]">{label}</span>
        <span className="mt-0.5 block text-[11px] leading-5 text-[#85859f]">{detail}</span>
      </span>
      <span aria-hidden="true" className="text-[#EA6A32] transition-transform group-hover:translate-x-0.5">→</span>
    </Link>
  );
}
