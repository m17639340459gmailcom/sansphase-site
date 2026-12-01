import { ArrowUpRight, LockKeyhole } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import { readSiteContactLinks } from "@/lib/site-contact";
import { readSiteReaderUid } from "@/lib/site-reader-request";
import { BookVipUid } from "./book-vip-uid";

export async function BookVipAccess({ origin, cookie, returnTo, chapter = false, bookTitle }: {
  origin: string;
  cookie: string | null;
  returnTo: string;
  chapter?: boolean;
  bookTitle?: string;
}) {
  const [t, contacts, uid] = await Promise.all([
    getTranslations("Library"), readSiteContactLinks(origin), readSiteReaderUid(origin, cookie),
  ]);
  const contact = contacts?.qq ?? contacts?.douyin;
  return (
    <section data-book-vip-access data-book-chapter-locked={chapter ? "" : undefined} aria-labelledby="book-vip-title"
      className="rounded-xl border border-line bg-bg-elevated p-5 sm:p-6">
      {bookTitle && <p className="mb-2 text-sm text-muted">{bookTitle}</p>}
      <h2 id="book-vip-title" className="flex items-center gap-2 text-lg font-semibold">
        <LockKeyhole aria-hidden className="size-5 shrink-0 text-accent" />
        {t(chapter ? "vipChapterRequired" : "vipRequired")}
      </h2>
      <p className="mt-2 text-sm leading-6 text-muted">{t("vipReadingAccess")}</p>
      {(contact || uid) && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
          {contact && (
            <a data-vip-contact href={contact} target="_blank" rel="noopener noreferrer" aria-describedby="book-vip-steps"
              className={buttonClasses({ size: "md" })}>
              {t("activateVip")} <ArrowUpRight aria-hidden className="size-4" />
            </a>
          )}
          {uid && <BookVipUid uid={uid} label={t("vipMyUid")} copy={t("vipCopyUid")} copied={t("vipUidCopied")} failed={t("vipUidCopyFailed")} />}
        </div>
      )}
      <p id="book-vip-steps" className="mt-3 text-sm leading-6 text-muted">
        {contact ? t(uid ? "vipContactSteps" : "vipContactStepsWithoutUid") : t("vipContactUnavailable")}
      </p>
      <a data-vip-refresh href={returnTo} className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
        {t("vipRefreshReading")}
      </a>
    </section>
  );
}
