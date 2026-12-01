import { readFile } from "node:fs/promises";
import { join } from "node:path";
import Image from "next/image";
import type { ReactNode } from "react";
import { ZoomImage } from "@/components/blog/zoom-image";

const releaseUrl = "https://github.com/microsoft/PowerToys/releases/tag/v0.102.3101";

const guideCopy = {
  zh: {
    title: "在发布页找到安装包",
    intro: "以 Microsoft PowerToys 为例。进入项目的 Releases（发布）页面，展开 Assets（发布文件），再按电脑的系统和架构选择安装包。",
    releaseAlt: "PowerToys 发布文件截图，依次标出 Assets、x64 用户安装包和两个源码压缩包。",
    releaseCaption: "图 1 · PowerToys 发布页的下载位置。点击图片可以放大。",
    sourceLabel: "查看 GitHub 原发布页",
    assetsLabel: "Assets 是本次发布的文件列表。",
    installerLabel: "使用 Windows x64 时，可以选当前用户的安装包",
    archivesLabel: "Source code (zip) 和 Source code (tar.gz) 是 GitHub 自动提供的源码压缩包。",
    comparisonTitle: "源码和安装包有什么不同？",
    comparisonText: "想直接使用软件，优先找项目提供的安装包。想查看、修改或自行构建代码，再下载源码。",
    comparisonAlt: "源码压缩包用于查看、修改或自行构建代码，Windows 安装包用于安装已构建的软件。下载前核对项目、版本、系统和架构。",
    comparisonCaption: "图 2 · 源码压缩包和 Windows 安装包的用途对照。点击图片可以放大。",
    controls: { zoomIn: "放大细节", zoomOut: "缩小", reset: "适应窗口" },
  },
  en: {
    title: "Find the installer on the release page",
    intro: "Microsoft PowerToys is the example here. Open the project’s Releases page, expand Assets, and choose an installer for your operating system and architecture.",
    releaseAlt: "PowerToys release screenshot with numbered markers for Assets, the x64 user installer, and two source archives.",
    releaseCaption: "Figure 1 · Where to find the PowerToys downloads. Select the image to enlarge it.",
    sourceLabel: "View the GitHub release",
    assetsLabel: "Assets lists the files for this release.",
    installerLabel: "On Windows x64, the current-user installer is",
    archivesLabel: "Source code (zip) and Source code (tar.gz) are source archives that GitHub provides automatically.",
    comparisonTitle: "What’s the difference between source code and an installer?",
    comparisonText: "To use the app, look for the installer from the project. Download the source if you want to inspect, modify, or build the code yourself.",
    comparisonAlt: "Source archives let you inspect, modify, or build the code. Windows installers install the prebuilt app. Check the project, version, operating system, and architecture before downloading.",
    comparisonCaption: "Figure 2 · What source archives and Windows installers are for. Select the image to enlarge it.",
    controls: { zoomIn: "Zoom in", zoomOut: "Zoom out", reset: "Fit to window" },
  },
};

const sampleFiles = {
  zh: ["release-assets.webp", "source-vs-installer.zh.webp"],
  en: ["release-assets.webp", "source-vs-installer.en.webp"],
} as const;

async function readSampleImage(directory: string, file: string) {
  const image = await readFile(join(directory, file)).catch(() => null);
  if (!image || image.length > 256_000 || image.toString("ascii", 8, 12) !== "WEBP") return null;
  return `data:image/webp;base64,${image.toString("base64")}`;
}

function GuideFigure({ id, src, alt, height, caption, controls, children }: {
  id: string;
  src: string;
  alt: string;
  height: number;
  caption: string;
  controls: (typeof guideCopy)["zh"]["controls"];
  children?: ReactNode;
}) {
  return (
    <figure id={id} className="my-5">
      <ZoomImage src={src} alt={alt} caption={caption} controls={controls} className="overflow-hidden rounded-xl border border-line">
        <Image unoptimized src={src} alt={alt} width={1056} height={height} className="block h-auto w-full" />
      </ZoomImage>
      <figcaption className="mt-2.5 text-sm leading-relaxed text-muted">{caption}{children}</figcaption>
    </figure>
  );
}

export async function GitHubGuideIllustrations({ locale, fallback }: { locale: string; fallback: ReactNode }) {
  const directory = process.env.NODE_ENV === "development" ? process.env.SANSPHASE_V3_GUIDE_SAMPLE_DIR : undefined;
  if (!directory) return fallback;
  const language = locale === "zh" ? "zh" : "en";
  const copy = guideCopy[language];
  const [release, comparison] = await Promise.all(sampleFiles[language].map((name) => readSampleImage(directory, name)));
  if (!release || !comparison) return fallback;

  return (
    <div data-guide-illustrations className="mt-10 space-y-10 leading-relaxed">
      <section aria-labelledby="guide-release-heading">
        <h2 id="guide-release-heading" className="font-display text-xl font-semibold tracking-tight sm:text-2xl">{copy.title}</h2>
        <p className="mt-3">{copy.intro}</p>
        <GuideFigure id="release-download-figure" src={release} alt={copy.releaseAlt} height={780} caption={copy.releaseCaption} controls={copy.controls}>
          {" "}<a className="text-accent underline underline-offset-4" href={releaseUrl} target="_blank" rel="noreferrer">{copy.sourceLabel}</a>
        </GuideFigure>
        <ol className="list-decimal space-y-2 ps-6 marker:font-semibold marker:text-accent">
          <li>{copy.assetsLabel}</li>
          <li>{copy.installerLabel} <code className="break-all text-sm">PowerToysUserSetup-0.102.3101.0-x64.exe</code>{language === "zh" ? "。" : "."}</li>
          <li>{copy.archivesLabel}</li>
        </ol>
      </section>
      <section aria-labelledby="guide-comparison-heading">
        <h2 id="guide-comparison-heading" className="font-display text-xl font-semibold tracking-tight sm:text-2xl">{copy.comparisonTitle}</h2>
        <p className="mt-3">{copy.comparisonText}</p>
        <GuideFigure id="source-vs-installer-figure" src={comparison} alt={copy.comparisonAlt} height={572}
          caption={copy.comparisonCaption} controls={copy.controls} />
      </section>
    </div>
  );
}
