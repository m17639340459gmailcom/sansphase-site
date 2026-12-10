import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArticleBody } from "@/components/blog/article-body";
import { ArticleHeading } from "@/components/blog/article-heading";
import { ArticleReaderLayout } from "@/components/blog/article-reader-layout";
import { NextPost } from "@/components/blog/next-post";
import { PostCard } from "@/components/blog/post-card";
import { ShareButton } from "@/components/blog/share-button";
import { ScrambleText } from "@/components/fx/scramble-text";
import { FxTrigger } from "@/components/fx/trigger";
import { Reveal, Stagger, StaggerItem } from "@/components/ui/reveal";
import { Tag } from "@/components/ui/tag";
import { localize, sansphaseLinks, SANSPHASE_AVATAR, SANSPHASE_NAME } from "@/data/sansphase";
import { absoluteUrl, languageAlternates, localizedPath, siteOrigin } from "@/i18n/paths";
import { routing } from "@/i18n/routing";
import { getSansphasePost, getSansphasePosts, sansphaseBlogSlugs } from "@/lib/sansphase-blog";
import { extractToc, renderMdx } from "@/lib/mdx";
import { isPublishedSiteOrigin, siteBackendOrigin } from "@/lib/site-backend";
import { prepareSiteRichText } from "@/lib/site-rich-text";
import { readingTime } from "@/lib/utils";
import "./post-fx.css";
import "./post-reader.css";

type Props = { params: Promise<{ locale: string; slug: string }> };

export function generateStaticParams() {
  if (siteBackendOrigin()) return [];
  return routing.locales.flatMap((locale) => sansphaseBlogSlugs.map((slug) => ({ locale, slug })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const post = await getSansphasePost(locale, slug);
  if (!post) return {};
  const brand = localize(SANSPHASE_NAME, locale);
  const integrated = "bodyHTML" in post;
  const allowIndex = integrated && isPublishedSiteOrigin(siteOrigin);
  const path = "/blog/" + slug;
  // The locale switch translates the frame; the published article keeps its original language.
  const canonical = localizedPath(integrated ? post.locale : locale, path);
  const author = integrated ? brand : locale === "en" ? "Demo author" : "演示作者";
  return {
    title: { absolute: `${post.title} · ${brand}` },
    description: post.description,
    applicationName: "SANSPHASE",
    authors: [{ name: author }],
    keywords: post.tags,
    robots: { index: allowIndex, follow: allowIndex },
    alternates: {
      canonical,
      languages: integrated ? undefined : languageAlternates(path),
    },
    openGraph: {
      type: "article",
      url: canonical,
      title: post.title,
      description: post.description,
      publishedTime: post.date,
      modifiedTime: post.updated,
      authors: [author],
      siteName: brand,
      tags: post.tags,
      images: [{ url: post.cover, ...post.coverSize, alt: post.coverAlt ?? post.title }],
    },
    twitter: { card: "summary_large_image", title: post.title, description: post.description, images: [post.cover] },
  };
}

export default async function BlogPostPage({ params }: Props) {
  const { slug } = await params;
  const locale = await getLocale();
  const post = await getSansphasePost(locale, slug);
  if (!post) notFound();

  const t = await getTranslations("Blog");
  const tc = await getTranslations("Common");
  const fx = await getTranslations("FX.blog");
  const integrated = "bodyHTML" in post;
  const richText = integrated ? prepareSiteRichText(post.bodyHTML) : null;
  const [content, all] = await Promise.all([
    integrated ? null : renderMdx(post.content),
    getSansphasePosts(locale).catch((error: unknown) => {
      if (integrated) return [];
      throw error;
    }),
  ]);
  const toc = integrated ? richText!.toc : extractToc(post.content);
  const author = integrated ? localize(SANSPHASE_NAME, locale) : t("demoAuthor");
  const category = integrated ? post.category : undefined;
  const readingMinutes = richText ? (richText.text.trim() ? readingTime(richText.text, post.locale) : undefined) : post.readingMinutes;
  const shareUrl = integrated ? `/share/blog/${slug}` : undefined;
  // Posts are newest first: "next" continues into the archive and wraps around to the newest.
  const index = all.findIndex((p) => p.slug === post.slug);
  const next = all.length > 1 ? all[(index + 1) % all.length] : undefined;
  const related = all.filter((p) => p.slug !== post.slug && p.slug !== next?.slug).slice(0, 2);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    image: post.cover,
    dateModified: post.updated ?? post.date,
    inLanguage: post.locale === "en" ? "en" : "zh-CN",
    author: { "@type": "Person", name: author },
    keywords: post.tags.join(", "),
    url: absoluteUrl(integrated ? post.locale : locale, "/blog/" + slug),
  };

  return (
    <article className="pb-16 sm:pb-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replaceAll("<", "\\u003c") }}
      />
      <ArticleReaderLayout
        variant="blog"
        backHref={sansphaseLinks.blogIndex} backLabel={tc("backToBlog")} toc={toc} tocLabel={tc("tableOfContents")}
        heading={(
          <ArticleHeading
            title={post.title}
            locale={locale}
            context={category && <Tag className="normal-case text-fg">{category}</Tag>}
            cover={post.cover && post.cover !== "/share/cover.jpg" ? {
              src: post.cover, ...post.coverSize, alt: post.coverAlt, unoptimized: integrated,
              transitionName: `post-cover-${post.slug}`,
            } : undefined}
            author={author}
            authorAvatar={integrated ? SANSPHASE_AVATAR : undefined}
            date={post.date}
            readingMinutes={readingMinutes}
            summary={post.description}
            tags={category ? post.tags.filter((tag) => tag !== category) : post.tags}
            actions={<ShareButton label={t("share")} copiedLabel={tc("copied")} url={shareUrl} />}
          />
        )}
      >
        {richText
          ? <ArticleBody key={post.slug} lang="zh-CN" html={richText.html} />
          : <ArticleBody lang={post.locale === "en" ? "en" : "zh-CN"} className="pfx-prose">{content}</ArticleBody>}
        {integrated && post.attachments.length > 0 && (
          <ul className="mt-8 space-y-2 text-sm text-accent">
            {post.attachments.map(({ name, url }) => <li key={url}><a href={url} download className="hover:underline">{name}</a></li>)}
          </ul>
        )}
        <div className="mt-10 flex items-center justify-between gap-4 border-t border-line pt-5 text-sm text-muted">
          <p>{fx("endOfArticle")}</p>
          <ShareButton label={t("share")} copiedLabel={tc("copied")} url={shareUrl} />
        </div>
      </ArticleReaderLayout>

      {next && (
        <section aria-label={fx("upNext")} className="container-x mt-16 sm:mt-24">
          <Reveal variant="scale">
            <NextPost post={next} locale={locale} minRead={tc("minRead", { minutes: next.readingMinutes })} />
          </Reveal>
        </section>
      )}

      {related.length > 0 && (
        <section className="container-x mt-16 sm:mt-24">
          <FxTrigger as="p" className="eyebrow mb-6 flex items-center gap-3">
            <span aria-hidden className="fx-line inline-block h-px w-6 bg-accent" />
            <ScrambleText text={t("relatedPosts")} />
          </FxTrigger>
          <Stagger className="grid gap-5 md:grid-cols-2">
            {related.map((p) => (
              <StaggerItem key={p.slug} className="h-full">
                <PostCard
                  post={p}
                  locale={locale}
                  minRead={tc("minRead", { minutes: p.readingMinutes })}
                />
              </StaggerItem>
            ))}
          </Stagger>
        </section>
      )}
    </article>
  );
}
