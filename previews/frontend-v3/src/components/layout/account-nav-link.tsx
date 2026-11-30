"use client";

import { useLocale } from "next-intl";
import type { ComponentProps } from "react";
import { navigationSignInHref } from "@/components/account/account-paths";
import { getPathname, Link, usePathname, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { useNavPageScroll } from "./nav-page-link";
import { readAddressSuffix, useAddressSuffix } from "./use-address-suffix";

type Props = Omit<ComponentProps<typeof Link>, "href" | "onNavigate" | "prefetch" | "replace" | "scroll"> & {
  onNavigate?: () => void;
};

export function AccountNavLink({ onNavigate, ...props }: Props) {
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const router = useRouter();
  const selectPage = useNavPageScroll();
  const suffix = useAddressSuffix();
  const source = getPathname({ href: pathname, locale });
  const href = navigationSignInHref(source + suffix);

  return (
    <Link {...props} href={href} prefetch={false} scroll={false} onNavigate={(event) => {
      selectPage("/account", event);
      onNavigate?.();
      // Browsers without the Navigation API may miss address changes made by replaceState().
      const liveHref = navigationSignInHref(source + readAddressSuffix());
      if (liveHref !== href) {
        event.preventDefault();
        router.push(liveHref, { scroll: false });
      }
    }} />
  );
}
