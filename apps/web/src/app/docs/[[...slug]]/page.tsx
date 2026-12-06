import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { DOCS } from "../content";

type Params = { params: Promise<{ slug?: string[] }> };

const find = async ({ params }: Params) => {
  const slug = (await params).slug?.join("/") ?? "";
  return { slug, doc: DOCS.find((d) => d.slug === slug) };
};

export function generateStaticParams() {
  return DOCS.map((d) => ({ slug: d.slug ? [d.slug] : [] }));
}

export async function generateMetadata(p: Params): Promise<Metadata> {
  const { doc } = await find(p);
  return doc ? { title: `${doc.title} · Docs`, description: doc.summary } : { title: "Docs" };
}

export default async function DocPage(p: Params) {
  const { doc } = await find(p);
  if (!doc) notFound();
  const i = DOCS.indexOf(doc);
  const prev = DOCS[i - 1];
  const next = DOCS[i + 1];
  return (
    <article>
      <div className="text-[12px] font-semibold tracking-[0.12em] text-forest uppercase">{doc.group}</div>
      <h1 className="font-display mt-2 text-[44px] leading-[1.05] tracking-tight text-ink">{doc.title}</h1>
      <p className="mt-3 text-[17px] text-muted">{doc.summary}</p>
      <div className="mt-6">{doc.body}</div>
      <nav className="mt-14 grid gap-3 border-t border-line pt-6 sm:grid-cols-2">
        {prev ? (
          <Link href={prev.slug ? `/docs/${prev.slug}` : "/docs"} className="rounded-xl border border-line p-4 transition hover:border-line-2 hover:bg-surface">
            <div className="flex items-center gap-1 text-[12px] text-muted">
              <ArrowLeft className="size-3" /> Previous
            </div>
            <div className="mt-1 font-medium text-ink">{prev.title}</div>
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link href={`/docs/${next.slug}`} className="rounded-xl border border-line p-4 text-right transition hover:border-line-2 hover:bg-surface">
            <div className="flex items-center justify-end gap-1 text-[12px] text-muted">
              Next <ArrowRight className="size-3" />
            </div>
            <div className="mt-1 font-medium text-ink">{next.title}</div>
          </Link>
        )}
      </nav>
    </article>
  );
}
