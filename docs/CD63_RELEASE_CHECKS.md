# CD63 release checks

The two platform images copy the platform UI package. Keep the font notices with
the original WOFF2 files, including in offline builds. Inter matches the
connector asset. DM Mono retains its own copyright. The repository uses the
unmodified SIL Open Font License 1.1 terms for both.

- [Inter upstream license](https://github.com/rsms/inter/blob/master/LICENSE.txt)
- [DM Mono upstream license](https://github.com/google/fonts/blob/main/ofl/dmmono/OFL.txt)

Run `node --test scripts/release-boundaries.test.mjs scripts/vps-operations-contract.test.mjs`
from the checkout root. Check the notices under
`/workspace/packages/platform-ui/assets/` in both built images. The runtime
asset allowlist, credentials, authorization behavior and database schema are
unchanged. No content or MCP data enters the platform through this packaging
change. Production rollout and the offline consent switch remain gated.

Local review of the packaging change passed all 8 tests in the two files above.
Hosted acceptance must be checked against the final commit.
