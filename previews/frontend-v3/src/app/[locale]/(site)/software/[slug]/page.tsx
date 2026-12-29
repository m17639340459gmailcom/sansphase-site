import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { ArticleBody } from "@/components/blog/article-body";
import { ArticleHeading } from "@/components/blog/article-heading";
import { ArticleReaderLayout } from "@/components/blog/article-reader-layout";
import type { TocItem } from "@/components/blog/table-of-contents";
import { ConnectedCatalogEntry } from "@/components/catalog/connected-catalog";
import { ButtonLink } from "@/components/ui/button";
import { getSchoolPages } from "@/components/layout/school-pages";
import { Tag } from "@/components/ui/tag";
import { localize, sansphaseLinks } from "@/data/sansphase";
import { findSoftwareSample, softwareSamples } from "@/data/sansphase-software";
import { sansphasePageMetadata } from "@/lib/sansphase-page-metadata";
import { siteBackendOrigin } from "@/lib/site-backend";

type Props = { params: Promise<{ locale: string; slug: string }> };

export function generateStaticParams() {
  if (siteBackendOrigin()) return [];
  return softwareSamples.map(({ id }) => ({ slug: id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  if (siteBackendOrigin()) return { title: locale === "en" ? "Software" : "软件推荐", robots: { index: false, follow: false } };
  const item = findSoftwareSample(slug);
  if (!item) return {};
  return sansphasePageMetadata(locale, `/software/${slug}`, localize(item.title, locale), localize(item.summary, locale));
}

export default async function SoftwareDetail({ params }: Props) {
  const blocked = await getSchoolPages();
  await connection();
  const { locale, slug } = await params;
  const origin = siteBackendOrigin();
  if (origin) return <ConnectedCatalogEntry origin={origin} kind="software" locale={locale} slug={slug} />;
  const item = findSoftwareSample(slug);
  if (!item) notFound();

  const en = locale === "en";
  const sections = [
    { id: "purpose", label: en ? "Purpose and review" : "软件用途与使用体验", content: item.usage },
    { id: "getting-started", label: en ? "Getting started" : "安装与上手", content: item.setup },
    { id: "limitations", label: en ? "Where it fits" : "适用场景与限制", content: item.limitations },
  ];
  const toc: TocItem[] = sections.map(({ id, label }) => ({ id, text: label, depth: 2 }));
  const common = await getTranslations({ locale, namespace: "Common" });

  return (
    <article className="pb-16 sm:pb-24" data-reader-parent={sansphaseLinks.software}>
      <ArticleReaderLayout backHref={sansphaseLinks.software} backLabel={en ? "All tools" : "全部工具"}
        toc={toc} tocLabel={common("tableOfContents")}
        heading={(
          <ArticleHeading title={localize(item.title, locale)} summary={localize(item.summary, locale)} locale={locale}
            context={<Tag>{en ? "Demo review" : "演示记录"}</Tag>} date={item.date} tags={[localize(item.category, locale)]} />
        )}
      >
        <ArticleBody lang={en ? "en" : "zh-CN"}>
          {sections.flatMap(({ id, label, content }) => [<h2 key={id} id={id}>{label}</h2>, <p key={`${id}-text`}>{localize(content, locale)}</p>])}
        </ArticleBody>
        <aside className="mt-10 border-t border-line pt-5">
          <dl className="space-y-4 text-sm">
            <div>
              <dt className="text-muted">{en ? "Supported platforms" : "支持平台"}</dt>
              <dd className="mt-1">{localize(item.platforms, locale)}</dd>
            </div>
            <div>
              <dt className="text-muted">{en ? "Pricing model" : "费用说明"}</dt>
              <dd className="mt-1">{localize(item.license, locale)}</dd>
            </div>
          </dl>
          {!blocked.has("resources") && <div className="mt-5">
            <ButtonLink href={sansphaseLinks.resources} size="sm" variant="ghost" arrow>{en ? "Browse resources" : "浏览资源中心"}</ButtonLink>
          </div>}
        </aside>
      </ArticleReaderLayout>
    </article>
  );
}
