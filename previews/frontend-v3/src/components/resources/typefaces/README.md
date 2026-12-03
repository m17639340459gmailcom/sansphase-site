# 古籍原文字体

这两份网页字体采用 FontTools 4.63.0 和 Brotli 1.2.0。主字体保留 Adobe 的原粗体字形与布局功能，覆盖《山海经》首版和《道德经》明如禅室刻本定稿的原文用字，以及常用拉丁字符和标点。《道德经》新增 385 个汉字和全角问号后，主字体约为 1.54 MiB。补字集仍只含主字体缺少的 56 个汉字。新增古籍时检查实际用字覆盖，并按需更新子集和样式中的 `unicode-range`。

| 网页字体 | 上游版本、许可与原文件 SHA-256 |
| --- | --- |
| `classical-source-han-serif-bold.woff2` | [Adobe Source Han Serif SC Bold 2.003R](https://github.com/adobe-fonts/source-han-serif/blob/2.003R/OTF/SimplifiedChinese/SourceHanSerifSC-Bold.otf)，[SIL Open Font License 1.1](source-han-serif-OFL.txt)，`706b8c0de2deff6cbc0c87e2cdedfd33a78b7ffd76cebb4549012f197ba611fe`。子集字体名称为 Sansphase Classical Serif。 |
| `classical-jigmo-rare.woff2` | `Jigmo2.ttf` 取自 [上地宏一与 GlyphWiki 字雲 2025-09-12](https://kamichikoichi.github.io/jigmo/)，CC0 1.0，原压缩包 `5744c7386d129475d87607ca66d043c8793c65448adeaedc921b6931890e5d0b`。 |
