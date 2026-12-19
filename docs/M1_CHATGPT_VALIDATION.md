# M1 验证记录

[实施计划](M1_CHATGPT_IMPLEMENTATION_PLAN.md) · [架构规划](WPAUTO_CHATGPT_ARCHITECTURE_PLAN.md)

## A · 静态兼容性

平台基线 `e8778da`。以下结论只覆盖代码和公开资料。

- [Provider](../packages/oauth-provider/src/index.ts) 使用预注册公共客户端、授权码、PKCE 和刷新轮换，关闭动态注册。先验证 ChatGPT 的预定义客户端模式。目标工作区的实际配置和管理页面回调尚未核实。
- [授权服务](../apps/authorization-service/src/server.ts) 分开处理 OIDC 和站点资源权限。不能由 `offline_access` 的声明推断已签发刷新令牌。账号会话、原生离线访问和 R112 持久只读候选分开验证。
- [连接器契约](WORDPRESS_CONNECTOR_CHANGES.md) 保留 23 个工具和草稿限制。公开变更仅做无副作用预演。控制面不接收 WordPress 内容、工具参数或结果。
- 独立站点地址模板的合作资格和域名覆盖为 `NOT_CONFIRMED`。现有工作区接入路径不能证明个人版分发。

## B · 本地验证

基线为 `e8778da`，工作树使用 Node 26.11.1、pnpm 11.19.0、oidc-provider 9.12.2。依赖从锁文件离线安装。以下为独立本地验证，未调用 OpenAI 或真实站点。

| 层次 | 结果 | 证据范围 |
| --- | --- | --- |
| 离线协议与授权 | PASS | 40 项。包括 [Provider 回调和发现](../packages/oauth-provider/test/provider.test.ts)、精确资源 Grant、授权服务、撤销 worker 与 23 工具范围契约。稳定和连接专属两种 HTTPS 回调各自精确匹配 |
| [确认模拟](../scripts/m1-confirmation.test.mjs) | PASS | 3 项。模型预览不能触发确认，检查取消、超时、重复点击、站点与版本替换、权限丢失。点击来自测试闭包，无法证明真实宿主提供可信确认 |
| [本地授权 HTTP](../packages/database/test/tenant-provider-http.test.ts) | PASS | 2 项，未跳过。Docker PostgreSQL 16.10，独立 [P3-D 夹具](../packages/database/test/p3d-fixture.ts)，只用 001–013 和 015，模拟邮件。原生及预注册 Web 客户端均验证跨租户拒绝、错误资源和错误 PKCE 拒绝、签名和绑定。Web 额外验证脱离登录浏览器的换码、明确请求离线访问、主动刷新轮换、撤销后拒绝及另一租户续期 |
| WordPress 发现 | PARTIAL | 见下方。挑战指向的原始地址返回 301，跟随同源跳转可取得正确元数据 |
| 项目检查 | PASS | `pnpm typecheck`、`pnpm lint`、Provider 测试项目类型检查和 Git 空白检查通过 |
| 额外的数据库测试项目类型检查 | FAIL | `pnpm exec tsc -p packages/database/test/tsconfig.json` 共 54 条诊断。使用相同 TypeScript 配置与依赖、分别读取基线及修改后的测试源文件，按文件名和诊断码统计一致。该项独立于根项目构建 |

### 首次失败及后续处理

- 首轮模拟 HTTP 测试中原生用例通过，Web 用例在跨租户交互检查跳转时失败（`ERR_ASSERTION`，初版测试第 230 行）。测试代码中辅助客户端只登记了本机回调。改为对两个模拟 Web 客户端分别登记相同的精确 HTTPS 回调，保留原有拒绝断言。用全新数据库验证通过。两次数据库容器均已停止。
- 新增用例首次 lint 指出非空断言，已改用明确的本地服务地址。未改变生产服务、授权策略或连接器。
- Docker 默认网络创建失败，改用单独指定的内部网络。首个 WordPress 进程内请求返回 401，但缺少预期的响应头。后续验证使用临时站点的真实 HTTP 响应，单独记录结果。

### WordPress 站点发现

Docker 内部网络，无宿主发布端口。WordPress 7.0.2、PHP 8.4 镜像、MariaDB 11.8.5，连接器本地工作树 `eb37e7b` 的源码和已有运行时只读挂载。用合成站点、临时公钥和本地配对状态模拟激活，未做外部配对或真实 TLS 验证。

1. 未启用或待配对时不发布元数据。模拟激活后，匿名 POST 到 MCP 路径返回 401，含指向路径专属元数据的 Bearer 挑战。
2. 对挑战中的精确地址执行 GET，返回 301。目标为同源、仅补末尾斜杠的地址，GET 返回 200，完整资源、签发者、只读范围和 Bearer 传输符合预期。即使切换固定链接设置，原地址直接返回 200 的检查仍失败。
3. 新建无尾斜杠固定链接的站点复核，仍为 301 → 200。断开模拟配对后，已解析地址返回 404。容器和自建网络均已清理。
4. **待核实**。在获准的真实客户端中检查是否接受同源跳转并保留精确资源。若不接受，停止该路径，另行评审连接器路由修正。未通过改写 OAuth 受众、代理流量或放宽认证解决。

