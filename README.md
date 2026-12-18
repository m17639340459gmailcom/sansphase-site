<div align="center">

![SANSPHASE · 無相](docs/assets/readme-banner.png)

**记录想法，分享作品，保留探索的轨迹。**

个人博客 · 软件作品 · 资料分享 · 社区交流 · 前台作者模式

[![Build & tests](https://github.com/m17639340459gmailcom/sansphase-site/actions/workflows/check.yml/badge.svg)](https://github.com/m17639340459gmailcom/sansphase-site/actions/workflows/check.yml)
![Node.js 24](https://img.shields.io/badge/Node.js-24-88b8a5?style=flat-square)
![Payload 3.90.2](https://img.shields.io/badge/Payload-3.90.2-a7b8dc?style=flat-square)
![Release candidate](https://img.shields.io/badge/Status-release_candidate-c2abd8?style=flat-square)

[使用说明](docs/AUTHOR-GUIDE.md) · [项目结构](ARCHITECTURE.md) · [部署指南](docs/DEPLOYMENT.md) · [发布流程](docs/RELEASE-PROCESS.md) · [维护与数据保护](docs/MAINTENANCE.md)

**主站源码入口。** 正式 V3 前端和现用后端在本仓库统一维护。V3 页面在 [previews/frontend-v3](previews/frontend-v3)，其中有使用示例数据的本地预览说明。主站服务在 [server](server)，V3 通过同域接口使用原有的账号、内容和会员服务。

</div>

## 关于项目

**协作者入口：** [协作指南](CONTRIBUTING.md) → [按功能找代码](docs/CODE-MAP.md) → [文档目录](docs/README.md)。首次参与开发请按这个顺序阅读，不从历史发布记录或生成文件开始修改。

**SANSPHASE / 無相** 是一个以星空、玻璃材质和三维场景为视觉语言的个人网站。访客浏览文章与作品，作者登录后直接在前台编辑、上传和发布，日常操作集中在「作者模式」中。

主站内容与账号由自托管的 **Payload + SQLite** 保存，主站前后台运行在同一个 Node.js 进程里。香港社区使用独立进程和数据库，通过身份桥接复用主站账号、UID 与 VIP。前端效果、内容数据与部署配置分别维护，统一从源码构建。

登录滑块验证已提供本地接入：拼图生成与基础轨迹校验复用 Tianai，私有 Java 21 服务独立于账号与内容；使用前需额外构建、配置和验证运行环境。当前没有启用生产配置，范围与验证边界见 [登录验证](docs/LOGIN-VERIFICATION.md)。

> 软件版本仍标记 **1.0.0-rc.1**，主站与香港社区已部署。具体线上版本以各站 `/healthz` 和私有发布回执为准；源码提交和版本名称本身不代表部署成功。公开仓库包含源码和测试，不包含站长账号、私有配置、真实数据库及上传文件。

## 可以做什么

| 场景 | 当前能力 |
| --- | --- |
| 阅读与发现 | 博客文章、标签与搜索、封面和正文阅读 |
| 展示与分享 | 作品、资料、软件推荐、详情介绍与附件下载 |
| 前台创作 | 富文本编辑、文字颜色、表格、封面、草稿、发布与撤回 |
| 个人空间 | 头像、签名、平台主页、公告海报、背景图库与主题配色 |
| 日常组件 | 访客授权定位天气、设备本地时区、日历、音乐上传与音频直链 |
| 内容保护 | 作者认证、公开字段过滤、草稿媒体访问控制、上传检查 |
| 社区交流 | 板块、发帖回复、每日签到、星尘、兑换、作者任命的指定板块版主 |
| 社区治理 | 待审与举报、管理审计、版本化公约及十秒阅读确认、申诉联系方式 |
| 自托管维护 | 构建校验、健康检查、数据库与媒体备份、恢复和部署模板 |

音乐平台分享链接保留跳转入口，酷狗账号歌单尚不支持站内直接播放。有声自动播放受浏览器限制。读者注册、邮箱验证码、个人资料、VIP 权限及用户管理已实现。成长等级与 VIP1–VIP8 使用服务器经验和有效会员成长日；会员有效期、等级与管理任命分别核验。规则见 [社区经验与 VIP](docs/COMMUNITY-EXPERIENCE-RULES.md)。VIP 在线支付和订单尚未包含在正式版本。

## 网站怎样运行

```mermaid
flowchart LR
  V[访客浏览] --> W[网站前台]
  A[作者登录] --> E[前台作者模式]
  W --> S[Node.js 网站服务]
  E --> S
  S --> P[Payload · 认证与内容]
  P --> D[(SQLite 数据库)]
  P --> M[私有上传目录]
  D --> B[备份与恢复]
  M --> B
```

生产环境在网站服务前使用 Nginx 提供 HTTPS。当前没有启用独立的 Payload 管理面板；作者模式是日常内容管理入口。更详细的职责与数据边界见 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 本地开发与验证

需要 **Node.js 24.21.0 或同主版本更高补丁**和 **pnpm 11.19.0**，依赖版本通过锁文件固定。

```sh
pnpm install --frozen-lockfile
npm ci --include=dev --prefix previews/frontend-v3
pnpm build --frontend=v1
pnpm test
node scripts/build-site.mjs --frontend=v3
```

第一轮构建检查共享资源和历史兼容，最后一步构建正式主站 V3。正式候选包、生产依赖和浏览器验收见[主站前端源码交付](docs/FRONTEND-DELIVERY.md)。集成测试使用隔离的临时数据库，不修改真实文章。

预览主站与社区的虚构样例运行 `pnpm preview:community`，打开 `http://127.0.0.1:4177/#/community/home`。该命令先从当前源码完成类型检查和干净构建，成功后再启动预览，避免拉取新源码后继续读取旧 `dist`。样例服务只监听本机，临时社区数据库在正常退出时删除；它不提供真实邮箱注册或生产登录，不能作为外部服务验收。

**启动个人网站还需要私有数据。** 此仓库目前面向现有站点的维护与迁移，尚未提供面向其他使用者的一键初始化向导。站长先通过私有备份恢复数据库、媒体和配置，再运行：

```sh
pnpm dev
```

默认本地地址为 `http://127.0.0.1:4176/#/notes`。私有配置默认位于 `.local/payload-env.json`，也可通过 `PAYLOAD_CONFIG_FILE` 指定；缺少配置时会明确报错，不用演示文章替代真实数据。请勿将私有备份提交到仓库。

## 工程地图

协作主分支目前是 `codex/release-preparation`。每项功能使用独立分支与 PR；合并与生产部署分开执行，不自动合入其他开发者的未完成分支。业务以 TypeScript 为主，现有 JS/JSX 按职责逐步维护，兼容 `.mjs` 入口不作为重复文件随意删除。

```text
src/          页面、组件、主题、前台作者模式
public/       固定公开素材
server/       内容服务、认证、上传、Payload 数据适配
scripts/      构建、启动、备份、恢复与发布检查
tests/        功能测试、集成测试与隔离测试数据
deploy/       Nginx、systemd、环境与定时备份模板
docs/         使用、部署与发布说明
```

`dist/` 为生成产物，不手工修改。真实数据、密钥、本地检查报告及历史实验归档均不纳入公开源码。

## 部署与维护

目标环境是 **Ubuntu 24.04 + Node.js 24.21.0 或同主版本更高补丁 + Nginx**。生产入口为 `pnpm start`，需要 HTTPS 站点地址、生产环境变量和私有配置的绝对路径。具体顺序与回滚方式见 [腾讯云部署指南](docs/DEPLOYMENT.md)。

| 操作 | 命令 / 说明 |
| --- | --- |
| 备份数据库、媒体与配置 | `pnpm cms:backup` |
| 在本机维护作者账号 | `pnpm cms:account` |
| 恢复至全新目录 | `pnpm cms:restore "备份目录" "新数据目录" "新配置文件.json"` |
| 检查服务健康状态 | `pnpm healthcheck` |
| 准备经过扫描的公开源码副本 | `pnpm release:prepare` |

附件与软件安装包上限为 **15 GiB**，图片为 **25 MiB**，音乐为 **100 MiB**。大文件采用流式上传，但尚无断点续传；容量上限不代表服务器磁盘一定足够。空间要求见 [大文件上传说明](docs/UPLOAD-15GB.md)。

## 工程状态与路线图

主站既有版本的生产验收记录继续保留。当前社区候选需要按 [社区上线检查](docs/COMMUNITY-PRELAUNCH.md) 单独核验邮件投递、生产迁移、代理配置、备份恢复、容量与真实浏览器页面；GitHub 合并不执行部署。

| 阶段 | 状态 | 范围与验收依据 |
| --- | --- | --- |
| 工程基线 | 已完成 | 统一源码构建入口；运行数据、密钥与测试数据隔离；公开源码清单与敏感信息扫描。 |
| 自动化验证 | 按提交核验 | 类型检查、构建完整性、隔离业务测试；具体数量和范围见本次发布记录与 GitHub Actions，不沿用旧版本统计。 |
| 部署准备 | 已提供 | 生产启动与构建完整性校验、Nginx HTTPS 配置、健康检查、备份恢复及回滚文档。 |
| 生产验收 | 基础项已通过 | 腾讯云实机构建、HTTPS 与备案页脚、进程重启恢复、公开资源和匿名权限检查；无损图片衍生尺寸、缓存校验及原文件完整性检查通过。后续性能验收按版本追加记录。 |
| 数据保护 | 已启用 | 每日备份、验证后轮换保留、发布前隔离恢复和异地副本核验；具体数据范围以私有回执为准。 |
| 运维完善 | 待补充 | 持续自动异地备份、外部可用性与容量告警；大文件存储扩容按实际需求安排。 |
| 社区候选 | 上线准备 | 社区、星尘、公约、版主权限、账号防护已进入源码；成长经验及 VIP 自动晋级暂未启用，正式部署须另行验收。 |
| 后续迭代 | 独立阶段 | VIP 在线支付和订单、可索引文章路由、大文件断点续传。开发分支存在不等于功能上线。 |

自动化验证结果不等同于生产环境验收。最新构建状态见 [GitHub Actions](https://github.com/m17639340459gmailcom/sansphase-site/actions/workflows/check.yml)，验证范围与已知限制见 [发布候选版记录](docs/RELEASE-PREPARATION-2026-09-15.md)。

## 素材与许可

第三方组件、字体与素材保留各自的许可和来源说明，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。仓库公开用于展示与维护；本项目尚未对全部原创代码和素材统一授予开源许可，复用时请分别核对授权范围。
