// 161.12: the next page's results and details are loaded ahead, within one SPA document.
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
  window.GM_setValue=()=>{};
  window.wire={pages:[],details:[]};
  window.GM_xmlhttpRequest=o=>{const id=String(o.url).split('/').pop();if(String(o.url).includes('/getthumbinfo/'))wire.details.push(id);const timer=setTimeout(()=>details[id]?o.onload?.({status:200,responseText:details[id]}):o.onerror?.({}),1);return {abort(){clearTimeout(timer);}};};
  window.fetch=async value=>{const u=new URL(value,location.href);wire.pages.push(Number(u.searchParams.get('page')||1));return new Response(pages[Number(u.searchParams.get('page')||1)],{status:200});};
 },{settings:{...data.settings,autoFillTargetCount:12,autoFillAdMode:'none'},details:Object.fromEntries(data.items.map(x=>[x.id,data.xml(x.id)])),pages:pageHtml});
 const ids=(from,to)=>data.items.slice(from-1,to).map(x=>x.id);
 html=pageHtml[1];
 await page.goto('http://nrn.test/tag/fixture?page=1');await page.addScriptTag({content:source});
 await page.waitForFunction(()=>window.countProbe?.().initialized&&!countProbe().fetching&&countProbe().total>=12,{},{timeout:20000});
 // Page 1 shows 1-12; page 2 will need 13-24, so pages 2 and 3 and their details come ahead.
 await page.waitForFunction(()=>['sm13','sm24'].every(id=>wire.details.includes(id)),{},{timeout:10000});
 await page.waitForTimeout(500);
 const wire=await page.evaluate(()=>({pages:[...wire.pages],details:[...wire.details]}));
 assert.deepEqual(wire.pages,[2,3],'only what the next page needs is fetched');
 assert.equal(new Set(wire.details).size,wire.details.length,'no detail is requested twice');
 assert.equal(await page.evaluate(()=>document.querySelectorAll('[data-decoration-video-id]').length>0&&[...document.querySelectorAll('[data-decoration-video-id]')].filter(e=>e.getClientRects().length).length),12,'prefetch adds no card here');
 // Move to page 2 the way the site does: same document, new cards.
 await page.evaluate(next=>{
  wire.pages.length=0;wire.details.length=0;
  history.pushState({},'','/tag/fixture?page=2');
  const doc=new DOMParser().parseFromString(next,'text/html');
  document.getElementById('cards').replaceWith(document.importNode(doc.getElementById('cards'),true));
 },pageHtml[2]);
 const visible=()=>[...document.querySelectorAll('[data-decoration-video-id]')].filter(e=>e.getClientRects().length).map(e=>e.dataset.decorationVideoId);
 await page.waitForFunction(last=>[...document.querySelectorAll('[data-decoration-video-id]')].some(e=>e.getClientRects().length&&e.dataset.decorationVideoId===last),data.items[23].id,{timeout:10000});
 await page.waitForTimeout(1500);
 assert.deepEqual(await page.evaluate(visible),ids(13,24),'page 2 continues after page 1');
 const after=await page.evaluate(()=>({pages:[...wire.pages],details:[...wire.details]}));
 assert.ok(!after.pages.includes(2)&&!after.pages.includes(3),'page 2 uses the results already loaded: '+after.pages);
 assert.deepEqual(after.details.filter(id=>ids(13,24).includes(id)),[],'page 2 details were already loaded');
 assert.deepEqual(errors,[]);
 console.log('Prefetch PASS: next page results and details are loaded ahead once; synthetic only.');
}finally{await browser.close();}
