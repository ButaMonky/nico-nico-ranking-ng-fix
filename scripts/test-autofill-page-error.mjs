// 161.33: when the site's error view replaces the list, refill and next-page check stop.
// The error markup follows the site's CommonErrorView (checked on the live site 2026-12-24).
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {build,root as wt,output} from './build.mjs';
await build();
const source=fs.readFileSync(output,'utf8').replace('model = createModel(config)','model = createModel(config); window.testPage=page')
 .replace('      model.diagnostics?.runtime(function() {','      window.countProbe=()=>({initialized,fetching,total:visibleTotalCount()});\n      model.diagnostics?.runtime(function() {');
const fixture=fs.readFileSync(path.join(wt,'tests/fixtures/layout-list.html'),'utf8');
const {makeScenario}=await import(pathToFileURL(path.join(wt,'scripts/lib/autofill-fixture.mjs')));
const data=makeScenario('none');
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.NRN_PLAYWRIGHT || 'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.NRN_BROWSER});
try{
 const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage();
 let html='<!doctype html><html><body></body></html>';const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',r=>r.fulfill({contentType:r.request().resourceType()==='document'?'text/html':'image/svg+xml',body:r.request().resourceType()==='document'?html:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'}));
 await page.goto('http://nrn.test/tag/fixture');
 const size=8;
 const pageItems=n=>data.items.slice((n-1)*size,n*size);
 const pageHtml={};
 for(let n=1;n<=9;n++)pageHtml[n]=await page.evaluate(({fixture,items,n})=>{
  const parser=new DOMParser(),doc=parser.parseFromString('<!doctype html><html><head></head><body><main aria-label="nicovideo-content"><section><div id="results" class="cq-t_inline-size"><div id="cards" class="d_flex flex-d_column gap_x3"></div></div></section></main><nav data-scope="pagination"><a data-part="item" data-index="1" href="?page=1">1</a><a data-part="item" data-index="9" href="?page=9">9</a></nav></body></html>','text/html');
  const template=parser.parseFromString(fixture,'text/html').querySelector('[data-decoration-video-id]');
  for(const item of items){
   const node=parser.parseFromString(template.outerHTML.replaceAll(template.dataset.decorationVideoId,item.id),'text/html').body.firstElementChild;
   for(const a of node.querySelectorAll('a[href]')){
    if(a.getAttribute('href').startsWith('/watch/')&&!a.querySelector('img')){a.textContent=item.title;a.title=item.title;}
    if(a.href.includes('/user/')){a.href='https://www.nicovideo.jp/user/12';a.dataset.anchorHref=a.href;}
   }doc.getElementById('cards').append(node);
  }
  const meta=doc.createElement('meta');meta.name='server-response';meta.content=JSON.stringify({data:{response:{$getSearchVideoV2:{data:{items,totalCount:items.length*9}}}}});doc.head.append(meta);
  return '<!doctype html>'+doc.documentElement.outerHTML;
 },{fixture,items:pageItems(n),n});
 await context.addInitScript(({settings,details,pages})=>{
  window.GM_getValue=(k,d)=>Object.hasOwn(settings,k)?(Array.isArray(settings[k])?JSON.stringify(settings[k]):settings[k]):d;
  window.GM_setValue=(k,v)=>{settings[k]=v;};
  window.wire={pages:[]};
  window.GM_xmlhttpRequest=o=>{const id=String(o.url).split('/').pop();const timer=setTimeout(()=>details[id]?o.onload?.({status:200,responseText:details[id]}):o.onerror?.({}),1);return {abort(){clearTimeout(timer);}};};
  // The next page answers only when the test says so.
  const gate=new Promise(resolve=>{window.release=resolve;});
  window.fetch=async value=>{const u=new URL(value,location.href);if(u.origin!==location.origin)return new Response('',{status:404});const n=Number(u.searchParams.get('page')||1);wire.pages.push(n);if(location.search.includes('hold'))await gate;return new Response(pages[n],{status:200});};
 },{settings:{...data.settings,autoFillTargetCount:12,autoFillAdMode:'none',statusPanelMode:'compact'},
  details:Object.fromEntries(data.items.map(x=>[x.id,data.xml(x.id)])),pages:pageHtml});
 const showError=()=>page.evaluate(()=>{
  document.querySelector('[aria-label="nicovideo-content"] > section').outerHTML=
   '<section><h1>エラーが発生しました</h1><pre>ご不便をおかけして申し訳ありません。</pre><a href="/video_top">トップに戻る</a></section>';
 });
 const state=()=>page.evaluate(()=>({cards:document.querySelectorAll('[data-decoration-video-id]').length,
  fallback:!!document.getElementById('nrn-autofill-container'),pages:[...wire.pages],
  stopped:document.body.textContent.includes('エラー画面のため補充を止めました')}));
 html=pageHtml[1];
 // 1: the error view appears while the next page is still loading for the refill.
 await page.goto('http://nrn.test/tag/fixture?page=1&hold');await page.addScriptTag({content:source});
 await page.waitForFunction(()=>wire.pages.length>0,{},{timeout:20000});
 await showError();
 await page.waitForTimeout(1200);
 await page.evaluate(()=>release());
 await page.waitForTimeout(1500);
 assert.deepEqual(await state(),{cards:0,fallback:false,pages:[2],stopped:true},'refill stops: nothing added under the error');
 // 2: the error view appears after the refill, before the next page is checked.
 await page.goto('http://nrn.test/tag/fixture?page=1');await page.addScriptTag({content:source});
 await page.waitForFunction(()=>window.countProbe?.().initialized&&!countProbe().fetching&&countProbe().total>=12,{},{timeout:20000});
 const before=(await state()).pages;
 await showError();
 await page.waitForTimeout(3000);
 const after=await state();
 assert.deepEqual([after.fallback,after.pages,after.stopped],[false,before,true],'the next page is not checked');
 assert.deepEqual(errors,[]);
 console.log('Page error PASS: refill and next-page check stop on the error view; synthetic only.');
}finally{await browser.close();}
