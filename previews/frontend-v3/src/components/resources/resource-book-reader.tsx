import { ArrowLeft, ArrowRight, ChevronDown, Download, LockKeyhole } from "lucide-react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import type { ComponentProps, ReactNode } from "react";
import { ArticleBody } from "@/components/blog/article-body";
import { ArticleHeading } from "@/components/blog/article-heading";
import { PublishedArticleIllustrations } from "@/components/blog/published-article-illustrations";
import { ReadingEntryScroll } from "@/components/layout/reading-entry-scroll";
import { PageHeader } from "@/components/ui/page-header";
import { Tag } from "@/components/ui/tag";
import { sansphaseLinks } from "@/data/sansphase";
import { Link } from "@/i18n/navigation";
import { isClassicalBook, type ClassicalScanPage } from "@/lib/classical-book-layout";
import type { daoDeJingSections } from "@/lib/dao-de-jing-reading";
import { PUBLISHED_BOOK_BODY_ID } from "@/lib/site-book-position";
import { cn, formatDate } from "@/lib/utils";
import { BookDirectoryPane, type BookDirectorySection } from "./book-directory-pane";
import { ClassicalScanPane } from "./classical-scan-pane";
import { ClassicalScanVisibility } from "./classical-scan-visibility";
import { ContinuousBookContent, ContinuousBookDirectory, ContinuousBookParts } from "./continuous-book-parts";
import { ActiveBookPartContent, PublishedBookChapterParts, type InitialBookPart } from "./published-book-chapter-parts";
import { PublishedBookReadingTools, type PublishedBookReading } from "./published-book-reading-tools";
import "./classical-book-reader.css";

type ReaderChapter = { id: string; href: string; title: string; summary?: string; number?: number; locked?: boolean; requiresVip?: boolean };
type ReaderBook = {
  href: string;
  title: string;
  summary: string;
  overview?: string;
  category: string;
  vipOnly: boolean;
  trialChapterCount?: number;
  chapters: readonly ReaderChapter[];
};
type ChapterHeading = Pick<ComponentProps<typeof ArticleHeading>, "author" | "cover" | "readingMinutes"> & {
  bookPublicationDate?: string;
};
const chapterLink = "flex min-h-11 items-center gap-2 rounded-lg border border-transparent px-3 py-2 text-sm text-muted transition-colors hover:text-fg aria-[current=page]:border-accent/30 aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent";
const classicalScanPaneId = "classical-scan-pane";
const bookReadingToolLabels = [
  "resumeReading", "bookmarks", "toggleBookmark", "localBookmarks", "removeBookmark",
  "noBookmarks", "bookmarksUnavailable", "positionMoved",
] as const;

async function BookReadingToolsLocale({ children }: { children: ReactNode }) {
  const { Library } = await getMessages();
  const messages = Object.fromEntries(bookReadingToolLabels.map((key) => [key, Library[key]]));
  return <NextIntlClientProvider messages={{ Library: messages }}>{children}</NextIntlClientProvider>;
}

