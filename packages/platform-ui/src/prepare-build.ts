// The runtime image build context contains apps and packages only.
// A full checkout must validate its coordination snapshot before compiling.
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../../../', import.meta.url);
if (['wp-auto-shared', 'docs', '.git'].some(name => existsSync(new URL(name, root)))) {
  execFileSync(process.execPath, [fileURLToPath(new URL('wp-auto-shared/sync.mjs', root)), 'auto'], {
    stdio: 'inherit',
    windowsHide: true
  });
}