### 复核方法

在当前分支按锁安装并构建后运行以下命令。数据库命令只可在为本次测试单独准备的临时本机 PostgreSQL 实例执行，进程内设置 `WEPUU_TEST_DATABASE_URL`，未设置时跳过不能算通过。

```sh
pnpm exec tsx --test --test-concurrency=1 packages/contracts/test/scope-contract.test.ts packages/oauth-provider/test/provider.test.ts packages/oauth-provider/test/resource-grant.test.ts apps/authorization-service/src/server.test.ts apps/authorization-service/src/revocation-worker.test.ts scripts/m1-confirmation.test.mjs
pnpm exec tsx --test --test-concurrency=1 packages/database/test/tenant-provider-http.test.ts
```

### 数据流复核

模拟回调只检查重定向目标，浏览器不跟随外部链接。合成令牌在测试进程内校验。WordPress 请求留在临时容器内，未向控制面发送内容、工具参数或结果。未运行 R112、未改冻结输入。真实跨对话续期、自然到期、撤销事件送达站点和个人用户分发仍需单独证据。

## C · 测试环境部署与外部验证

**2026-12-19 UTC · 测试环境部署通过，M1 端到端验收未完成。** 基于 `c3cd9f4` 构建独立镜像，复用测试机已有的 Docker、宝塔 Nginx 和 Cloudflare 解析。两个测试域名的独立 HTTPS 配置已生效。当前仅开放站点首页、所需静态资源、就绪和公开发现信息。

| 项目 | 核验结果 |
| --- | --- |
| 隔离部署 | 控制服务、授权服务、PostgreSQL、WordPress 和 MariaDB 共 5 个容器均为 healthy。应用端口仅绑定回环地址。两个数据库独立，未使用生产数据 |
| PostgreSQL | 先确认新库的业务表数为 0。单独初始化并回读 001–013、015，共 14 个文件，未执行编号 014。服务启动不执行迁移 |
| 密钥 | 用项目工具生成独立测试密钥，公钥发布满 20 分钟后激活。数据库中仅有 1 把活动密钥。源站与边缘返回同一把 RS256 公钥，未发现私钥字段 |
| WordPress | 6.9.4，PHP 8.3.31，连接器 0.1.0。安装前核对 ZIP 清单 789 项。插件已激活，注册关闭，站点未配对 |
| HTTPS 与发现 | 源站与边缘首页、授权服务就绪、OIDC 和 OAuth 发现、JWKS 均返回 200。两个发现文档的 issuer 和端点来源正确，支持 S256、公共客户端和离线范围，未公布动态注册入口 |
| 访问边界 | 内部指标、账号登录及 WordPress 登录在源站与边缘均返回 404。邮件发送关闭，使用模拟邮件配置。OAuth 客户端、平台站点与 Grant 的计数均为 0 |

### 部署中发现的问题

- 初次启动时 Compose 把临时文件系统的挂载选项拆成多个路径，Docker 在初始化前拒绝启动。复核新库仍为空后，修正挂载语法，再执行一次初始化。宝塔签发结果首次未回传完整状态，核对已有有效订单及证书后直接复用，未重复签发。
- 本机初次统计 JWKS 得到 0。PowerShell 将 `application/jwk-set+json` 响应作为字节数组返回。先按 UTF-8 解码再解析，复核为 1 把公钥。
- 首页两个带版本号的 WordPress 核心脚本初次返回 404。只为这两个路径处理单一版本参数，修正后源站和边缘均返回 200。源站回读与无参数脚本内容相同，附加参数仍被拒绝。保留本次修改前的测试虚拟主机配置。

### 真实连接前的核对

