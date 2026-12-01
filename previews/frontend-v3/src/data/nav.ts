import { sansphaseLinks } from "./sansphase";

export const v3NavItems = [
  { key: "home", href: "/" },
  { key: "work", href: sansphaseLinks.work },
  { key: "resources", href: sansphaseLinks.resources },
  { key: "software", href: sansphaseLinks.software },
  { key: "community", href: sansphaseLinks.community },
  { key: "about", href: sansphaseLinks.about },
  { key: "contact", href: sansphaseLinks.contact },
] as const;

export type NavKey = (typeof v3NavItems)[number]["key"];
