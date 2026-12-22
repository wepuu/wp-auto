# M2 草稿验证记录

基线为平台 394830d，连接器仓库 eb37e7b，使用本地 build/p3a7-pairing-scope/wepuu-auto-connector 包。M1 独立域名与目录分发仍未确认。保留原有只读连接。M2 不授权发布。

## A · 本地 Docker

运行 python scripts/m2/local.py <连接器解包目录> <Rank Math 1.0.278 zip>。仅用内部网络和临时容器，WordPress 7.0.2、PHP 8.4、MariaDB 11.8.5，Rank Math 校验值来自连接器 PHASE_1_6_0_1_VALIDATION.md。

首次通过。贡献者直接调用 WordPress Abilities，建稿及相同请求重放只增加一篇，回读状态与标题成功。隔两秒编辑后，旧时间戳更新被拒绝且新标题保留。未证明同秒并发保护。清理失败数 0。未经过 OAuth、MCP 或 Plus。测试只返回阶段与状态，未向平台传输内容。

## B · 本地 HTTP 与隔离 PostgreSQL

[完整创作授权决策](ADR-M2-CREATION-CONSENT.md)。离线授权服务、Provider 和资源绑定 33 项通过。通过本机一次性 PostgreSQL 16.10 运行 tenant-provider-http.test.ts，限定 M1 explicit offline 和 M2 creator，2 项通过。增补独立 M2 creator replay 用例，另一次空库 1 项通过。两次清理均成功，使用 001–013 和 015，模拟邮件，合成站点同意证明，不跟随外部回调。

确认拒绝未勾选或拒绝同意的请求、跨租户替换、签名令牌中账号和资源绑定、五项权限换发前后一致、撤销后拒绝刷新及重放使轮换后的凭据失效。只读回归通过。权限配置与真实请求精确匹配，不能自行添加权限。TTL 为函数测试，未等待 30 或 90 天。首次 ESLint 发现测试非空断言，修正后受影响文件和类型检查通过。

本地授权测试不调用 WordPress，WordPress 测试不经过 OAuth。真实 Plus 跨到期编辑、真实站点写入授权撤销送达及写入拒绝仍未证实。
