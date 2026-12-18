# 主站前端源码交付

正式主站使用 V3。本仓库统一维护 [V3 前端](../previews/frontend-v3) 和现用后端。各版本复用内容、账号、VIP、媒体权限和后台。V3 发布候选从干净目录构建，本地验收使用隔离测试数据。

正式版显式选择 V3。默认的 V1 构建只用于兼容验证。当前源码不再支持构建 V2，已交付旧版本的清单校验与启动保护仍保留。

## 准备和验证 V3 候选包

从正式源码根目录运行 `node scripts/prepare-publication.mjs --frontend=v3`，在返回的候选目录执行以下命令。候选目录保留根项目及 V3 各自的锁文件，现有前端发布目录可用于回滚。

```text
pnpm install --frozen-lockfile
npm ci --include=dev --prefix previews/frontend-v3
pnpm build --frontend=v1
pnpm test
node scripts/build-site.mjs --frontend=v3
```

构建会生成公用 `dist` 与 V3 私有 Next 运行目录。`dist/frontend-v3.json` 关联 V3 的构建 ID、锁文件和运行文件校验值。有 V3 清单的制品必须明确配置 `SITE_FRONTEND=v3` 并通过校验后才会启动。主站公开页面由 V3 提供，访问 `/original`、`/v1`、`/v2` 和 `/index.html` 会回到 V3 首页。V3 与现有 `/api`、`/share`、`/admin-console/` 共用主站域名。私有 Next 目录不进入公开静态根目录。回滚使用独立的上一套已验收制品。

CI 依据本次构建的清单运行文章、普通书、古籍、软件推荐和后台浏览器测试。手工复核采用 [.github/workflows/check.yml](../.github/workflows/check.yml) 的相同参数，确认 V3 专项无跳过。源码包包含测试与开发工具，只在隔离构建环境使用。

## 独立运行目录

仅在干净且已验收的构建副本执行。使用与目标相同的平台和 Node.js 24 补丁版本，目标必须在构建树外且尚未创建。以下示例在构建目录的同级准备运行包。

```sh
node scripts/prepare-runtime.mjs ../runtime
cd ../runtime
pnpm install --prod --frozen-lockfile
npm ci --omit=dev --prefix previews/frontend-v3
```

运行目录按清单复制当前版本的 dist、私有 Next 构建、服务代码、共享策略、锁文件、必要资源与备份恢复工具。保留原生可选依赖。构建缓存、测试、开发文档、预览启动脚本和旧版本目录不随包交付。保留已有代码按路径读取的素材，静态版本快照只排除已核实不被引用的四张旧场景副本。切勿在现役或回滚版本原地精简依赖。

安装后再次检查运行清单、启动和关闭 Next，在目标环境对照上次版本记录目录与依赖大小。正式切换前用隔离数据验证生产入口、权限及备份恢复。按 dist/static-delivery.json 安装并校验新静态快照，已打开页面仍需旧快照。代码和静态资源按[维护规则](MAINTENANCE.md)分别保留。

## 按影响范围验收

- 发布文章或更换媒体走内容流程，核对公开展示、阅读权限和旧链接。
- 局部样式或交互核对受影响页面、终端、主题与相关操作。
- 账号、邮件、验证码、社区身份或权限发生变化时，在预发布环境验证对应真实链路。
- 数据库或核心架构调整先验证备份、隔离恢复和回滚。主站、社区与商城的身份边界保持独立。

所有正式上线仍需按[发布流程](RELEASE-PROCESS.md)核对授权、版本、备份、容量与交接。GitHub 同步不切换运行版本。
