// Two loopback origins. No real pairing verifier, credentials or external navigation.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.M3_PLAYWRIGHT_CORE || 'playwright-core');
const hits = [];
let browser;
const site = createServer((req, res) => {
  if (req.method === 'POST') {
    res.writeHead(303, { Location: authOrigin + '/v1/pairing/start#payload=fixture' });
    res.end();
    return;
  }
  const extra = req.url === '/fixed' ? ' ' + authOrigin + '/v1/pairing/start' : '';
  res.writeHead(200, { 'Content-Type':'text/html',
    'Content-Security-Policy': "default-src 'none'; form-action 'self'" + extra + "; frame-ancestors 'none'" });
  res.end('<form method="post" action="/connect"><button>Connect M3</button></form>');
});
const auth = createServer((req,res) => { hits.push(req.url); res.end('paired'); });
async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
}
const authOrigin = await listen(auth);
const siteOrigin = await listen(site);
try {
  browser = await chromium.launch({headless:true, chromiumSandbox:true});
  for (const mode of ['original','fixed']) {
    const page = await browser.newPage();
    let blocked = false;
    page.on('console', m => { if (m.text().includes('form-action')) blocked = true; });
    await page.goto(siteOrigin + '/' + mode);
    await page.locator('button').click({timeout:5000});
    if (mode === 'fixed') await page.waitForURL(authOrigin + '/v1/pairing/start#payload=fixture',{timeout:5000});
    else await page.waitForTimeout(500);
    console.log(mode, 'blocked', blocked, 'requests', hits.length);
    assert.equal(blocked, mode === 'original');
    assert.deepEqual(hits, mode === 'original' ? [] : ['/v1/pairing/start']);
    await page.close();
  }
} finally {
  await browser?.close();
  site.close();
  auth.close();
}
