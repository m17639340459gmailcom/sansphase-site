import { ArrowUpRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { getSchoolPages } from "@/components/layout/school-pages";
import { schoolLinkVisible } from "@/components/layout/school-navigation";
import type { CSSProperties } from "react";
import { BorderBeam } from "@/components/fx/border-beam";
import { ScrambleText } from "@/components/fx/scramble-text";
import { SplitText } from "@/components/fx/split-text";
import { SpotlightGroup } from "@/components/fx/spotlight";
import { FxTrigger } from "@/components/fx/trigger";
import { DepthCard } from "@/components/home/showcase/depth-card";
import { ButtonLink } from "@/components/ui/button";
import { Magnetic } from "@/components/ui/magnetic";
import { SectionHeading } from "@/components/ui/section-heading";
import { articles, sansphaseLinks } from "@/data/sansphase";
import { Link } from "@/i18n/navigation";
import { catalogEntryHref, catalogPaths } from "@/lib/catalog-navigation";
import type { HomeFeatures } from "@/lib/site-publishing-model";
import { cn } from "@/lib/utils";
import { BentoArtwork } from "./bento-artwork";
import styles from "./what-i-do.module.css";

// `delay` (s) offsets each card's reveal from its bento neighbours.
const cards = [
  { kind: "works", path: catalogPaths.works, image: articles[1].cover, href: articles[1].href, layout: "tall", cursor: "view", delay: 0 },
  { kind: "resources", path: sansphaseLinks.resources, image: articles[0].cover, href: articles[0].href, layout: "wide", cursor: "view", delay: 0.1 },
  { kind: "resource-center", path: sansphaseLinks.resources, image: articles[2].cover, href: sansphaseLinks.contact, layout: "compact", cursor: "open", delay: 0.05 },
  { kind: "software", path: catalogPaths.software, image: articles[3].cover, href: sansphaseLinks.blogIndex, layout: "compact", cursor: "read", delay: 0.15 },
] as const;

type Item = { title: string; body: string; label: string; cta: string };
type Card = Omit<(typeof cards)[number], "href"> & { href: string };

export async function WhatIDo({ featured }: { featured?: HomeFeatures | null }) {
  const [t, cursor, blocked] = await Promise.all([
    getTranslations("Home.whatIDo"), getTranslations("FX.common.cursor"), getSchoolPages(),
  ]);
  const connected = featured !== undefined;
  const visible = cards.filter((card) => schoolLinkVisible(blocked, card.path) && (connected || schoolLinkVisible(blocked, card.href)));
  if (!visible.length) return null;
  const demoItems = t.raw("items") as Item[];

  return (
    <section id="development" className="container-x section-space scroll-mt-24">
      <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-end">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} accent={t("titleAccent")} />
        {!blocked.has("works") && <Magnetic>
          <ButtonLink href={sansphaseLinks.work} variant="secondary" arrow>{t("cta")}</ButtonLink>
        </Magnetic>}
      </div>

      <SpotlightGroup className="relative isolate mt-8 sm:mt-10">
        <div
          aria-hidden
          data-fx-spot=""
          className="fx-spot-lit fx-grid-lit pointer-events-none absolute -inset-x-4 -inset-y-8 -z-10 sm:-inset-x-8"
        />
        <div className={cn(styles.grid, visible.length < cards.length && styles.filtered)} data-feature-cards>
          {visible.map((card, i) => {
            const entry = featured?.[card.kind];
            const label = t(`categories.${card.kind}`);
            const fallback = featured === null ? "unavailable" : "empty";
            const item = connected ? {
              title: entry?.title ?? label,
              body: entry?.summary ?? t(fallback),
              label,
              cta: t(entry ? "viewEntry" : "browseCategory", { category: label }),
            } : demoItems[cards.indexOf(card)];
            const href = entry
              ? card.kind === "resource-center" ? `${card.path}/${entry.id}` : catalogEntryHref(card.kind, entry.id)
              : connected ? card.path : card.href;
            return <BentoCard key={card.kind} item={item} card={{ ...card, href }} cover={entry?.coverSrc}
              index={i} cursorText={cursor(card.cursor)} connected={connected} />;
          })}
        </div>
      </SpotlightGroup>
    </section>
  );
}

function BentoCard({ item, card, cover, index, cursorText, connected }: { item: Item; card: Card; cover?: string; index: number; cursorText: string; connected: boolean }) {
  const prefetch = connected ? false : undefined;
  return (
    <FxTrigger
      as="article"
      amount={card.layout === "tall" ? 0.12 : 0.25}
      className={cn(styles.cell, styles[card.layout], connected && styles.published)}
      style={{ "--delay": `${card.delay}s` } as CSSProperties}
    >
      {/* The curtain clips this wrapper, not the observed article: IntersectionObserver measures
          a target through its own clip-path, so a clipped article would never count as visible. */}
      <div className={styles.reveal}>
        <DepthCard className={styles.card} cursorText={cursorText}>
          <span className={styles.shadow} aria-hidden />
          <div className={styles.media} aria-hidden>
            <div className={styles.zoom}>
              <BentoArtwork
                key={cover ?? card.image}
                cover={cover}
                fallback={card.image}
                sizes={card.layout === "wide" ? "(min-width: 1280px) 780px, (min-width: 768px) 66vw, 100vw" : "(min-width: 1280px) 380px, (min-width: 768px) 33vw, 100vw"}
                className={styles.artwork}
              />
            </div>
            {connected && <span className={styles.contrast} />}
          </div>
          <span className={styles.lamp} aria-hidden />
          {card.layout === "tall" && <BorderBeam duration={9} size={90} />}
          {/* Whole-card hit area; the visible CTA below stays the one keyboard and AT stop. */}
          <Link href={card.href} prefetch={prefetch} tabIndex={-1} aria-hidden className={styles.overlay} />
          <div className={cn(styles.plane, styles.meta)}>
            <p className={styles.metaRow}>
              <ScrambleText text={`0${index + 1}`} delay={card.delay + 0.7} className="font-mono text-xs" />
              <span
                className={cn("fx-line", styles.rule)}
                style={{ "--fx-line-delay": `${card.delay + 0.55}s` } as CSSProperties}
              />
              <ScrambleText text={item.label} trigger="hover" />
            </p>
          </div>
          <div className={cn(styles.plane, styles.content)}>
            <div className={styles.copy}>
              <h3 className={cn(styles.title, "font-display text-2xl font-medium tracking-tight lg:text-[1.75rem]")}>
                <SplitText text={item.title} delay={card.delay + 0.3} />
              </h3>
              {item.body && <p className={cn(styles.description, styles.rise)}>{item.body}</p>}
              <Link
                href={card.href}
                prefetch={prefetch}
                aria-label={connected ? `${item.cta} · ${item.title}` : undefined}
                className={cn(styles.glass, styles.cta, styles.rise, "mt-5 rounded-xl px-4 py-2.5 text-[13px] text-white/90")}
              >
                {item.cta}
                <span className={styles.arrow} aria-hidden>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </Link>
            </div>
          </div>
        </DepthCard>
      </div>
    </FxTrigger>
  );
}
