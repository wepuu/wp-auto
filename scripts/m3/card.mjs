// Offline widget transport simulation. All origins are intercepted, with no real accounts.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.M3_PLAYWRIGHT_CORE || 'playwright-core');
const asset = name => readFileSync(resolve(process.argv[2], 'src', name), 'utf8');
const base = 'https://site.example.test/m3/wp-admin/admin-post.php?action=wp_auto_connector_review&ref=';
const ref = '11111111-1111-4111-8111-111111111111';
const card = asset('review.html').replace('__BASE__', JSON.stringify(base));
const browser = await chromium.launch({chromiumSandbox:true});
try {
  const page = await browser.newPage({viewport:{width:375,height:790}});
  page.setDefaultTimeout(5000);
  let posts = 0, reads = 0, signedIn = false;
  await page.route('**/*', route => {
    const request = route.request();
    const url = request.url();
    const html = body => route.fulfill({contentType:'text/html; charset=utf-8',body});
    if (url === 'https://host.example.test/') return html(`<iframe style="width:340px;height:700px" src="https://widget.example.test/"></iframe>
      <script>addEventListener('message', e => {
        if(e.data.method==='ui/initialize')e.source.postMessage({jsonrpc:'2.0',id:1,result:{}},e.origin);
        if(e.data.method==='ui/notifications/initialized')e.source.postMessage({jsonrpc:'2.0',method:'ui/notifications/tool-result',params:{_meta:{ref:'${ref}'}}},e.origin);
      });</script>`);
    if (url === 'https://widget.example.test/') return html(card);
    if (url !== base + ref + '&embedded=1') return route.abort();
    if (request.method()==='POST') {
      posts++;
      return html('<h1>published</h1>');
    }
    reads++;
    if (!signedIn) return html(`<p id="message"></p><button id="session">Check</button>
      <script>document.requestStorageAccess=async()=>{throw Error()};${asset('review-session.js')}</script>`);
    return html('<form method="post"><button>Confirm</button></form>');
  });
  await page.goto('https://host.example.test/');
  const widget=page.frameLocator('iframe');
  const site=widget.frameLocator('#proof');
  await site.locator('#session').click();
  await site.locator('#message').filter({hasText:'WordPress'}).waitFor();
  assert.equal(await widget.locator('#open').getAttribute('href'),base+ref);
  assert.equal(posts,0);
  signedIn=true;
  await widget.locator('#reload').click();
  await site.locator('button').filter({hasText:'Confirm'}).click();
  await site.locator('h1').waitFor();
  await widget.locator('#reload').click();
  await site.locator('form').waitFor();
  assert.equal(posts,1);
  assert.equal(reads,3);
  console.log('card_fallback_same_ref_and_get_only_reload_ok');
} finally { await browser.close(); }
