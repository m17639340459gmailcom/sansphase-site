import { ArrowUpRight, FileText } from "lucide-react";
import { Link } from "@/i18n/navigation";

export type ResourceGuide = {
  href: string;
  title: string;
  description: string;
  label: string;
  tags: readonly string[];
  searchTerms: readonly string[];
};

export function ResourceGuideLink({ guide }: { guide: ResourceGuide }) {
  return (
    <Link href={guide.href} prefetch={false}
      className="group inline-flex min-h-9 max-w-full items-start gap-2 rounded-md py-2 text-sm leading-5 text-muted hover:text-fg">
      <FileText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
      <span className="shrink-0">{guide.label}</span>
      <span className="min-w-0 wrap-anywhere font-medium text-accent underline-offset-4 group-hover:underline">{guide.title}</span>
      <ArrowUpRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
    </Link>
  );
}
