"use client";

import { useState, type ReactNode } from "react";
import styles from "./reading-sample.module.css";

export function ReadingSampleFrame({ children, chapter, hasTeachingFigure }: {
  children: ReactNode;
  chapter: boolean;
  hasTeachingFigure: boolean;
}) {
  const [layout, setLayout] = useState<"compact" | "original">("compact");
  const [font, setFont] = useState<"noto" | "misans">("noto");
  const [directoryOpen, setDirectoryOpen] = useState(false);

  return (
    <div className={styles.frame}
      data-reading-layout={layout} data-reading-font={font}
      data-reading-sample-chapter={chapter}
      data-reading-directory={directoryOpen ? "open" : "closed"}>
      <div className={`container-x ${styles.controls}`}>
        <div className={styles.toolbar}>
          <span className={styles.label}>书籍阅读样板</span>
          {chapter && (
            <>
              <div className={styles.switch} role="group" aria-label="排版">
                <button type="button" aria-pressed={layout === "original"} onClick={() => setLayout("original")}>原版排版</button>
                <button type="button" aria-pressed={layout === "compact"} onClick={() => setLayout("compact")}>新排版</button>
              </div>
              <div className={styles.switch} role="group" aria-label="正文字体">
                <button type="button" aria-pressed={font === "noto"} onClick={() => setFont("noto")}>Noto Sans SC</button>
                <button type="button" aria-pressed={font === "misans"} onClick={() => setFont("misans")}>MiSans（本机）</button>
              </div>
              {hasTeachingFigure && layout === "compact" && (
                <a className={styles.figureLink} href="#sample-teaching-figure">看新版配图</a>
              )}
              <button type="button" className={styles.directoryButton} aria-expanded={directoryOpen}
                aria-controls="sample-book-directory" onClick={() => setDirectoryOpen(!directoryOpen)}>目录</button>
            </>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}
