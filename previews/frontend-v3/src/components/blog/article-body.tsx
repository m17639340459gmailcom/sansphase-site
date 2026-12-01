import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { PublishedArticleIllustrations } from "./published-article-illustrations";

type ArticleContent = { html: string; children?: never } | { html?: never; children: ReactNode };

export function ArticleBody({ id, html, lang, className, children }: ArticleContent & {
  id?: string;
  lang?: string;
  className?: string;
}) {
  const generatedId = useId();
  const props = { id: id ?? generatedId, "data-reading-root": "", lang, className: cn("prose-tdx article-reader-body", className) };

  return html === undefined ? <div {...props}>{children}</div> : (
    <>
      <div {...props} dangerouslySetInnerHTML={{ __html: html }} />
      <PublishedArticleIllustrations bodyId={props.id} />
    </>
  );
}
