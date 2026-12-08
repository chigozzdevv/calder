"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

type Heading = { id: string; text: string; depth: number };

export function DocsToc() {
  const pathname = usePathname();
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const elements = Array.from(document.querySelectorAll<HTMLElement>("[data-docs-body] :is(h2, h3)[id]"));
    setHeadings(
      elements.map((element) => ({
        id: element.id,
        text: element.textContent ?? "",
        depth: element.tagName === "H3" ? 3 : 2,
      })),
    );
    setActive(elements[0]?.id ?? null);
    if (!elements.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const first = entries.find((entry) => entry.isIntersecting);
        if (first) setActive(first.target.id);
      },
      { rootMargin: "-80px 0px -70% 0px" },
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [pathname]);

  if (!headings.length) return null;

  return (
    <nav aria-label="On this page" className="text-[13px]">
      <p className="mb-2 font-medium text-[#F3F4F8]">On this page</p>
      <ul className="space-y-1.5 border-l border-[#26263a]">
        {headings.map((heading) => (
          <li key={heading.id}>
            <a
              href={`#${heading.id}`}
              className={`-ml-px block border-l py-0.5 transition-colors ${heading.depth === 3 ? "pl-6" : "pl-3"} ${
                active === heading.id
                  ? "border-[#EA6A32] text-[#F3F4F8]"
                  : "border-transparent text-[#8d8da6] hover:text-[#F3F4F8]"
              }`}
            >
              {heading.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
