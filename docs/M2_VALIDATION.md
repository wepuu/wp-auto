# M2 草稿验证记录

基线为平台 394830d，连接器仓库 eb37e7b，使用本地 build/p3a7-pairing-scope/wepuu-auto-connector 包。M1 独立域名与目录分发仍未确认。保留原有只读连接。M2 不授权发布。

## A · 本地 Docker

运行 python scripts/m2/local.py <连接器解包目录> <Rank Math 1.0.278 zip>。仅用内部网络和临时容器，WordPress 7.0.2、PHP 8.4、MariaDB 11.8.5，Rank Math 校验值来自连接器 PHASE_1_6_0_1_VALIDATION.md。

首次通过。贡献者直接调用 WordPress Abilities，建稿及相同请求重放只增加一篇，回读状态与标题成功。隔两秒编辑后，旧时间戳更新被拒绝且新标题保留。未证明同秒并发保护。清理失败数 0。未经过 OAuth、MCP 或 Plus。测试只返回阶段与状态，未向平台传输内容。
