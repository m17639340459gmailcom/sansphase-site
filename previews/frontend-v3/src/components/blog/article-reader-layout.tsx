import { ArrowLeft } from "lucide-react";
import { type ReactNode } from "react";
import { ReadingEntryScroll } from "@/components/layout/reading-entry-scroll";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { TableOfContents, TocDisclosure, type TocItem } from "./table-of-contents";

export function ArticleReaderLayout({ backHref, backLabel, heading, toc, tocLabel, children, variant }: {
  backHref: string;
  backLabel: string;
  heading: ReactNode;
  toc?: TocItem[];
  tocLabel?: string;
  children: ReactNode;
  variant?: "blog";
}) {
  const contents = toc?.length && tocLabel ? { items: toc, label: tocLabel } : null;

  return (
    <div data-article-reader={variant ?? true} className={variant === "blog" ? "blog-article-reader" : "container-x pt-24 sm:pt-28"}>
      <ReadingEntryScroll />
      <div data-has-directory={contents ? "" : undefined} className={variant === "blog"
        ? "blog-article-grid"
        : cn("mx-auto grid max-w-[52rem] items-start gap-y-4", contents && "lg:max-w-[68rem] lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-x-8")}>
        <div className={contents ? "lg:col-start-2" : undefined}>
          <Link href={backHref} prefetch={false} className="inline-flex min-h-11 items-center gap-2 text-sm text-muted hover:text-accent">
            <ArrowLeft aria-hidden className="size-4" />
            {backLabel}
          </Link>
        </div>
        {contents && (
          <aside className="hidden min-w-0 self-stretch lg:block">
            <div className={cn("sticky top-28 max-h-[calc(100dvh-8rem)] overflow-y-auto",
              variant === "blog" ? "blog-article-directory" : "rounded-xl border border-line bg-bg-elevated p-4")} data-lenis-prevent>
              <TableOfContents {...contents} />
            </div>
          </aside>
        )}
        <div className="article-reader-surface">
          {heading}
          {contents && <TocDisclosure {...contents} className="my-6 lg:hidden" />}
          {children}
        </div>
      </div>
    </div>
  );
}