export async function ResourceBookReader({ book, chapterIndex, chapterHeading, body, download, cover, draft = false, published = false, bookDownload, reading, subsections, vipAccess, localSample = false, scanPages = [], initialPart, continuousSections }: {
  book: ReaderBook;
  chapterIndex: number;
  chapterHeading?: ChapterHeading;
  body?: ReactNode;
  download?: string;
  cover?: ReactNode;
  draft?: boolean;
  published?: boolean;
  bookDownload?: string;
  reading?: PublishedBookReading;
  subsections?: readonly BookDirectorySection[];
  vipAccess?: ReactNode;
  localSample?: boolean;
  scanPages?: readonly ClassicalScanPage[];
  initialPart?: InitialBookPart;
  continuousSections?: typeof daoDeJingSections;
}) {
  const chapter = book.chapters[chapterIndex];
  const previous = book.chapters[chapterIndex - 1];
  const next = book.chapters[chapterIndex + 1];
  const [t, locale] = await Promise.all([getTranslations("Library"), getLocale()]);
  const bookPublicationDate = chapterHeading?.bookPublicationDate;
  const hasTrial = Boolean(book.trialChapterCount);
  const classical = !localSample && isClassicalBook(book.category);
  const comparison = classical && chapter && !chapter.locked;
  const continuous = Boolean(continuousSections);

  function chapterAccessLabel(item: ReaderChapter) {
    if (!hasTrial) return null;
    return (
      <span className="ms-auto inline-flex shrink-0 items-center gap-1 text-xs text-muted">
        {item.locked && <LockKeyhole aria-hidden className="size-3" />}
        {t(item.requiresVip ? "vip" : "trialChapter")}
      </span>
    );
  }

  const layout = (
    <>
      <ReadingEntryScroll positioned={Boolean(reading?.target || (reading?.part ?? 0) > 0)} comparison={Boolean(comparison)} />
      {(!chapter || localSample) && (
        <PageHeader
          eyebrow={t(draft ? "draftPreview" : published ? "navTitle" : "sample")}
          title={book.title}
          body={book.summary}
          className={localSample ? "reading-sample-book-banner pt-28 sm:pt-32" : "pt-28 sm:pt-32"}
        />
      )}
      <div className={cn("container-x pb-12 sm:pb-16", chapter && !localSample ? "pt-24 sm:pt-28" : "pt-5")} data-reader-parent={draft ? undefined : chapter && !continuous ? book.href : sansphaseLinks.resources} data-reading-sample-container={localSample || undefined} data-classical-workspace={comparison ? "" : undefined}>
        <div className={cn("mx-auto", chapter && (classical || localSample) && !comparison && "max-w-[68rem]")}>
        <Link href={chapter && !draft && !continuous ? book.href : sansphaseLinks.resources} prefetch={false} data-reading-sample-back={localSample || undefined} className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm text-muted hover:text-accent">
          <ArrowLeft aria-hidden className="size-4" />
          {t(chapter && !draft && !continuous ? "overview" : "back")}
        </Link>
        <div className="grid items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8" data-reading-sample-grid={localSample || undefined} data-classical-grid={comparison ? "" : undefined}>
          <nav aria-label={t("chapters")} id={localSample ? "sample-book-directory" : undefined} className="rounded-2xl border border-line bg-bg-elevated p-4 lg:sticky lg:top-28 lg:flex lg:max-h-[calc(100dvh-8rem)] lg:flex-col">
            <BookDirectoryPane
              key={classical ? chapter?.id ?? "overview" : undefined}
              chapterId={continuous ? undefined : chapter?.id}
              headings={subsections}
              title={t("chapters")}
              collapsible={classical}
              headingAction={comparison ? <ClassicalScanVisibility paneId={classicalScanPaneId} show={t("scanShow")} hide={t("scanHide")} /> : undefined}
            >
              {continuous ? <ContinuousBookDirectory className={cn(chapterLink, "w-full text-start")} /> : <>
              <Link href={book.href} prefetch={false} aria-current={!chapter ? "page" : undefined} className={chapterLink}>
                {t("overview")}
              </Link>
              <ol>
                {book.chapters.map((item, index) => (
                  <li key={item.id}>
                    <Link href={item.href} prefetch={false} aria-current={chapter?.id === item.id ? "page" : undefined} data-section-chapter={item.id} className={chapterLink}>
                      <span className="w-5 shrink-0 font-mono text-xs text-muted">{String(index + 1).padStart(2, "0")}</span>
                      <span className="min-w-0">{item.title}</span>
                      {chapterAccessLabel(item)}
                    </Link>
                    {chapter?.id === item.id && Boolean(subsections?.length) && (
                      <details open className="group/sections ms-5 border-s border-line ps-3">
                        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 text-xs font-medium text-muted hover:text-accent [&::-webkit-details-marker]:hidden">
                          <ChevronDown aria-hidden className="size-3 transition-transform group-open/sections:rotate-180" />
                          {t("subsections")}
                        </summary>
                        <ul className="pb-2" data-section-headings={item.id}>
                          {subsections?.map((section, index) => (
                            <li key={`${section.href}:${index}`} className={section.level > 2 ? "ps-3" : undefined}>
                              <Link href={section.href} prefetch={false} scroll={false} data-section-heading className="block rounded-md px-1.5 py-2 text-xs leading-5 text-muted hover:text-accent aria-[current=location]:bg-accent-soft aria-[current=location]:text-accent">
                                {section.title}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ol>
              </>}
            </BookDirectoryPane>
          </nav>

          {comparison && (
            <ClassicalScanPane key={`${chapter.id}:${reading?.revision ?? ""}`} id={classicalScanPaneId} pages={scanPages} labels={{
              title: t("scanTitle"),
              empty: t("scanPending"),
              previous: t("scanPrevious"),
              next: t("scanNext"),
              loaded: t("scanLoaded"),
            }} />
          )}

          <article data-article-reader={chapter ? "" : undefined} className="article-reader-surface" data-reading-sample-article={localSample || undefined} tabIndex={comparison ? 0 : undefined} data-lenis-prevent={comparison ? "" : undefined}>
            {chapter ? (
              <ArticleHeading
                title={continuous ? book.title : chapter.title}
                locale={locale}
                cover={classical ? undefined : chapterHeading?.cover}
                author={chapterHeading?.author}
                readingMinutes={chapterHeading?.readingMinutes}
                context={(
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                    {draft && <Tag>{t("draftPreview")}</Tag>}
                    {!continuous && <Link href={book.href} prefetch={false} className="min-w-0 rounded-md border border-line px-2.5 py-1 text-fg transition-colors hover:border-accent/50 hover:text-accent">
                      {book.title}<span aria-hidden> · </span>
                      {chapter.number ? t("numberedChapter", { number: chapter.number }) : t("chapterDirectoryEntry", { number: chapterIndex + 1 })}
                    </Link>}
                    {bookPublicationDate && (
                      <time dateTime={bookPublicationDate} className="tabular-nums">
                        {t("bookPublicationDate", { date: formatDate(bookPublicationDate, locale) })}
                      </time>
                    )}
                  </div>
                )}
              />
            ) : <h2 className="text-pretty font-display text-2xl font-semibold tracking-tight">{t("overview")}</h2>}
            {reading && !chapter?.locked && (
              <BookReadingToolsLocale>
                <PublishedBookReadingTools key={reading.key} reading={reading} chapter={chapter} chapters={book.chapters} continuous={continuous} />
              </BookReadingToolsLocale>
            )}
            {chapter?.locked ? (
              <div className="mt-6">{vipAccess}</div>
            ) : chapter ? (
              <>
                {continuous && bookDownload && (
                  <a href={bookDownload} download className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-accent hover:underline">
                    <Download aria-hidden className="size-4" /> {t("downloadBook")}
                  </a>
                )}
                <ArticleBody id={reading ? PUBLISHED_BOOK_BODY_ID : undefined} className="[&_tr>*:first-child]:whitespace-nowrap">
                  {continuous ? <ContinuousBookContent /> : initialPart ? <ActiveBookPartContent labels={{
                    earlier: t("loadEarlierPart"), later: t("loadLaterPart"), loading: t("loadingPart"), retry: t("retryPart"),
                    reload: t("reloadChapter"), "sign-in": t("signInRequired"), "vip-required": t("vipRequired"), changed: t("editionChanged"),
                  }} /> : body}
                </ArticleBody>
                {reading && !comparison && <PublishedArticleIllustrations key={`${book.href}/${chapter.id}?part=${reading.part}&revision=${reading.revision}`} bodyId={PUBLISHED_BOOK_BODY_ID} localSample={localSample} observeChanges={Boolean(initialPart)} />}
                {download && (
                  <a href={download} download className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-accent hover:underline">
                    <Download aria-hidden className="size-4" /> {t("downloadChapter")}
                  </a>
                )}
              </>
            ) : (
              <>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Tag>{book.category}</Tag>
                  <Tag>{t("chaptersCount", { count: book.chapters.length })}</Tag>
                  {book.vipOnly && <Tag tone="accent">{t(hasTrial ? "vipTrial" : published ? "vip" : "vipDemo")}</Tag>}
                </div>
                {book.overview && <p className="mt-4 max-w-2xl text-pretty text-sm leading-7 text-muted">{book.overview}</p>}
                {cover}
                {bookDownload && (
                  <a href={bookDownload} download className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-accent hover:underline">
                    <Download aria-hidden className="size-4" /> {t("downloadBook")}
                  </a>
                )}
                <ol className="mt-6 grid gap-3">
                  {book.chapters.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href} prefetch={false} className="group block rounded-xl border border-line px-4 py-3 hover:border-accent/40">
                        <span className="flex items-center gap-2">
                          <span className="min-w-0 font-medium group-hover:text-accent">{item.title}</span>
                          {chapterAccessLabel(item)}
                        </span>
                        {item.summary && <span className="mt-1 block text-sm leading-6 text-muted">{item.summary}</span>}
                      </Link>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {!continuous && <nav aria-label={t("chapterNavigation")} className="mt-7 flex flex-wrap justify-between gap-x-6 gap-y-2 border-t border-line pt-4 text-sm">
              {chapter && (
                <Link href={previous?.href ?? book.href} prefetch={false} className="inline-flex min-h-11 items-center gap-2 text-muted hover:text-accent">
                  <ArrowLeft aria-hidden className="size-4" /> {previous ? t("previous") : t("overview")}
                </Link>
              )}
              {next && (
                <Link href={next.href} prefetch={false} className="ml-auto inline-flex min-h-11 items-center gap-2 text-accent hover:underline">
                  {chapter ? t(next.locked ? "nextVipChapter" : "next") : t("start")} <ArrowRight aria-hidden className="size-4" />
                </Link>
              )}
            </nav>}
          </article>
        </div>
        </div>
      </div>
    </>
  );

  const reader = classical ? (
    <div data-classical-reader>{layout}</div>
  ) : layout;
  if (continuousSections && initialPart) return (
    <ContinuousBookParts key={`${initialPart.slug}/${initialPart.chapter}/${initialPart.revision}/${reading?.target?.block ?? ""}/${reading?.target?.offset ?? ""}`} initial={initialPart}
      chapters={book.chapters.map(({ id, title }) => ({ id, title }))}
      book={{ chapterIndex, sections: continuousSections.map(({ start, label }) => ({ start, label: t(label) })) }}
      labels={{ loading: t("loadingPart"), retry: t("retryPart"), reload: t("reloadChapter"),
        "sign-in": t("signInRequired"), "vip-required": t("vipRequired"), changed: t("editionChanged") }}>
      {reader}
    </ContinuousBookParts>
  );
  return initialPart ? (
    <PublishedBookChapterParts key={`${initialPart.slug}/${initialPart.chapter}/${initialPart.revision}/${initialPart.index}`} initial={initialPart} classical={classical}>
      {reader}
    </PublishedBookChapterParts>
  ) : reader;
}
