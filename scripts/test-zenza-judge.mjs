// ZenzaWatchからの判定依頼（src/ng/zenza-judge.js）を、実ブラウザで dist を読み込んで確かめる。通信はすべて模擬。
// 実行: node scripts/build.mjs && node scripts/test-zenza-judge.mjs（NRN_PLAYWRIGHT で Playwright の場所を指定できる）
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.NRN_PLAYWRIGHT || 'playwright');
const source=readFileSync(new URL('../dist/nico-nico-ranking-ng.user.js',import.meta.url),'utf8');
const b=await chromium.launch(); const page=await b.newPage(); const errors=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',r=>r.request().url().startsWith('https://www.nicovideo.jp/')?r.fulfill({contentType:'text/html; charset=utf-8',body:'<html><head></head><body>watch</body></html>'}):r.abort());
await page.goto('https://www.nicovideo.jp/watch/sm1');
await page.evaluate(()=>{
 const rules=[{id:'r1',name:'lock+tag',enabled:true,expression:{kind:'group',op:'AND',not:false,children:[
  {kind:'condition',field:'lockedTagCount',operator:'gte',value:3,not:false},{kind:'condition',field:'tag',operator:'contains',value:'淫夢',not:false}]}}];
 const m=new Map([['ngTitles',JSON.stringify(['ホモと学ぶ'])],['ngTags',JSON.stringify(['BADTAG'])],['ngUserIds','[77]'],['ngMovies','["sm2"]'],['allowUserIds','[5]'],
  ['advancedNgRulesEnabled',true],['advancedNgRulesJson',JSON.stringify(rules)]]);
 window.__m=m; window.__req=[];
 window.GM_getValue=(k,d)=>m.has(k)?m.get(k):d; window.GM_setValue=(k,v)=>m.set(k,v); window.GM_openInTab=()=>{}; window.unsafeWindow=window;
 const tags={sm10:'BADtag x',sm11:'音楽',sm12:'淫夢',sm13:'淫夢',sm14:'淫夢 badtag'};
 window.GM_xmlhttpRequest=o=>{window.__req.push(o.url); setTimeout(()=>{
  if(o.url.includes('snapshot')){const p=new URL(o.url).searchParams; const data=[...p].filter(([k])=>k.startsWith('filters[contentId]')).map(([,id])=>id).filter(id=>tags[id]).map(id=>({contentId:id,tags:tags[id],userId:1}));
   o.onload({status:200,responseText:JSON.stringify({meta:{status:200},data})});return;}
  const id=o.url.split('/').pop();
  if(id==='sm16'||id.startsWith('sm9')){o.onload({status:503,statusText:'x',responseText:''});return;}
  const lock=id==='sm12'?3:1;
  const tg=['淫夢','a','b'].map((t,i)=>'<tag'+(i<lock?' lock="1"':'')+'>'+t+'</tag>').join('');
  o.onload({status:200,responseText:'<?xml version="1.0"?><nicovideo_thumb_response status="ok"><thumb><video_id>'+id+'</video_id><title>t</title><description>d</description><tags>'+tg+'</tags><user_id>'+(id==='sm15'?5:id==='sm700'?901:id==='sm701'?902:1)+'</user_id><user_nickname>n</user_nickname></thumb></nicovideo_thumb_response>'});
 },20); return {abort(){}};};
 window.__events=0; addEventListener('nrn-share-ng-updated',()=>window.__events++);
 window.__out=[]; for(const t of ['nrn-judge-result','nrn-judge-ready']) addEventListener(t,e=>window.__out.push([t,JSON.parse(e.detail)]));
});
await page.addScriptTag({content:source});
const base=[{id:'sm1',title:'ホモと学ぶ算数',userId:1},{id:'sm2',title:'a',userId:1},{id:'sm3',title:'a',userId:77},{id:'sm4',title:'ホモと学ぶ',userId:5},
 ...[10,11,12,13,14,15,16].map(n=>({id:'sm'+n,title:'a',userId:'1',registeredAt:'2019-12-31T15:00:00.000Z',viewCount:5}))];
const send=(requestId,items=base)=>page.evaluate(([requestId,items])=>dispatchEvent(new CustomEvent('nrn-judge-request',
 {detail:JSON.stringify({v:1,requestId,kind:'tag',query:'淫夢',items})})),[requestId,items]);
const answer=async requestId=>{
 await page.waitForFunction(id=>window.__out.some(([t,d])=>t==='nrn-judge-result'&&d.requestId===id&&d.done),requestId,{timeout:15000});
 return page.evaluate(id=>{
  const all=window.__out.filter(([t,d])=>t==='nrn-judge-result'&&d.requestId===id).map(([,d])=>d);
  const pick=k=>all.flatMap(d=>d[k]).sort(); const n=window.__req.length; window.__req=[];
  return {ng:pick('ng'),ok:pick('ok'),unknown:pick('unknown'),requests:n,error:all.at(-1).error,first:all[0]};
 },requestId);
};

