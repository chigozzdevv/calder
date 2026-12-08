"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { docHref, sections } from "@/components/docs/source";

const normalize = (url: string) => url.replace(/\/$/, "") || "/";

export function DocsSidebar() {
  const pathname = normalize(usePathname());

  return (
    <nav aria-label="Documentation">
      {sections.map((section) => (
        <div key={section.title} className="mt-6 first:mt-0">
          <p className="mb-1.5 px-2 text-[12.5px] font-semibold text-[#F3F4F8]">{section.title}</p>
          <ul>
            {section.pages.map((page) => {
              const href = docHref(page);
              const active = pathname === href;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`relative ms-1 block py-[5px] ps-4 pe-2 text-[13.5px] transition-colors before:absolute before:inset-y-1.5 before:start-0 before:w-0.5 before:rounded-full ${
                      active
                        ? "font-medium text-[#F3F4F8] before:bg-[#EA6A32]"
                        : "text-[#8d8da6] before:bg-[#26263a] hover:text-[#F3F4F8]"
                    }`}
                  >
                    {page.label ?? page.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function DocsMobileNav() {
  const pathname = normalize(usePathname());
  const current = sections.flatMap((section) => section.pages).find((page) => docHref(page) === pathname);

  return (
    <details key={pathname} className="group mb-6 rounded-xl border border-[#26263a] bg-[#141421] md:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[13.5px] text-[#F3F4F8]">
        <span>
          <span className="text-[#8d8da6]">Docs / </span>
          {current?.title ?? "Menu"}
        </span>
        <span aria-hidden="true" className="text-[#8d8da6] transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="max-h-[60vh] overflow-y-auto border-t border-[#26263a] px-2 py-4">
        <DocsSidebar />
      </div>
    </details>
  );
}
