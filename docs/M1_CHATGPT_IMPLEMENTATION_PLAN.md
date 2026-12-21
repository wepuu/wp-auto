# M1 · ChatGPT 接入可行性实施计划

目标是让个人站长通过 ChatGPT 直接使用自己的 WordPress 站点。按 [Roadmap](ROADMAP.md) 和[架构规划](WPAUTO_CHATGPT_ARCHITECTURE_PLAN.md)推进，所有结论和首个失败集中记入 [M1 验证记录](M1_CHATGPT_VALIDATION.md)。

## A · 确定接入方式和可回滚基线

从 `main` 的 `e8778da` 建立 `codex/m1-chatgpt`。每个可验证结果只提交相关文件，推送并核对远端提交号。已共享变更用 `git revert` 回退。合并与发布分开，不在此分支混入其他候选、环境配置或测试数据。

| 要回答的问题 | 先做什么 | 需要保留的结论 |
| --- | --- | --- |
| 客户端能否注册 | 对照[认证指南](https://developers.openai.com/plugins/build/auth)，优先验证预注册公共客户端、精确 HTTPS 回调、PKCE S256、issuer 和完整站点 resource | 分开记录本地协议能力和目标工作区可配置性。若只能用 CIMD 或 DCR，记录差距并评审，保持现有注册策略 |
| 谁能试用 | 先查[自定义 MCP 权限](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)，选择可管理私有连接的测试工作区 | 工作区通过仅证明试验路径。个人账号自助使用需要 M6 验收 |
| 一个目录入口能否接入独立域名 | 核实[客户地址模板](https://developers.openai.com/plugins/build/plugins#package-plugin-templates)合作资格，准备两个独立 HTTPS 域名分别核对实际绑定 | 模板示例不能证明任意域名可用。资格或路径未确认时保留阻塞，禁止改用平台代理 |

只读核对测试主机资源、容器运行条件和已有 HTTPS 服务。服务器地址、账号和具体环境清单留在私下沟通中。

## B · 本地验证优先

1. 按本分支锁文件安装依赖，检查 Node、pnpm 与 TypeScript。先运行范围映射、精确 Grant、授权服务和 Provider 用例。验证测试客户端只能使用精确回调，拒绝错误资源、错误 scope 和过期授权。
2. 用 Docker Desktop 隔离 PostgreSQL，验证租户边界和授权生命周期。独立 WordPress 与 MariaDB 只使用合成数据，验证站点、插件加载和未授权行为。测试依赖以本分支为准，不复用 R112 或生产数据库。
3. 用无副作用的本地模型预演“预览 → 明确确认或取消 → 核对当前版本”。覆盖换站、授权撤销、版本过期和重复操作。参照[工具可见性](https://developers.openai.com/plugins/reference)与[服务端确认要求](https://developers.openai.com/plugins/build/mcp-server)，单独验证可信交互来源，不能把模型传入的字段作为授权。
4. 只修复有证据的实现差距。改变认证契约、工具或连接器前先评审。测试数据不进入控制面。记录版本、阶段、错误码、有效位置与计数，不保留原始报文或敏感值。

## C · 获得具体授权后进行公网试验

### ChatGPT 私测入口

双站实测由用户在一个 Plus 账号完成，见[双站记录](M1_CHATGPT_VALIDATION.md)。以下 Business 角色步骤仅适用于此前的工作区试验。后续按实际套餐分别记录私有插件创建、切站、自然到期和目录安装结果。

1. 用 Business 管理员或所有者身份在网页版打开「插件 → ＋ → 添加自定义 MCP 服务器」。按[当前插件流程](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)逐个确认风险，无需先开开发者模式。先核对表单，暂不扫描或发布。
2. 管理员在 WordPress 完成配对后，核对未授权挑战、资源发现及签发者。表单使用插件显示的完整 HTTPS 地址，路径为 `/wp-json/wp-auto/mcp`。不得填写网站首页、授权服务地址或再追加 `/mcp`。
3. 选择 OAuth。仅在支持预定义公共客户端时使用已登记的 Client ID，按[认证指南](https://developers.openai.com/plugins/build/auth)核对管理页给出的精确回调。若要求密钥或只提供自动注册，暂停并记录选项。邮件服务密钥、WordPress 凭据均不能填入此表单。
4. 仅在授权与回调配置就绪后，按[连接测试指南](https://developers.openai.com/plugins/deploy/connect-chatgpt)进行一次私有连接。只授予读取能力，单独核对离线访问请求。保持工作区发布关闭，工具扫描和真实调用分开取证。

### 试验范围与验收

先确认测试域名与 TLS、隔离资源、操作时间、客户端和站点、调用次数、退出与恢复范围。主机已有服务时须避开现有监听与路由。部署、域名或 Nginx 变更、真实 OTP、OAuth、MCP、Grant 和清理按具体授权执行。

| 顺序 | 操作与通过条件 |
| --- | --- |
| 1 | 测试站点管理员主动启用并配对。核实 401 Bearer 挑战、路径专属 PRM、授权服务器元数据、精确 issuer、回调与站点受众。只请求获准的只读范围 |
| 2 | 在 ChatGPT 完成一次授权、工具发现和一次指定健康检查。由站点侧证实直接调用，检查平台没有工具数据。新对话重复验证连接复用 |
| 3 | 等待原令牌有效期与时钟容差均过去后，核对刷新轮换和后续访问，无新登录。分开记录跨会话、跨令牌、跨天观察，不凭时间推断已刷新 |
| 4 | 验证站点错配、跨租户拒绝及指定 Grant 撤销。验证撤销传播、独立授权不受影响，禁止自动回退到应用程序密码 |
| 5 | 使用独立无发布能力的演示环境，核实 ChatGPT 内的确认可由站点验证。测试取消、替换目标和重复提交，不触碰冻结工具或真实文章 |

一次性操作首次失败即停，清理另记。未运行记为 `NOT_RUN`，证据不足记为 `NOT_CONFIRMED`。只有直连、续期、撤销、独立域名分发和可信确认均有证据才可申请 M1 通过。原有发布状态保持不变。
