import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import { notFound } from "next/navigation";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ReadingEntryScroll } from "@/components/layout/reading-entry-scroll";
import { BookVipAccess } from "@/components/resources/book-vip-access";
import { ResourceAccessMessage } from "@/components/resources/resource-access-message";
import { ResourceBookReader } from "@/components/resources/resource-book-reader";
import { PageHeader } from "@/components/ui/page-header";
import { localize } from "@/data/sansphase";
import { bookCategories, demoBooks, demoChapterDownload, resolveDemoBook, type BookChapter, type DemoBook } from "@/data/sansphase-library";
import { localizedPath } from "@/i18n/paths";
import { routing } from "@/i18n/routing";
import { bookChapterReadingTime } from "@/lib/book-reading-time";
import { isClassicalBook, prepareClassicalBookLayout } from "@/lib/classical-book-layout";
import { daoDeJingSections, isDaoDeJingContinuous } from "@/lib/dao-de-jing-reading";
import { renderMdx } from "@/lib/mdx";
import { sansphasePageMetadata } from "@/lib/sansphase-page-metadata";
import { siteBackendOrigin } from "@/lib/site-backend";
import { siteBookPosition, siteBookPositionQuery } from "@/lib/site-book-position";
import { readSiteBook, readSiteBookPart } from "@/lib/site-books";
import { readingTime } from "@/lib/utils";
import { getTranslations } from "next-intl/server";

type Params = { locale: string; book: string; chapter?: string[] };
type ReadingSearch = { part?: string | string[]; block?: string | string[]; offset?: string | string[] };
type Props = { params: Promise<Params>; searchParams: Promise<ReadingSearch> };

export const dynamic = "force-dynamic";

function findBook({ book, chapter }: Params) {
  const selected = resolveDemoBook(book, chapter);
  if (!selected) notFound();
  return selected;
}

export function generateStaticParams() {
  if (siteBackendOrigin()) return [];
  return routing.locales.flatMap((locale) =>
    demoBooks.flatMap((book) => [[], ...book.chapters.map(({ id }) => [id])]
      .map((chapter) => ({ locale, book: book.slug, chapter }))),
  );
}

function chapterHref(book: DemoBook, chapter?: BookChapter) {
  return chapter ? `${book.href}/${chapter.id}` : book.href;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const values = await params;
  const { locale } = values;
  if (siteBackendOrigin()) {
    const t = await getTranslations({ locale, namespace: "Library" });
    return { title: t("navTitle"), robots: { index: false, follow: false } };
  }
  const { book, chapter } = findBook(values);
  const item = chapter ?? book;
  return sansphasePageMetadata(locale, chapterHref(book, chapter), localize(item.title, locale), localize(item.summary, locale));
}