- 测试环境的登录页面、配对页面及其脚本在内部 HTTP 检查中均返回 200。公网入口仍限制请求方法并移除会话信息，站点出站通信仍受限。真实邮件发送尚未配置。未发起登录或配对。
- 公网 OIDC 与 OAuth 发现文档均声明支持授权响应签发者标识，且 issuer 与预期一致。两者均支持公共客户端，未声明 CIMD 或 DCR。依照 [OpenAI 认证指南](https://developers.openai.com/plugins/build/auth)，仍须核对配对后的资源元数据及管理页显示的精确回调地址，不能仅据此选用固定回调。
- 补充 [Provider 回调测试](../packages/oauth-provider/test/provider.test.ts)。本机针对两种预注册 HTTPS 回调分别省略 PKCE 挑战，验证 303 错误跳转返回唯一且精确的签发者、原始状态和预期错误，未签发授权码。禁止跟随跳转，没有向 ChatGPT 发送请求。Provider 8 项通过，0 跳过，测试项目类型检查、单文件 ESLint 和差异检查通过。该结果与 B 阶段有重叠，不累加。
- 工作区操作界面未能初始化，无法核实预定义客户端配置及回调。未登记猜测的地址。未改变认证策略或连接器，控制面没有接收文章、工具输入或输出。

### Business 私测准备

- [官方权限说明](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)确认新版插件页可以直接添加自定义 MCP。Business 工作区需要管理员或所有者身份，无须另找开发者模式。用户已看到添加入口，当前角色、实际 OAuth 表单和客户端注册方式待核实。不能据此推断 Plus 的权限。
- 在测试 WordPress 进程中核对 `rest_url('wp-auto/mcp')`，与预期完整 HTTPS 资源逐字一致。此项没有向 MCP 发起请求，不能证明路由可访问或已完成配对。
- 控制服务到邮件服务的 TLS 验证通过。只读域名查询返回 HTTP 401，分类为仅发送权限，无法通过该接口核实发件域。此阶段未启用发信、未发送验证码，未将邮件凭据挂载至授权服务。

### Business 表单与 M1 登录入口

- 用户截图确认 [Business 网页插件入口](https://chatgpt.com/plugins)允许选择 HTTPS、用户自定义 OAuth 客户端、可选客户端密钥、Token 端点验证方法 `none` 和 PKCE S256。桌面设置中 STDIO 和流式 HTTP 配置不构成网页版连接证据。网页此时提示无法自动发现，站点未配对且相关入口尚未开放，无法据此判断客户端兼容性或 301 影响。
- 截图中的连接专属回调显示不完整。待站点配对、发现成功后再从同一表单复制并逐字核对最终回调，禁止通配符。授权服务公开元数据给出的授权与换码路径分别为 `/auth` 和 `/token`。拟使用公共客户端、只读范围及单独的续期请求，无需动态注册或额外身份声明。
- M1 控制服务已在测试模式启用真实邮件配置。仅该容器挂载受保护的发信凭据。测试配置限制每日最多一封。[控制服务](../apps/control-api/src/main.ts)仅在测试模式下读取指定收件人，[登录处理](../apps/control-api/src/server.ts)在邮件绑定、发送、重发与验证前检查规范化地址。保持原有身份、会话、租户和站点授权检查，未变更连接器、数据库结构或工具数据流。
- [离线控制服务测试](../apps/control-api/src/server.test.ts)选跑 8 项，全部通过，含非指定邮箱拦截、模拟允许地址、认证与租户边界。控制服务构建及三文件 ESLint 通过。运行中的两个构建文件与本地 SHA-256 一致。
- 仅开放受限登录、发送与验证、必要静态资源及个人工作区首页。首轮 Python 只读公网检查均返回 403，原因未确定。独立 curl 核验源站与边缘登录页、CSS、就绪均为 200，GET 发送接口为 405，重发与内部指标为 404。本机复核登录页含表单、Cookie 和禁止缓存标记。未用模拟请求触发真实验证码。
- 回退顺序为先关闭本次登录入口，确认外部不可达后再共同移除邮件与收件人配置、恢复原控制容器。不得在移除收件人限制后保留公网真实发信。

### M1 登录首次提交停止记录

- 首次浏览器提交发送表单收到 Nginx 原生 403。数据库发送预留和尝试均为 0。保留本次失败，未重发，未重置额度。
- 源站和公网登录响应原先依次包含应用的 `Referrer-Policy: same-origin` 与 Nginx 的 `no-referrer`。后者可能使普通表单 POST 的 Origin 序列化为 `null`。空表单测试中空来源标识及异源得到 Nginx HTML 403，同源到达应用后因缺少 CSRF 得到 JSON 403。没有采集用户请求头，不能断言原请求的实际 Origin。
- 备份测试配置后，仅在登录、发送和验证路径停止追加第二条策略。配置检查及平滑重载通过。源站与公网登录页均返回 200 且只有一条 `same-origin`，就绪路径仍为 `no-referrer`。发送和验证入口的空表单均维持上述来源与 CSRF 拒绝行为。发送预留和尝试仍为 0。未变更应用、租户、授权策略或 WordPress 数据流。
- 新浏览器登录、真实投递及后续配对尚待独立验证。原页面持有旧策略，需要重新打开登录页取得新表单。

### 剩余验收

- 真实 OTP、站点配对、ChatGPT OAuth、MCP 调用、跨会话续期、撤销传播和可信确认均为 `NOT_RUN`。真实试验前须明确操作范围，并单独开放所需路径及站点通信。当前只读入口不能用于登录或授权。
- 个人用户目录资格及独立域名支持仍为 `NOT_CONFIRMED`。本地发现地址的 301 风险仍待真实客户端验证。源站证书有效期至 2027-03-19 UTC，自动续期尚未验证。
- Hosted CI 和生产操作为 `NOT_RUN`。保持 `P3_FULL_ACCEPTANCE_PASS=False`、`READY_FOR_CONTROLLED_USE=False`、`NOT_READY_FOR_PUBLIC_REGISTRATION=True`。
