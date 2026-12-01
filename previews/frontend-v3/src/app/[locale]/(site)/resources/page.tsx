import type { Metadata } from "next";
import { headers } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";
import { BlogExplorer } from "@/components/blog/blog-explorer";
import { PostCard } from "@/components/blog/post-card";
import { ResourceAccessMessage } from "@/components/resources/resource-access-message";
import { PageHeader } from "@/components/ui/page-header";
import { localize, sansphaseLinks } from "@/data/sansphase";
import { bookCategories, demoBookMainCategories, demoBooks } from "@/data/sansphase-library";
import { githubGuidePath, githubGuidePublicationDate, githubGuideSlug } from "@/lib/resource-center-guide";
import { sansphasePageMetadata } from "@/lib/sansphase-page-metadata";
import { siteBackendOrigin } from "@/lib/site-backend";
import { readSiteBooks } from "@/lib/site-books";
import { readSiteCatalogSummary } from "@/lib/site-catalog";
import "../blog/[slug]/post-fx.css";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Library" });
  const integrated = Boolean(siteBackendOrigin());
  return { ...sansphasePageMetadata(locale, sansphaseLinks.resources, t("navTitle"), t(integrated ? "publishedIntro" : "intro")),
    ...(integrated ? { robots: { index: false, follow: false } } : {}) };
}

export default async function ResourcesPage() {
  const [locale, t] = await Promise.all([getLocale(), getTranslations("Library")]);
  const origin = siteBackendOrigin();
  const cookie = origin ? (await headers()).get("cookie") : null;
  const [catalogue, article] = origin ? await Promise.all([
    readSiteBooks(origin, cookie),
    readSiteCatalogSummary(origin, "resources", githubGuideSlug, cookie),
  ]) : [null, null];
  const alternateLocale = locale === "en" ? "zh" : "en";
  const alternate = await getTranslations({ locale: alternateLocale, namespace: "Library" });
  const guideSource = article?.status === "ok" ? article.value : null;
  const guideCover = guideSource?.cover ?? (origin
    ? { src: "/share/cover.jpg", width: 1200, height: 630 }
    : { src: "/images/home/feature-fullstack.webp", width: 1774, height: 887 });
  // Visitors retain the existing public teaser. The original article and its
  // managed cover still go through the same content access checks.
  const guide = (!article || article.status === "signin" || guideSource) ? {
    isArticle: true,
    slug: githubGuideSlug,
    href: githubGuidePath,
    title: guideSource?.title ?? t("guideTitle"),
    description: guideSource?.summary || t("guideSummary"),
    date: guideSource?.date ?? githubGuidePublicationDate,
    cover: guideCover.src,
    coverSize: { width: guideCover.width, height: guideCover.height },
    category: guideSource?.category || t("guideLabel"),
    detail: t("guideLabel"),
    tags: [...new Set([...(guideSource?.tags ?? []), t("guideLabel"), alternate("guideLabel")])],
    searchTerms: [t("guideTitle"), t("guideSummary"), alternate("guideTitle"), alternate("guideSummary")],
  } : null;
  const books = catalogue ? (catalogue.status === "ready" ? catalogue.books : []).map((book) => {
    // No protected download, body or section manifest is sent to the browser shelf.
    const { slug, href, title, description, date, category, subcategory, tags, cover, coverSize, vipOnly, locked, trialChapterCount } = book;
    return {
      slug, href, title, description, date, category, subcategory, tags, cover, coverSize,
      searchTerms: [subcategory, category === "古籍" ? t("catalog.classics") : undefined].filter((term): term is string => Boolean(term)),
      badge: trialChapterCount > 0 ? t("vipTrial") : vipOnly ? t(locked ? "vipLocked" : "vip") : undefined,
    };
  }) : demoBooks.map((book) => {
    const category = demoBookMainCategories[book.category];
    const subcategory = bookCategories[book.category];
    const tags = [subcategory, ...book.tags];
    return {
      slug: book.slug,
      href: book.href,
      title: localize(book.title, locale),
      description: localize(book.summary, locale),
      date: book.date,
      category: localize(category, locale),
      subcategory: localize(subcategory, locale),
      tags: tags.map((tag) => localize(tag, locale)),
      searchTerms: [localize(category, locale), ...[book.title, book.summary, category, ...tags].map((text) => localize(text, alternateLocale))],
      cover: book.cover.src,
      coverSize: { width: book.cover.width, height: book.cover.height },
      detail: t("chaptersCount", { count: book.chapters.length }),
      badge: book.vipOnly ? t("vipDemo") : undefined,
    };
  });
  const entries = guide ? [...books, guide] : books;

  return (
    <>
      <PageHeader
        eyebrow={t("navTitle")}
        title={t("title")}
        accent={t("accent")}
        body={t(origin ? "publishedIntro" : "intro")}
        index={catalogue && catalogue.status !== "ready" ? undefined : t("booksCount", { count: books.length })}
      />
      <section id="resource-shelf" className="container-x scroll-mt-28 pb-16 pt-2 sm:pb-24">
        {catalogue && catalogue.status !== "ready" ? (
          <>
            {guide && (
              <ul className="mb-5 grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2">
                <li className="h-full min-w-0">
                  <PostCard post={guide} href={guide.href} locale={locale} detail={guide.detail} prefetch={false} wideCover />
                </li>
              </ul>
            )}
            {catalogue.status === "sign-in"
              ? <ResourceAccessMessage state="sign-in" locale={locale} returnTo={sansphaseLinks.resources} />
              : <p role="status" className="rounded-2xl border border-line bg-bg-elevated p-6 text-base text-muted sm:p-8">{t("booksUnavailable")}</p>}
          </>
        ) : <BlogExplorer posts={entries} locale={locale} kind="resources"
          bookCategories={catalogue ? catalogue.bookCategories : undefined} />}
      </section>
    </>
  );
}