export default async function ResourceBookPage({ params, searchParams }: Props) {
  const [values, search] = await Promise.all([params, searchParams]);
  const origin = siteBackendOrigin();
  if (origin) return <PublishedBookPage origin={origin} values={values} search={search} />;
  const { locale } = values;
  const { book, chapter, chapterIndex } = findBook(values);
  const download = chapter && demoChapterDownload(book.slug, chapter.id, locale);
  const markdown = download && (await readFile(join(process.cwd(), "public", download.slice(1)), "utf8"))
    .replace(/^# [^\r\n]+\r?\n(?:\r?\n)?/u, "");
  const body = markdown && await renderMdx(markdown);

  return <ResourceBookReader chapterIndex={chapterIndex} body={body} download={download} chapterHeading={chapter ? {
    cover: { ...book.cover, alt: localize(book.title, locale) },
    bookPublicationDate: book.date,
    readingMinutes: markdown?.trim() ? readingTime(markdown, locale) : null,
  } : undefined} book={{
    href: book.href,
    title: localize(book.title, locale),
    summary: localize(book.summary, locale),
    overview: localize(book.overview, locale),
    category: localize(bookCategories[book.category], locale),
    vipOnly: book.vipOnly,
    chapters: book.chapters.map((item, index) => ({
      id: item.id,
      number: index + 1,
      href: chapterHref(book, item),
      title: localize(item.title, locale),
      summary: localize(item.summary, locale),
    })),
  }} />;
}

async function PublishedBookPage({ origin, values, search }: {
  origin: string;
  values: Params;
  search: ReadingSearch;
}) {
  const { locale, book: slug, chapter: chapters = [] } = values;
  const { part, block, offset } = search;
  const requestedPosition = block !== undefined || offset !== undefined;
  const target = siteBookPosition(block, offset);
  const selectedId = chapters[0];
  if (chapters.length > 1 ||
    (part !== undefined && (typeof part !== "string" || !/^[1-9]\d{0,7}$/.test(part) || !selectedId)) ||
    (requestedPosition && (!target || part !== undefined || !selectedId))) notFound();
  const requestedPart = part === undefined ? 1 : Number(part);
  const bookPath = `/resources/${encodeURIComponent(slug)}`;
  const chapterPath = selectedId ? `${bookPath}/${encodeURIComponent(selectedId)}` : bookPath;
  const readingPath = target ? `${chapterPath}?${siteBookPositionQuery(target)}` : requestedPart === 1 ? chapterPath : `${chapterPath}?part=${requestedPart}`;
  const cookie = (await headers()).get("cookie");
  const result = await readSiteBook(origin, cookie, slug, selectedId ?? "");
  if (result.status === "missing") notFound();
  if (result.status !== "ready") {
    return <PublishedBookAccess origin={origin} cookie={cookie} locale={locale} state={result.status} returnTo={readingPath} title={result.status === "vip-required" ? result.book?.title : undefined} />;
  }

  const book = result.book;
  const chapterIndex = book.chapters.findIndex((item) => item.id === selectedId);
  if (selectedId && chapterIndex < 0) notFound();
  const continuous = isDaoDeJingContinuous(slug, book);
  const selected = chapterIndex < 0 ? undefined : book.chapters[chapterIndex];
  let readable = selected && !selected.locked ? selected : undefined;
  if (continuous && !selected) {
    // The overview omits all fragment counts. Resolve only the starting chapter.
    const start = await readSiteBook(origin, cookie, slug, book.chapters[0].id);
    const first = start.status === "ready" && start.book.revision === book.revision ? start.book.chapters[0] : undefined;
    if (first?.parts === 1 && !first.locked && !first.requiresVip) readable = first;
  }
  if (readable && requestedPart > readable.parts) notFound();
  const chapterResult = readable
    ? await readSiteBookPart(origin, cookie, slug, book.revision, readable, target ?? requestedPart - 1)
    : undefined;
  if (chapterResult && chapterResult.status !== "ready" && (chapterResult.status !== "vip-required" || !book.trialChapterCount)) {
    const { status } = chapterResult;
    return <PublishedBookAccess origin={origin} cookie={cookie} locale={locale} state={status} returnTo={status === "changed" ? chapterPath : readingPath} title={book.title} />;
  }
  const chapter = chapterResult?.status === "ready" ? chapterResult : undefined;
  let followingHtml: string | undefined;
  if (chapter?.part === 0 && readable && readable.parts > 1 && !continuous &&
    part === undefined && !requestedPosition && isClassicalBook(book.category)) {
    const opening = prepareClassicalBookLayout([chapter.html]);
    if (opening.scans.length && !opening.hasReadingText) {
      // A long scan group can fill the first part before its paragraph. Keep
      // the opening usable with just the next authorized part of this chapter.
      const following = await readSiteBookPart(origin, cookie, slug, book.revision, readable, 1).catch(() => undefined);
      if (following?.status === "ready") followingHtml = following.html;
    }
  }
  const chapterLocked = Boolean(selected?.locked || chapterResult?.status === "vip-required");
  const bookCover = book.cover ? {
    src: book.cover, width: book.coverSize?.width ?? 960, height: book.coverSize?.height ?? 540, unoptimized: true,
  } : undefined;
  const sections = continuous && chapter ? daoDeJingSections : undefined;
  return <ResourceBookReader
    published
    continuousSections={sections}
    initialPart={chapter && readable ? { slug, chapter: readable.id, revision: book.revision, index: chapter.part, count: readable.parts, html: chapter.html, followingHtml } : undefined}
    reading={chapterLocked ? undefined : { key: book.readingKey, revision: book.revision, part: chapter?.part, target: target ?? undefined, relocated: chapter?.relocated }}
    chapterIndex={sections ? Math.max(0, chapterIndex) : chapterIndex}
    vipAccess={chapterLocked ? <BookVipAccess origin={origin} cookie={cookie} chapter returnTo={localizedPath(locale, readingPath)} /> : undefined}
    chapterHeading={selected || sections ? {
      cover: bookCover && { ...bookCover, alt: book.title },
      bookPublicationDate: book.date,
      readingMinutes: !sections && chapter && readable?.parts === 1 ? bookChapterReadingTime([chapter.html], locale) : undefined,
    } : undefined}
    subsections={chapterLocked ? undefined : selected?.headings.map((heading) => ({
      ...heading,
      href: `${chapterPath}?${siteBookPositionQuery(heading)}`,
    }))}
    bookDownload={book.download ?? undefined}
    cover={bookCover ? <Image {...bookCover} alt={book.title} className="mt-5 h-auto max-w-full rounded-xl" /> : undefined}
    book={{
      href: book.href,
      title: book.title,
      summary: book.description,
      category: book.category,
      vipOnly: book.vipOnly,
      trialChapterCount: book.trialChapterCount,
      chapters: book.chapters.map((item) => ({
        id: item.id,
        title: item.title,
        href: `${book.href}/${encodeURIComponent(item.id)}`,
        locked: item.locked || (item.id === selectedId && chapterLocked),
        requiresVip: item.requiresVip || (item.id === selectedId && chapterLocked),
      })),
    }}
  />;
}

async function PublishedBookAccess({ origin, cookie, locale, state, title, returnTo }: {
  origin: string;
  cookie: string | null;
  locale: string;
  state: "sign-in" | "vip-required" | "changed";
  title?: string;
  returnTo: string;
}) {
  const t = await getTranslations("Library");
  return <>
    <ReadingEntryScroll />
    <PageHeader eyebrow={t("navTitle")} title={t("chapters")} />
    <div className="container-x pb-12 pt-5 sm:pb-16">
      {state === "vip-required"
        ? <BookVipAccess origin={origin} cookie={cookie} returnTo={localizedPath(locale, returnTo)} bookTitle={title} />
        : <ResourceAccessMessage state={state} locale={locale} returnTo={returnTo} bookTitle={title} />}
    </div>
  </>;
}
