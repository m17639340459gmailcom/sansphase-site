import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import ChapterTeachingFigure from "@/components/resources/reading-sample/chapter-teaching-figure";
import { ReadingSampleFrame } from "@/components/resources/reading-sample/reading-sample-frame";
import { ResourceBookReader } from "@/components/resources/resource-book-reader";
import { bookChapterReadingTime } from "@/lib/book-reading-time";
import { loadReadingSample, readingSampleDirectory, readingSamplePath, sampleChapterId } from "@/lib/reading-sample";
import { siteBookPosition, siteBookPositionQuery } from "@/lib/site-book-position";
import { notePublishedAt } from "@/lib/site-publication-date";

type Props = {
  params: Promise<{ locale: string; chapter?: string[] }>;
  searchParams: Promise<{ block?: string | string[]; offset?: string | string[] }>;
};

export const metadata: Metadata = {
  title: "书籍阅读样板",
  robots: { index: false, follow: false },
};

const teachingFigure = "CH-13-F01";

export default async function ReadingSamplePage({ params, searchParams }: Props) {
  const [{ locale, chapter = [] }, search] = await Promise.all([params, searchParams]);
  const directory = readingSampleDirectory();
  if (!directory || locale !== "zh" || chapter.length > 1) notFound();

  const selected = chapter[0] === "overview" ? undefined : chapter[0] ?? sampleChapterId;
  const target = siteBookPosition(search.block, search.offset);
  if ((search.block !== undefined || search.offset !== undefined) && (!target || !selected)) notFound();

  const sample = await loadReadingSample(directory, selected);
  if (!sample) notFound();
  const canonicalChapterPath = readingSamplePath + "/" + selected;
  const subsections = sample.blocks.flatMap((block) => block.heading ? [{
    ...block.heading,
    block: block.id,
    offset: 0,
    href: `${canonicalChapterPath}?${siteBookPositionQuery({ block: block.id, offset: 0 })}`,
  }] : []);
  const hasTeachingFigure = sample.blocks.some((block) => block.image === teachingFigure);

  return (
    <ReadingSampleFrame chapter={Boolean(selected)} hasTeachingFigure={hasTeachingFigure}>
      <ResourceBookReader localSample published book={sample.book} chapterIndex={sample.chapterIndex} subsections={subsections}
        chapterHeading={selected ? {
          cover: sample.cover && { ...sample.cover, alt: sample.book.title, unoptimized: true },
          author: sample.author,
          bookPublicationDate: sample.publicationDate ? notePublishedAt(sample.publicationDate)?.slice(0, 10) : undefined,
          readingMinutes: bookChapterReadingTime(sample.blocks.map(({ html }) => html ?? ""), locale),
        } : undefined}
        reading={{ key: "local-reading-sample-earth", revision: "sample-v1", part: selected ? 0 : undefined, target: target ?? undefined }}
        body={selected && <div className="contents" data-book-part={0}>
          {sample.blocks.map((block, index) => {
            const image = block.image ? sample.images.get(block.image) : undefined;
            const compareFigure = block.image === teachingFigure;
            return (
              <Fragment key={block.id}>
                {image ? (
                  <div className="book-block" data-book-block={block.id} data-book-offset={0} id={compareFigure ? "sample-teaching-figure" : undefined}>
                    <figure data-reading-sample-original={compareFigure || undefined}>
                      <Image src={image.src} alt={image.altSuggestion ?? block.caption ?? ""} width={image.width} height={image.height}
                        unoptimized className="h-auto w-full rounded-lg border border-line" />
                      {block.caption && <figcaption className="mt-2 text-sm text-muted">{block.caption}</figcaption>}
                    </figure>
                    {compareFigure && <div data-reading-sample-figure><ChapterTeachingFigure /></div>}
                  </div>
                ) : block.html && (
                  <div className="book-block" data-book-block={block.id} data-book-offset={0}
                    dangerouslySetInnerHTML={{ __html: block.html }} />
                )}
                {hasTeachingFigure && index === 1 && (
                  <aside data-reading-sample-quick aria-label="本章速读">
                    <p><strong>本章速读</strong></p>
                    <p>先记下谁在何时、用什么方式通知，再把合同、工资单和到账记录对起来。工作中受伤时，先就医并保存就诊和事故记录。</p>
                    <a href="#sample-teaching-figure">查看两类事项的材料整理图</a>
                  </aside>
                )}
              </Fragment>
            );
          })}
        </div>}
      />
    </ReadingSampleFrame>
  );
}
