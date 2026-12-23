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
  for(const mode of ['confirm','cancel','missing','expired','lost']){
    const page=await browser.newPage({viewport:{width:375,height:790}});
    page.setDefaultTimeout(4500);
    const calls=[];
    await page.exposeFunction('capture',(method,valid)=>calls.push({method,valid}));
    await page.route('**/*',route=>{
      const url=route.request().url();
      const html=body=>route.fulfill({contentType:'text/html; charset=utf-8',body});
      if(url==='https://widget.example.test/')return html(card);
      if(url!=='https://host.example.test/')return route.abort();
      return html(`<iframe style="width:340px;height:730px" src="https://widget.example.test/"></iframe>
      <script>
      const mode='${mode}',ref='${ref}',proof='Z'.repeat(48);
      const meta={ref,proof:mode==='missing'?null:proof,expires:Math.floor(Date.now()/1000)+(mode==='expired'?-2:100),
        operation:'schedule',when:'2031-01-01T12:00:00+08:00',before:{site:'https://site.example.test/m3',id:7,title:'Demo',modified:'2030-01-01',content:'<img src=x>',timezone:'Asia/Shanghai'}};
      addEventListener('message',e=>{
        const m=e.data, reply=data=>e.source.postMessage({jsonrpc:'2.0',...data},e.origin);
        if(m.method==='ui/initialize')reply({id:1,result:{}});
        if(m.method==='ui/notifications/initialized')reply({method:'ui/notifications/tool-result',params:{_meta:meta}});
        if(m.method==='tools/call'){
          const arg=m.params.arguments;
          capture(m.params.name,arg.ref===ref&&(mode==='cancel'?!arg.proof:arg.proof===proof));
          if(mode!=='lost')reply({id:m.id,result:{structuredContent:{ref,status:mode==='cancel'?'cancelled':'scheduled'}}});
        }
      });</script>`);
    });
    await page.goto('https://host.example.test/');
    const ui=page.frameLocator('iframe');
    await ui.locator('#open').waitFor();
    assert.equal(await ui.locator('#open').getAttribute('href'),base+ref);
    assert.equal(await ui.locator('iframe,input,img').count(),0);
    assert.equal(await ui.locator('body').textContent().then(s=>s.includes('Z'.repeat(48))),false);
    if(mode==='missing'||mode==='expired'){
      await ui.locator('#note').filter({hasText:mode==='missing'?'专页':'过期'}).waitFor();
      assert.equal(calls.length,0);
    }else{
      const action=mode==='cancel'?'cancel':'confirm';
      const button=ui.locator('#'+action);
      await button.evaluate(b=>b.click());
      assert.equal(calls.length,0);
      await button.click();
      await ui.locator('#note').filter({hasText:mode==='lost'?'等待':mode==='cancel'?'已取消':'已排期'}).waitFor();
      if(mode==='lost')await ui.locator('#note').filter({hasText:'勿重复'}).waitFor({timeout:18000});
      assert.equal(await button.isDisabled(),true);
      assert.deepEqual(calls,[{method:'wp-auto-publish-'+action,valid:true}]);
    }
    await page.close();
    console.log('card_'+mode+'_ok');
  }
} finally { await browser.close(); }
