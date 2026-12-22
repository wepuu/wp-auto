# M2 草稿验证记录

基线为平台 394830d，连接器仓库 eb37e7b，使用本地 build/p3a7-pairing-scope/wepuu-auto-connector 包。M1 独立域名与目录分发仍未确认。保留原有只读连接。M2 不授权发布。

## A · 本地 Docker

运行 python scripts/m2/local.py <连接器解包目录> <Rank Math 1.0.278 zip>。仅用内部网络和临时容器，WordPress 7.0.2、PHP 8.4、MariaDB 11.8.5，Rank Math 校验值来自连接器 PHASE_1_6_0_1_VALIDATION.md。

首次通过。贡献者直接调用 WordPress Abilities，建稿及相同请求重放只增加一篇，回读状态与标题成功。隔两秒编辑后，旧时间戳更新被拒绝且新标题保留。未证明同秒并发保护。清理失败数 0。未经过 OAuth、MCP 或 Plus。测试只返回阶段与状态，未向平台传输内容。

## B · 本地 HTTP 与隔离 PostgreSQL

[完整创作授权决策](ADR-M2-CREATION-CONSENT.md)。离线授权服务、Provider 和资源绑定 33 项通过。通过本机一次性 PostgreSQL 16.10 运行 tenant-provider-http.test.ts，限定 M1 explicit offline 和 M2 creator，2 项通过。增补独立 M2 creator replay 用例，另一次空库 1 项通过。两次清理均成功，使用 001–013 和 015，模拟邮件，合成站点同意证明，不跟随外部回调。

确认拒绝未勾选或拒绝同意的请求、跨租户替换、签名令牌中账号和资源绑定、五项权限换发前后一致、撤销后拒绝刷新及重放使轮换后的凭据失效。只读回归通过。权限配置与真实请求精确匹配，不能自行添加权限。TTL 为函数测试，未等待 30 或 90 天。首次 ESLint 发现测试非空断言，修正后受影响文件和类型检查通过。

本地授权测试不调用 WordPress，WordPress 测试不经过 OAuth。真实 Plus 跨到期编辑、真实站点写入授权撤销送达及写入拒绝仍未证实。

## C · 本地内容工具

首次本地开发检查在分类与标签阶段返回 stale_check_failed，后续媒体和 SEO 未运行。清理失败数 0。脚本将相同目标的幂等重试误作冲突。依据冻结连接器的 TaxonomyAssignmentService、MediaFeaturedService 和 SeoUpdateService，将相同目标无变化与不同目标旧状态冲突拆分为两条断言。未改连接器。

修正后的本地隔离检查通过，清理失败数 0。相同一篇草稿的分类、标签、特色图片及 Rank Math 1.0.278 标题、描述分别写入和回读成功。相同目标重试返回无变化，持旧状态改为不同目标得到相应冲突，最终保留原稿且未发布。无上传能力时拒绝设置特色图，测试用户按需增加上传和 Rank Math 本地能力，仍无发布能力。媒体使用 WordPress 内置 PNG 的临时副本。未验证 ChatGPT 实际创作图片提示词或用刷新后的令牌调用 WordPress。

## D · 现场验收待批准，NOT_RUN

建议仅现有 Site 2 使用独立测试用户、客户端和私有插件。先检查版本、现有分类、标签、媒体和本地能力，不具备条件则停下。只用完整创作授权创建一篇合成草稿，跨到期和新对话找回、改写、生成图片提示词并关联已有素材、保存 SEO。要求同一授权有凭据轮换、无换码、无需重连，站点回读一致。授权撤销后分开核对刷新、站点通知、写入拒绝和原双站只读可用性。按批准范围清理临时资源。
