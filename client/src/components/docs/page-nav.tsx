import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { docHref, neighbours } from "@/components/docs/source";
import type { DocMeta } from "@/components/docs/source";

export function PageNav({ page }: { page: DocMeta }) {
  const { previous, next } = neighbours(page);
  if (!previous && !next) return null;

  return (
    <nav aria-label="Pages" className="mt-14 grid gap-3 border-t border-[#232336] pt-8 sm:grid-cols-2">
      {previous ? <NavLink page={previous} direction="previous" /> : null}
      {next ? <NavLink page={next} direction="next" /> : null}
    </nav>
  );
}

function NavLink({ page, direction }: { page: DocMeta; direction: "previous" | "next" }) {
  const isNext = direction === "next";
  const Arrow = isNext ? ArrowRight : ArrowLeft;

  return (
    <Link
      href={docHref(page)}
      className={`group flex flex-col gap-1 rounded-xl border border-[#26263a] px-4 py-3 transition-colors hover:border-[#45445f] hover:bg-[#151522] ${
        isNext ? "items-end text-end sm:col-start-2" : ""
      }`}
    >
      <span className="text-xs text-[#8d8da6]">{isNext ? "Next" : "Previous"}</span>
      <span className={`inline-flex items-center gap-1.5 text-sm font-medium text-[#F3F4F8] ${isNext ? "flex-row-reverse" : ""}`}>
        <Arrow
          className={`h-3.5 w-3.5 text-[#8d8da6] transition-transform group-hover:text-[#EA6A32] ${
            isNext ? "group-hover:translate-x-0.5" : "group-hover:-translate-x-0.5"
          }`}
        />
        {page.label ?? page.title}
      </span>
    </Link>
  );
}
