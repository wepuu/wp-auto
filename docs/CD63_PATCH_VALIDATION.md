# CD63 patch candidate

Platform 0.5.1 and connector 0.1.1 share protocol version 1. The administrator
header, PHP constant, stable tag, changelog and offline API snapshot must agree.
No new tools, access scope, redirects or background connections are introduced.
Application Password access remains independent. MCP input and output stay
between the client and WordPress.

Local checks passed for the shared snapshot, PHP UI checks, 544 PHPUnit tests
(3894 assertions), lint, Composer strict validation and the locked package audit.
Verify the installed version and both admin languages after replacement. A
downgrade must preserve site state. Hosted results and final archive hashes
must be checked against the exact candidate commits.

No distribution, production migration or deployment is approved here.

## Platform preflight

The isolated guarded and ordinary multi-site suites passed, including the
stale-ledger rejection, duplicate-install rejection, independent CLI callback,
concurrent Grant update and revocation of a committed successor. The focused
release and rollback suite passed all 10 tests. Both dependency inventories
reported zero audit findings. Production activation is outside the test scope.
See [ADR-027](ADR-027-CD63-RELEASE-PREFLIGHT.md).
