import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { docContent } from "@/components/docs/content";
import { PageNav } from "@/components/docs/page-nav";
import { docKey, findDoc, pages } from "@/components/docs/source";
import { DocsToc } from "@/components/docs/toc";

type Props = { params: Promise<{ slug?: string[] }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return pages.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findDoc((await params).slug);
  if (!page) notFound();
  return {
    title: page.slug.length ? `${page.title} · Calder Docs` : "Calder Docs",
    description: page.description,
  };
}

export default async function DocPage({ params }: Props) {
  const page = findDoc((await params).slug);
  if (!page) notFound();
  const Body = docContent[docKey(page.slug)];
  if (!Body) notFound();

  return (
    <div className="flex gap-12">
      <article className="min-w-0 max-w-[780px] flex-1 pb-16">
        <header className="mb-8">
          <h1 className="font-heading text-[32px] leading-tight font-medium tracking-[-0.03em] text-[#F3F4F8] sm:text-[36px]">
            {page.title}
          </h1>
          <p className="mt-3 text-[16px] leading-7 text-[#aab0c4]">{page.description}</p>
        </header>
        <div data-docs-body>
          <Body />
        </div>
        <PageNav page={page} />
      </article>
      <aside className="hidden w-[200px] shrink-0 xl:block">
        <div className="sticky top-14 max-h-[calc(100vh-3.5rem)] overflow-y-auto py-2">
          <DocsToc />
        </div>
      </aside>
    </div>
  );
}
