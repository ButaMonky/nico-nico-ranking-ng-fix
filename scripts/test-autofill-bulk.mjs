// 161.20: with mostly-NG results, pages are read together and NG tags are dropped in bulk.
// Delays are assumed values (NRN_DELAYS), not measurements of the real site.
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
const delays=Object.assign({page:800,detail:600,snapshot:500},JSON.parse(process.env.NRN_DELAYS||'{}'));
const size=32,target=36,survive=Number(process.env.NRN_SURVIVE||10),pages=Math.ceil(target*survive/size)+8;
// 1 video in `survive` passes; the index equals the current tags (index lag is modelled by notIndexed).
const items=Array.from({length:size*pages},(_,i)=>({...data.items[0],id:'sm'+(i+1),title:'KEEP synthetic '+(i+1),owner:{type:'user',id:12,name:'Fixture owner'}}));
const tagsOf=n=>n%survive===0?['other']:['ngtag'];
const xml=n=>'<nicovideo_thumb_response status="ok"><thumb><video_id>sm'+n+'</video_id><title>KEEP synthetic '+n+'</title><description>d</description><user_id>12</user_id><user_nickname>Fixture owner</user_nickname><tags>'+tagsOf(n).map(t=>'<tag>'+t+'</tag>').join('')+'</tags></thumb></nicovideo_thumb_response>';
async function run(bulkSkip,{notIndexed=()=>false,refuse=false,api=false,apiOrder=x=>x}={}){
 const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage();
 let html='<!doctype html><html><body></body></html>';const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',r=>r.fulfill({contentType:r.request().resourceType()==='document'?'text/html':'image/svg+xml',body:r.request().resourceType()==='document'?html:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'}));
 await page.goto('http://nrn.test/tag/fixture');
 const pageHtml={};
 for(let n=1;n<=pages;n++)pageHtml[n]=await page.evaluate(({fixture,items,n,pages})=>{
  const parser=new DOMParser(),doc=parser.parseFromString('<!doctype html><html><head></head><body><main aria-label="nicovideo-content"><section><div id="results" class="cq-t_inline-size"><div id="cards" class="d_flex flex-d_column gap_x3"></div></div></section></main><nav data-scope="pagination"><a data-part="item" data-index="1" href="?page=1">1</a><a data-part="item" data-index="'+pages+'" href="?page='+pages+'">'+pages+'</a></nav></body></html>','text/html');
  const template=parser.parseFromString(fixture,'text/html').querySelector('[data-decoration-video-id]');
  for(const item of items){
   const node=parser.parseFromString(template.outerHTML.replaceAll(template.dataset.decorationVideoId,item.id),'text/html').body.firstElementChild;
   for(const a of node.querySelectorAll('a[href]')){
    if(a.getAttribute('href').startsWith('/watch/')&&!a.querySelector('img')){a.textContent=item.title;a.title=item.title;}
    if(a.href.includes('/user/')){a.href='https://www.nicovideo.jp/user/12';a.dataset.anchorHref=a.href;}
   }doc.getElementById('cards').append(node);
  }
  const meta=doc.createElement('meta');meta.name='server-response';meta.content=JSON.stringify({data:{response:{$getSearchVideoV2:{data:{items,totalCount:items.length*pages}}}}});doc.head.append(meta);
  return '<!doctype html>'+doc.documentElement.outerHTML;
 },{fixture,items:items.slice((n-1)*size,n*size),n,pages});
 await context.addInitScript(({settings,details,pages,tags,delays,refuse,apiItems})=>{
  window.wire={page:0,api:0,detail:0,snapshot:0};
  window.GM_getValue=(k,d)=>Object.hasOwn(settings,k)?(Array.isArray(settings[k])?JSON.stringify(settings[k]):settings[k]):d;
  window.GM_setValue=()=>{};
  window.GM_xmlhttpRequest=o=>{const u=new URL(o.url);let reply,wait;
   if(u.hostname==='snapshot.search.nicovideo.jp'){wire.snapshot++;wait=delays.snapshot;
    const ids=[...u.searchParams].filter(([k])=>k.startsWith('filters[contentId]')).map(([,v])=>v);
    reply=refuse?{status:429,responseText:''}:{status:200,responseText:JSON.stringify({meta:{status:200},data:ids.filter(id=>tags[id]).map(id=>({contentId:id,tags:tags[id]}))})};}
   else{wire.detail++;wait=delays.detail;const id=u.pathname.split('/').pop();reply=details[id]?{status:200,responseText:details[id]}:null;}
   const timer=setTimeout(()=>reply?o.onload?.(reply):o.onerror?.({}),wait);return {abort(){clearTimeout(timer);o.onabort?.();}};};
  window.fetch=async value=>{const u=new URL(value,location.href);
   if(u.hostname==='nvapi.nicovideo.jp'&&u.pathname==='/v2/search/video'){if(!apiItems)return new Response('',{status:404});wire.api++;await new Promise(r=>setTimeout(r,delays.page));
    const size=Number(u.searchParams.get('pageSize')),n=Number(u.searchParams.get('page'));return new Response(JSON.stringify({meta:{status:200},data:{items:apiItems.slice((n-1)*size,n*size),hasNext:n*size<apiItems.length}}),{status:200});}
   wire.page++;await new Promise(r=>setTimeout(r,delays.page));return new Response(pages[Number(u.searchParams.get('page')||1)],{status:200});};
 },{settings:{...data.settings,followerWarnEnabled:false,autoFillPrefetch:false,autoFillBulkSkip:bulkSkip,autoFillTargetCount:target,autoFillMaxExtraPages:0,autoFillAdMode:'none',sessionDetailCacheEnabled:false,thumbInfoConcurrency:12,ngTags:['ngtag'],ngTitles:[]},
  details:Object.fromEntries(items.map((x,i)=>[x.id,xml(i+1)])),pages:pageHtml,delays,refuse,apiItems:api?apiOrder(items):null,
  tags:Object.fromEntries(items.map((x,i)=>[x.id,notIndexed(i+1)?null:tagsOf(i+1).join(' ')]).filter(x=>x[1]))});
 html=pageHtml[1];
 const started=Date.now();
 await page.goto('http://nrn.test/tag/fixture');await page.addScriptTag({content:source});
 await page.waitForFunction(n=>window.countProbe?.().initialized&&!countProbe().fetching&&countProbe().total>=n,target,{timeout:120000});
 const ms=Date.now()-started;
 await page.waitForTimeout(500);
 const result=await page.evaluate(()=>({wire,shown:[...document.querySelectorAll('[data-decoration-video-id]')].filter(e=>e.getClientRects().length).map(e=>e.dataset.decorationVideoId)}));
 assert.deepEqual(errors,[]);await context.close();
 return {...result,ms};
}
try{
 const expected=items.filter((_,i)=>(i+1)%survive===0).slice(0,target).map(x=>x.id);
 const before=await run(false),after=await run(true);
 console.log('off',{seconds:before.ms/1000,...before.wire});
 console.log('on ',{seconds:after.ms/1000,...after.wire});
 const viaApi=await run(true,{api:true});
 console.log('api',{seconds:viaApi.ms/1000,...viaApi.wire});
 assert.deepEqual(viaApi.shown,expected,'search API pages give the same videos in the same order');
 assert.ok(viaApi.wire.page<=2,'one HTML page is read to check the order: '+viaApi.wire.page);
 const otherOrder=await run(true,{api:true,apiOrder:x=>[...x].reverse()});
 assert.deepEqual(otherOrder.shown,expected,'an API in another order is not used');
 assert.deepEqual(before.shown,expected);assert.deepEqual(after.shown,expected,'same videos, same order');
 assert.ok(after.wire.detail<before.wire.detail/2);
 const partial=await run(true,{notIndexed:n=>n<=64});
 assert.deepEqual(partial.shown,expected,'videos missing from the index are checked one by one');
 const refused=await run(true,{refuse:true});
 assert.deepEqual(refused.shown,expected,'a refused bulk lookup falls back');assert.equal(refused.wire.snapshot<=2,true,'and is not repeated: '+refused.wire.snapshot);
 console.log('Bulk PASS: same result with fewer requests; missing and refused index answers fall back; synthetic only.');
}finally{await browser.close();}