assert.deepEqual(await page.evaluate(()=>window.__out),[['nrn-judge-ready',{v:1,enabled:true}]]);
assert.equal(await page.evaluate(()=>window.__req.length),0,'no requests before being asked');

await send('q1');
let r=await answer('q1');
assert.deepEqual(r.first,{v:1,requestId:'q1',ng:[],ok:[],unknown:[],done:false});
assert.deepEqual(r.ng,['sm1','sm10','sm12','sm14','sm2','sm3']);
assert.deepEqual(r.ok,['sm11','sm13','sm15','sm4']);
assert.deepEqual(r.unknown,['sm16']);
assert.equal(r.requests,5,'one tag batch, then details only where tags cannot decide');

// 2回目は記憶と控えで済み、新しく足したNG（別のタブの変更と同じ扱い）も効く
await page.waitForTimeout(2000);
assert.match(await page.evaluate(()=>window.__m.get('ngVerdictCache')),/"t:BADTAG":"sm10 sm14"/);
await page.evaluate(()=>window.__m.set('ngMovies','["sm2","sm11"]'));
await send('q2');
r=await answer('q2');
assert.deepEqual(r.ng,['sm1','sm10','sm11','sm12','sm14','sm2','sm3']);
assert.equal(r.requests,2);
await page.waitForTimeout(6000);
const shared=await page.evaluate(()=>JSON.parse(localStorage.getItem('nrnShare.ng.v1')).videoIds);
for(const id of ['sm1','sm10','sm12','sm14']) assert.ok(shared.includes(id),'shared '+id);
assert.ok(await page.evaluate(()=>window.__events)>0,'share notification');

// アクセス制限らしい失敗が続いたら打ち切る
const many=Array.from({length:40},(_,i)=>({id:'sm9'+i,title:'a',userId:1}));
await send('q3',many);
r=await answer('q3');
assert.equal(r.unknown.length,40);
assert.ok(r.requests<20,'stopped early: '+r.requests);

// 取り消した依頼は返事が止まり、次の依頼は進む
await page.evaluate(()=>window.__out=[]);
await send('q4',[{id:'sm500',title:'a',userId:1}]);
await page.evaluate(()=>dispatchEvent(new CustomEvent('nrn-judge-cancel',{detail:'{"v":1,"requestId":"q4"}'})));
await send('q5',[{id:'sm11',title:'a',userId:1}]);
assert.deepEqual((await answer('q5')).ng,['sm11']);
assert.equal(await page.evaluate(()=>window.__out.filter(([,d])=>d.requestId==='q4'&&d.done).length),0);

// 前の依頼が残っていても、次の依頼には最初の返事がすぐ届く
const early=await page.evaluate(()=>{const send=(requestId,id)=>dispatchEvent(new CustomEvent('nrn-judge-request',{detail:JSON.stringify({v:1,requestId,items:[{id,title:'a',userId:'1'}]})}));
 window.__out=[]; send('a1','sm600'); send('a2','sm601'); return window.__out.map(([,d])=>[d.requestId,d.done]);});
assert.deepEqual(early,[['a1',false],['a2',false]]);
await answer('a1'); await answer('a2');

// 投稿者のフォロワー数を使う組み合わせは、調べ終わってから決める
await page.evaluate(()=>{
 window.__m.set('advancedNgRulesJson',JSON.stringify([{id:'f',name:'few followers',enabled:true,expression:{kind:'condition',field:'followerCount',operator:'lte',value:10,not:false}}]));
 window.fetch=async url=>{await new Promise(r=>setTimeout(r,300));const few=String(url).includes('901');
  return new Response(JSON.stringify({meta:{status:200},data:{user:{followerCount:few?1:500,nickname:'n'}}}),{status:200});};
});
await send('f1',[{id:'sm700',title:'a',userId:'901'},{id:'sm701',title:'a',userId:'902'}]);
r=await answer('f1');
assert.deepEqual(r.ng,['sm700']);
assert.deepEqual(r.ok,['sm701']);

// 共有がOFFなら判定しない
await page.evaluate(()=>window.__m.set('zenzaShareEnabled',false));
await send('q6',[{id:'sm11',title:'a',userId:1}]);
r=await answer('q6');
assert.equal(r.error,'disabled');
assert.deepEqual(r.unknown,['sm11']);

assert.deepEqual(errors,[]);
await b.close();
console.log('zenza-judge browser test PASS');
