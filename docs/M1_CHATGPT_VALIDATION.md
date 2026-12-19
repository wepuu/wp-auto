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

## C · 外部验证

- 测试主机只读预检已完成。公网部署和真实 ChatGPT 授权、调用、刷新、撤销及确认均为 `NOT_RUN`。
- Hosted CI 和生产操作为 `NOT_RUN`。M1 未通过完整验收，保持 `P3_FULL_ACCEPTANCE_PASS=False`、`READY_FOR_CONTROLLED_USE=False`、`NOT_READY_FOR_PUBLIC_REGISTRATION=True`。
