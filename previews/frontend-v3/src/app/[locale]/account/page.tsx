import type { Metadata } from "next";
import { accountCopy, accountWorkflowCopy } from "@/components/account/account-copy";
import { accountInvitation, accountReturn, accountSchool, toSearchParams } from "@/components/account/account-paths";
import { RegistrationForm, RecoveryForm } from "@/components/account/email-access";
import { SignIn } from "@/components/account/sign-in";
import { getSchoolPages } from "@/components/layout/school-pages";
import { schoolLinkVisible } from "@/components/layout/school-navigation";
import { sansphasePageMetadata } from "@/lib/sansphase-page-metadata";
import { AccountShell } from "./account-shell";

type AccountPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ params }: AccountPageProps): Promise<Metadata> {
  const { locale } = await params;
  const copy = locale === "en" ? accountCopy.en : accountCopy.zh;
  return {
    ...sansphasePageMetadata(locale, "/account", copy.title, copy.intro),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function AccountPage({ params, searchParams }: AccountPageProps) {
  const [{ locale }, rawSearch] = await Promise.all([params, searchParams]);
  const english = locale === "en";
  const copy = english ? accountCopy.en : accountCopy.zh;
  const workflow = english ? accountWorkflowCopy.en : accountWorkflowCopy.zh;
  const search = toSearchParams(rawSearch);
  const requested = accountReturn(search);
  if (requested.page && !schoolLinkVisible(await getSchoolPages(), requested.page)) requested.page = english ? "/en" : "/";
  const invitation = accountInvitation(search);
  const school = accountSchool(search);
  const register = search.get("mode") === "register" || !search.has("mode") && (invitation.present || school.present);

  if (register) return (
    <AccountShell locale={locale} title={workflow.registrationTitle} intro={workflow.registrationIntro}
      schoolCode={school.present ? school.code : undefined}>
      <RegistrationForm key={invitation.present ? invitation.code ?? "invalid-invite" : "open"}
        english={english} requested={requested} invitation={invitation} schoolCode={school.code} />
    </AccountShell>
  );
  if (search.get("mode") === "forgot") return (
    <AccountShell locale={locale} title={workflow.forgotTitle} intro={workflow.forgotIntro}>
      <RecoveryForm english={english} requested={requested} />
    </AccountShell>
  );
  return (
    <AccountShell locale={locale} title={copy.title} intro={copy.intro} showPreview={Boolean(process.env.SANSPHASE_V3_LOCAL_READER_ORIGIN)}>
      <SignIn copy={copy} english={english} requested={requested} />
    </AccountShell>
  );
}
