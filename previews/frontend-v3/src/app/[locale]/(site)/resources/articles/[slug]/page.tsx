import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArticleHeading } from "@/components/blog/article-heading";
import { ArticleReaderLayout } from "@/components/blog/article-reader-layout";
import { ConnectedCatalogEntry } from "@/components/catalog/connected-catalog";
import { GitHubGuideIllustrations } from "@/components/resources/github-guide-illustrations";
import { localize, SANSPHASE_AVATAR, SANSPHASE_NAME, sansphaseLinks } from "@/data/sansphase";
import { catalogEntryHref } from "@/lib/catalog-navigation";
import { githubGuidePath, githubGuidePublicationDate, githubGuideSlug } from "@/lib/resource-center-guide";
import { sansphasePageMetadata } from "@/lib/sansphase-page-metadata";
import { siteBackendOrigin } from "@/lib/site-backend";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const t = await getTranslations({ locale, namespace: "Library" });
  if (siteBackendOrigin()) {
    return {
      ...sansphasePageMetadata(locale, catalogEntryHref("resources", slug), t("articlesTitle"), t("articlesIntro")),
      robots: { index: false, follow: false },
    };
  }
  if (slug !== githubGuideSlug) return {};
  return {
    ...sansphasePageMetadata(locale, githubGuidePath, t("guideTitle"), t("guideSummary")),
    robots: { index: false, follow: false },
  };
}

export default async function ResourceArticlePage({ params }: Props) {
  const { locale, slug } = await params;
  const origin = siteBackendOrigin();
  if (origin) return <ConnectedCatalogEntry origin={origin} kind="resources" locale={locale} slug={slug} />;
  if (slug !== githubGuideSlug) notFound();

  const t = await getTranslations({ locale, namespace: "Library" });
  return (
    <article className="pb-16 sm:pb-24" data-reader-parent={sansphaseLinks.resources}>
      <ArticleReaderLayout backHref={sansphaseLinks.resources} backLabel={t("back")}
        heading={(
          <ArticleHeading title={t("guideTitle")} summary={t("guideSummary")} locale={locale}
            author={localize(SANSPHASE_NAME, locale)} authorAvatar={SANSPHASE_AVATAR}
            date={githubGuidePublicationDate} />
        )}
      >
        <GitHubGuideIllustrations locale={locale} fallback={<p className="mt-8 text-sm text-muted">{t("guidePreview")}</p>} />
      </ArticleReaderLayout>
    </article>
  );
}
