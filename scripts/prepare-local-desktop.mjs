import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { OAUTH_CALLBACK_URL, readDesktopCallbackFile, validateDesktopCallbackUrl } from './prepare-codex-desktop-preflight.mjs';

// This profile is for the local issuer and a new, disposable CODEX_HOME only.
export function localDesktopProfile(callback) {
  if (callback === OAUTH_CALLBACK_URL) throw new Error('desktop_exact_callback_required');
  const uri = validateDesktopCallbackUrl(callback);
  return [
    'mcp_oauth_credentials_store = "file"',
    '[mcp_servers.wpauto_local_desktop]',
    'url = "https://wp.example.test/wp-json/wp-auto/mcp"',
    'oauth_resource = "https://wp.example.test/wp-json/wp-auto/mcp"',
    'scopes = ["mcp:read","offline_access"]',
    'oauth = { client_id = "wepuu-e2e-codex", callback_url = "' + uri + '" }',
    ''
  ].join('\n');
}

export async function prepareLocalDesktop(directory, callbackFile) {
  const profile = localDesktopProfile(await readDesktopCallbackFile(callbackFile));
  await mkdir(directory, { mode: 0o700 });
  await mkdir(path.join(directory, 'home'), { mode: 0o700 });
  await writeFile(path.join(directory, 'home', 'config.toml'), profile, { flag: 'wx', mode: 0o600 });
  // Leave a distinct, empty working folder so the Desktop task never opens its credential store.
  await mkdir(path.join(directory, 'WP-Test'), { mode: 0o700 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error();
    await prepareLocalDesktop(process.argv[2], process.argv[3]);
  } catch {
    console.error('Local Desktop preparation failed. Check the callback file and use a new directory.');
    process.exitCode = 1;
  }
}
