# M1 验证记录

[实施计划](M1_CHATGPT_IMPLEMENTATION_PLAN.md) · [架构规划](WPAUTO_CHATGPT_ARCHITECTURE_PLAN.md)

## A · 静态兼容性

平台基线 `e8778da`。以下结论只覆盖代码和公开资料。

- [Provider](../packages/oauth-provider/src/index.ts) 使用预注册公共客户端、授权码、PKCE 和刷新轮换，关闭动态注册。先验证 ChatGPT 的预定义客户端模式。目标工作区的实际配置和管理页面回调尚未核实。
- [授权服务](../apps/authorization-service/src/server.ts) 分开处理 OIDC 和站点资源权限。不能由 `offline_access` 的声明推断已签发刷新令牌。账号会话、原生离线访问和 R112 持久只读候选分开验证。
- [连接器契约](WORDPRESS_CONNECTOR_CHANGES.md) 保留 23 个工具和草稿限制。公开变更仅做无副作用预演。控制面不接收 WordPress 内容、工具参数或结果。
- 独立站点地址模板的合作资格和域名覆盖为 `NOT_CONFIRMED`。现有工作区接入路径不能证明个人版分发。

## B · 本地验证

待执行。离线、数据库、站点和模拟确认分别记录。

## C · 外部验证

- 测试主机只读预检已完成。公网部署和真实 ChatGPT 授权、调用、刷新、撤销及确认均为 `NOT_RUN`。
- Hosted CI 和生产操作为 `NOT_RUN`。M1 未通过完整验收，保持 `P3_FULL_ACCEPTANCE_PASS=False`、`READY_FOR_CONTROLLED_USE=False`、`NOT_READY_FOR_PUBLIC_REGISTRATION=True`。
