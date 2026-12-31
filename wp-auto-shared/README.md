# WP-Auto 双项目协作

[双项目看板](../docs/COORDINATION.md) · [设计变量](design.json) · [中英文词库](words.json) · [接口基线](api.json)

平台 0.5.0 和插件 0.1.0 独立构建。共享文件随平台仓库管理，正式插件仓库保留工具和规范的离线镜像。WordPress 安装包只使用生成好的本地 PHP、CSS 和原有静态资源。无需在 WordPress 安装 Node，也无需让运行中的站点访问平台来下载规范。

## 日常开发

在平台根目录执行下列命令。沿用仓库 Node 26 和 pnpm 11.19.0。默认目标为同级正式插件工作树 `wp-auto-connector`。路径不同时，平台设置 `WP_AUTO_CONNECTOR_DIR`，插件设置 `WP_AUTO_PLATFORM_DIR`。请只指向可信的本地开发工作树。旧版界面副本、历史验收包和线上目录均不作为目标。

**自动同步**在双项目开发环境运行平台的 `pnpm build`、`pnpm typecheck`、`pnpm test`、`pnpm lint`，或插件的 `composer test`、`composer lint` 时触发。默认目录缺少另一端时保留单项目工作流。精简容器的构建上下文没有共享源与开发文档，直接编译已生成代码。CI 的自动入口在完整检出中只核对当前快照，检查失败不会写文件。平台修改生成器本身后需从平台发起同步，确保插件使用匹配的版本。

插件也提供 `composer shared:check`、`composer shared:sync` 和 `composer shared:watch`。双项目联合交付前在平台运行 `pnpm shared:test`。

| 命令 | 用途 |
| --- | --- |
| `pnpm shared:check` | 只读核对两端实际源码、接口、资源、生成结果和看板。任一不一致返回非零退出码 |
| `pnpm shared:sync` | 先检查契约和冲突，再更新受管文件与看板，并重新核对两端 |
| `pnpm shared:watch` | 前台监听开发工作区，每 1.5 秒检查一次，按需同步。Ctrl+C 停止。修改工具本身后需重新启动 |
| `pnpm shared:local` | 只检查平台与本地快照，供独立检出和 CI 使用 |
| `pnpm shared:test` | 用临时副本验证传播、冲突保护、负例和监听。运行前先确保两个工作目录已同步 |
| 插件根目录执行 `node tools/wp-auto-shared/sync.mjs local` | 独立核对插件源码与镜像，无需平台目录 |

两个项目各自维护 `docs/PROJECT_STATUS.json`。更新本项目的 summary、next 和 stage。stage 可选 planned、developing、local、review、blocked。每项描述限 200 字，只写工程阶段，不写账号、密钥、客户或站点数据。同步后两个 `docs/COORDINATION.md` 都包含两端进度。两个 `docs/COORDINATION.json` 保存相同的共享版本和受管文件摘要。快照版本覆盖规范、生成工具、共享品牌资源和进度，不代表全部业务源码版本。

## 改动归属

1. 平台的 `wp-auto-shared/design.json` 定义主题配色、圆角、间距和内边距。生成器只更新 CSS 中的 shared 标记区。WordPress 变量使用 wpa 前缀，原有布局和断点由项目各自维护。图标、Inter 字体、WordPress 插图分别核对一致性。更换资产需要有权使用的文件，两端分别更新后再核对。
2. `words.json` 中 common 为共用标签，permissions 为五项权限的图标、标题和准确说明，connector 为插件专用文案，reserved 保留当前正式工作树未启用的 SEO 策略与发布恢复词条，platform 为平台的英文标签或状态码到中文的映射，steps 与 outcomes 为授权、配对和登录流程。双语数组的顺序为英文、简体中文。平台消息和插件 Vocabulary.php 由此生成，保留 WordPress gettext 字面量。各端独有的动态模板、浏览器校验、WordPress 核心提示和原生菜单由各端维护。新增公共术语时，应从共享词库引用并补上两端渲染测试。
3. `api.json` 是受审查的兼容基线。只比较源码中的版本、路由、交接字段、授权入口、协议、23 项工具顺序和 5 项权限映射，不生成认证代码，不自动修补接口。仅覆盖默认配置。发布实验保持隔离。变更协议需先完成相应 ADR 和审批。匹配使用定向源码规则，重构或格式变化可触发人工复核。
4. 插件的 `tools/wp-auto-shared` 为只读镜像。请在平台源目录维护生成器。受管输出和源不一致时，先保留手工变更，再将有效修改迁入源文件。冲突检查在写入前完成，单文件通过同目录临时文件替换。跨目录写入不具备数据库事务语义。中断后检查两端差异，再运行同步和检查。避免并行运行多个写入进程。
5. 交付时在两端一起运行 `shared:check` 与 `shared:test`，再运行各自的业务测试。两个项目的 CI 配置各自检查本地快照，不下载对方的私有源代码。分开提交时，在双方变更说明记录相同的 revision。单端 CI 不能发现另一个仓库尚未拉取的变更。

所有同步均为本机开发文件操作。没有常驻服务、Git 自动提交或推送。两端运行时仍使用同源的语言偏好，未新增跨域跟踪。配对、授权、撤销和内容边界沿用各自合同，正式联调与发布需要独立证据。
