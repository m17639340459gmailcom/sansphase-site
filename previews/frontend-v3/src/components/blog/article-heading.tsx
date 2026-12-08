import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { ViewTransition, type ReactNode } from "react";
import { Tag } from "@/components/ui/tag";
import { cn, formatDate } from "@/lib/utils";
import { ZoomImage } from "./zoom-image";
import "./article-reader.css";

type ArticleCover = {
  src: string;
  width: number;
  height: number;
  alt?: string;
  unoptimized?: boolean;
  transitionName?: string;
};

export async function ArticleHeading({
  title, locale, context, cover, author, authorAvatar, date, readingMinutes, summary, tags = [], actions,
}: {
  title: string;
  locale: string;
  context?: ReactNode;
  cover?: ArticleCover;
  author?: string;
  authorAvatar?: string;
  date?: string | null;
  readingMinutes?: number | null;
  summary?: string;
  tags?: readonly string[];
  actions?: ReactNode;
}) {
  const common = await getTranslations({ locale, namespace: "Common" });
  const duration = readingMinutes ? common("minRead", { minutes: readingMinutes }) : undefined;
  const coverImage = cover && (
    <ZoomImage src={cover.src} alt={cover.alt ?? title}
      className="overflow-hidden rounded-lg border border-line bg-bg-elevated">
      <Image src={cover.src} alt={cover.alt ?? title} width={cover.width} height={cover.height}
        unoptimized={cover.unoptimized} loading="eager" sizes="(max-width: 639px) 88px, (max-width: 1023px) 112px, 136px"
        className="block h-auto max-h-44 w-full object-contain" />
    </ZoomImage>
  );

  return (
    <header data-article-heading className="min-w-0 border-b border-line pb-5 sm:pb-6">
      <div className={cn("article-heading-lead", cover && "grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[7rem_minmax(0,1fr)] sm:items-center sm:gap-5 lg:grid-cols-[8.5rem_minmax(0,1fr)]")}>
        {cover && (
          <div data-article-cover className="min-w-0">
            {cover.transitionName
              ? <ViewTransition name={cover.transitionName} share="morph" default="none">{coverImage}</ViewTransition>
              : coverImage}
          </div>
        )}
        <div className="min-w-0">
          <h1>{title}</h1>
          {(context || author || date || duration || actions) && (
            <div className="article-heading-meta mt-3 flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-2 text-sm leading-5 text-muted">
              {context && <div data-article-context className="min-w-0 max-w-full [overflow-wrap:anywhere]">{context}</div>}
              {author && (
                <span data-article-author className="inline-flex items-center gap-1.5 font-medium text-fg">
                  {authorAvatar && <Image src={authorAvatar} alt="" width={20} height={20} className="size-5 shrink-0 rounded-full object-cover" />}
                  {author}
                </span>
              )}
              {date && <time dateTime={date} className="tabular-nums">{formatDate(date, locale)}</time>}
              {duration && <span data-article-duration>{duration}</span>}
              {actions && <div className="ms-auto">{actions}</div>}
            </div>
          )}
        </div>
      </div>
      {summary && <p className="article-heading-summary mt-4 max-w-2xl text-base leading-relaxed text-muted">{summary}</p>}
      {tags.length > 0 && (
        <div className="article-heading-tags mt-4 flex flex-wrap items-center gap-2">
          {tags.map((tag) => <Tag key={tag} tone="accent">{tag}</Tag>)}
        </div>
      )}
    </header>
  );
}
