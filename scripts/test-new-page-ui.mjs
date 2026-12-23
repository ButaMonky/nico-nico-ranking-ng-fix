// 161: 新しい画面上の部品の回帰テスト（合成データ・オフライン）。
// ヘッダーの「NG ○件 ▾」メニュー、カードのNGボタン・メニュー・シート・取り消し、
// 理由の印・自演広告の印、画面ごとの設定、設定画面のホームと検索、右下の1行表示。
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {build,root as R,output} from './build.mjs';
import assert from 'node:assert/strict';
await build();
const {makeScenario}=await import('./lib/autofill-fixture.mjs');
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.NRN_PLAYWRIGHT);
const source=readFileSync(output,'utf8').replace('model = createModel(config)','model = createModel(config); window.__m=model');
const layout='tile';
const fixture=readFileSync(R+`/tests/fixtures/layout-${layout}.html`,'utf8');
const data=makeScenario('title30');
// 架空のタグ（ロックあり/なし）とタイトルで見た目を本物に近づける
const tagsFor=n=>['実況','ゲーム','RTA','解説','淫夢','先輩','本編改造','教育'].slice(0,3+n%5).map((t,i)=>`<tag${(i+n)%2?' lock="1"':''}>${t}</tag>`).join('');
const xml=id=>{const n=Number(id.slice(2)),it=data.items[n-1];return `<nicovideo_thumb_response status="ok"><thumb><video_id>${id}</video_id><title>${it.title}</title><description>説明文の例です。動画の説明がここに入ります。</description><user_id>${n%5===0?55:12}</user_id><user_nickname>${n%5===0?'自演する人':'投稿者A'}</user_nickname><genre>ゲーム</genre><view_counter>${n*31}</view_counter><comment_num>${n}</comment_num><mylist_counter>1</mylist_counter><length>1:0${n%9}</length><tags>${tagsFor(n)}</tags></thumb></nicovideo_thumb_response>`};
const settings={...data.settings,statusPanelMode:'compact',ngButtonHintShown:true,selfAdWarningEnabled:true,autoFillAdMode:'visible',hoverPreviewEnabled:false,autoFillTargetCount:12,
 ngLockedTagCountEnabled:false,ngTags:['RTA-never'],autoFillPagerMode:'compactSkip'};
const browser=await chromium.launch({headless:true,executablePath:process.env.NRN_BROWSER});
const ctx=await browser.newContext({viewport:{width:1400,height:1000},deviceScaleFactor:1});
const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
let initialHtml='';
await ctx.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:initialHtml||'<html><body></body></html>'}):r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#9aa6b2"/></svg>'}));
await page.goto('http://nrn.test/tag/fixture');
initialHtml=await page.evaluate(({fixture,items,html})=>{
 const parse=s=>new DOMParser().parseFromString(s,'text/html'),old=parse(fixture),doc=parse(html);
 const template=old.querySelector('[data-decoration-video-id]'),id0=template.dataset.decorationVideoId;
 const list=template.parentElement.cloneNode(false);
 for(const it of items){const node=parse(template.outerHTML.replaceAll(id0,it.id)).body.firstElementChild;
  for(const a of node.querySelectorAll('a[href]')){if(a.getAttribute('href').includes('/watch/')&&!a.querySelector('img')){a.textContent=it.title;}
   if(a.href.includes('/user/')){a.href='https://www.nicovideo.jp/user/12';const p=a.querySelector('p');if(p)p.textContent='投稿者A';}}
  list.append(node);}
 const main=doc.createElement('main');main.setAttribute('aria-label','nicovideo-content');
 const sec=doc.createElement('section');const res=doc.createElement('div');res.id='results';res.className='cq-t_inline-size';res.append(list);sec.append(res);main.append(sec);
 doc.body.prepend(main);
 const hdr=doc.createElement('header');hdr.innerHTML='<div style="height:56px;display:flex;align-items:center;gap:16px;padding:0 24px;border-bottom:1px solid #ddd"><b style="font-size:20px">ニコニコ動画（合成）</b><form role="search" style="display:flex"><input name="q" value="本編改造淫夢" style="width:420px;height:36px;border-radius:18px;border:0;background:#eee;padding:0 16px"></form></div>';
 doc.body.prepend(hdr);
 return '<!doctype html>'+doc.documentElement.outerHTML;
},{fixture,items:data.initial,html:data.html(1)});
await ctx.addInitScript(({settings,pages,details})=>{
 window.GM_getValue=(k,f)=>Object.hasOwn(settings,k)?(Array.isArray(settings[k])?JSON.stringify(settings[k]):settings[k]):f;
 window.GM_setValue=()=>{};window.GM_openInTab=()=>{};
 window.GM_xmlhttpRequest=o=>{const url=String(o.url);let body,status=200;
  if(url.includes('/getthumbinfo/'))body=details[url.split('/').pop()];
  else if(url.includes('/thanks')){const id=url.match(/video\/([^/]+)\//)[1];const n=Number(id.slice(2));body=JSON.stringify({data:{sponsors:n%5===0?[{userId:55,nickname:'自演する人'}]:[{userId:7,nickname:'他人'}]}});}
  else {status=404;body='';}
  setTimeout(()=>o.onload?.({status,responseText:body||''}),5);return {abort(){}};};
 window.fetch=(v,opt={})=>{const u=new URL(String(v),location.href);const n=Number(u.searchParams.get('page')||1);return Promise.resolve(new Response(pages[n]||pages.end,{status:200,headers:{'content-type':'text/html'}}));};
},{settings,pages:{...Object.fromEntries(Array.from({length:data.lastPage},(_,i)=>[i+1,data.html(i+1)])),end:data.html(data.lastPage+1)},details:Object.fromEntries(data.items.map(x=>[x.id,xml(x.id)]))});
await page.goto('http://nrn.test/tag/fixture');
await page.addScriptTag({content:source});
await page.waitForTimeout(4000);

const M=f=>page.evaluate(f);
// 161.29: 落ち着いた画面では、カードの1行情報を描き直し続けない（入力が重くなる原因だった）。
// この合成画面はサイトのCSSが無いので、投稿者の行と同じ箱に置けないカードになる。
const redraws=await page.evaluate(async()=>{const cfg=window.__m.config,mode=cfg.cardInfoMode.value;cfg.cardInfoMode.value='tags';await new Promise(r=>setTimeout(r,500));let n=0;const mo=new MutationObserver(l=>{for(const m of l)if(m.target.closest?.('.nrn-cb-info'))n++});
 mo.observe(document.body,{subtree:true,childList:true});await new Promise(r=>setTimeout(r,500));mo.disconnect();const info=document.querySelectorAll('.nrn-cb-info').length;cfg.cardInfoMode.value=mode;return {n,info}});
await page.waitForTimeout(300);
assert.ok(redraws.info>0,'cards have the info line');
assert.equal(redraws.n,0,'the info line is not redrawn while nothing changes');

// 設定バーは出ない。ヘッダーのボタンに件数。
assert.equal(await page.locator('#nrn-config-bar').count(),0,'settings bar is not shown');
const label=(await page.locator('#nrn-header-ng-menu').textContent()).replace(/\s+/g,'');
assert.match(label,/^NG\d+件$/,'header button shows the NG count');
// 理由の印は隠れているあいだは出ない
assert.equal(await page.locator('.nrn-cb-reason:visible').count(),0);
// 自演広告の印は1つ（ID一致＝high）
const selfad=page.locator('.nrn-cb-selfad').first();
assert.equal(await selfad.getAttribute('data-confidence'),'high');
assert.equal(await page.locator('.nrn-self-ad-inline-badge:visible, .nrn-self-ad-card-badge:visible').count(),0,'old 3-place badges are not shown');
// カードのNGボタン → メニュー
const card=page.locator('[data-decoration-video-id]:not(.nrn-hide)').nth(1);
await card.scrollIntoViewIfNeeded();await card.hover();
await card.locator('.nrn-cn-btn').click();
const items=(await page.locator('.nrn-ui-menuitem').allTextContents()).map(t=>t.trim());
for(const want of ['タグを選んでNG…','タイトルの言葉を選んでNG…','この動画だけNG','視聴済みにする','条件を組み合わせて作る…'])assert.ok(items.includes(want),want+' / '+items.join(','));
assert.ok(items.some(t=>/^投稿者「投稿者A」をNG…$/.test(t)));
// タグのシート: ロック時だけ → ngLockedTags に入り、取り消しで消える
await page.locator('.nrn-ui-menuitem',{hasText:'タグを選んでNG'}).click();
const lockRow=page.locator('.nrn-cn-tagrow',{has:page.locator('.nrn-cn-lockonly')}).last();
const lockTag=(await lockRow.locator('label span').first().textContent()).trim();
await lockRow.locator('.nrn-cn-lockonly').click();
assert.match(await page.locator('.nrn-ui-sheet-foot span').textContent(),/このページで \d+件(以上)? 隠れます/);
await page.locator('.nrn-ui-btn.primary').click();
await page.waitForFunction(t=>window.__m.config.ngLockedTags.array.includes(t.toUpperCase()),lockTag);
assert.match(await page.locator('.nrn-ui-toast').textContent(),/タグ（ロック時だけ）「.+」をNGにしました/);
const recentOne=await M(()=>JSON.parse(window.__m.config.recentNgJson.value).length);
assert.equal(recentOne,1,'recent NG recorded');
await page.locator('.nrn-ui-toast button',{hasText:'元に戻す'}).click();
await page.waitForFunction(t=>!window.__m.config.ngLockedTags.array.includes(t.toUpperCase()),lockTag);
// タイトルのシート: 言葉を押すと入力欄に入る
const c2=page.locator('[data-decoration-video-id]:not(.nrn-hide)').first();
await c2.hover();await c2.locator('.nrn-cn-btn').click();
await page.locator('.nrn-ui-menuitem',{hasText:'タイトルの言葉'}).click();
await page.locator('.nrn-cn-word').first().click();
const word=await page.locator('.nrn-cn-input').inputValue();
assert.ok(word.length>0);
await page.keyboard.press('Escape');
assert.equal(await page.locator('.nrn-ui-sheet').count(),0,'Esc closes the sheet');
// 投稿者のシート（IDでNG）
await c2.hover();await c2.locator('.nrn-cn-btn').click();
await page.locator('.nrn-ui-menuitem',{hasText:/^投稿者/}).click();
assert.equal(await page.locator('input[name=nrn-owner-mode][value=id]').isChecked(),true,'ID is the default');
await page.locator('input[name=nrn-owner-mode][value=name]').check();
assert.match(await page.locator('.nrn-ui-sheet-foot span').textContent(),/このページで \d+件/);
await page.locator('.nrn-ui-btn',{hasText:'キャンセル'}).click();
// N キーでNGメニュー
await c2.locator('a[href*="/watch/"]').first().focus();
await page.keyboard.press('n');
assert.ok(await page.locator('.nrn-ui-pop[role=menu]').count()>0,'N opens the NG menu');
await page.keyboard.press('Escape');
// 161.2: タグ未取得の動画は、メニューを開くと取得を頼み、届いたら選べるようになる
const c2Id=await c2.getAttribute('data-decoration-video-id');
await page.evaluate(id=>{const m=window.__m.movies.get(id);window.__asked=0;m.metadata.tags='unknown';m._thumbInfoDone=false;m.requestDetails=()=>{window.__asked++}},c2Id);
await c2.hover();await c2.locator('.nrn-cn-btn').click();
const tagItem=page.locator('.nrn-ui-menuitem',{hasText:'タグ'}).first();
assert.equal((await tagItem.textContent()).trim(),'タグを取得中…');
assert.equal(await tagItem.isDisabled(),true);
assert.equal(await M(()=>window.__asked),1,'opening the menu requests the tags');
await page.evaluate(id=>{const m=window.__m.movies.get(id);m.metadata.tags='known';m._thumbInfoDone=true;m.emit('metadataChanged')},c2Id);
assert.equal((await tagItem.textContent()).trim(),'タグを選んでNG…');
assert.equal(await tagItem.isDisabled(),false);
await page.keyboard.press('Escape');
// ヘッダーのメニュー: この分だけ見る → カードは戻さず、その理由の動画を軽い一覧で出す
await page.locator('#nrn-header-ng-menu').click();
const hiddenBefore=await page.locator('.nrn-hide').count();
await page.locator('.nrn-hm-row .nrn-ui-link',{hasText:'この分だけ見る'}).first().click();
await page.locator('.nrn-ol-grid .nrn-ol-video').first().waitFor();
assert.equal(await page.locator('.nrn-hide').count(),hiddenBefore,'the page cards stay hidden');
await page.keyboard.press('Escape');
await page.locator('#nrn-header-ng-menu').click();
assert.equal(await page.getByText('最近追加したNG').count(),0,'no recent list in the menu');
// 低い画面でもメニューは画面内に収まり、いちばん下の項目まで押せる
const size=page.viewportSize();
for(const height of [320,520]){
  await page.setViewportSize({width:size.width,height});
  // resize の通知は画面の大きさの変更より後に届くので、置き直されるのを待つ
  await page.waitForFunction(()=>document.querySelector('.nrn-ui-pop').getBoundingClientRect().bottom<=document.documentElement.clientHeight,{},{timeout:3000}).catch(()=>{});
  const box=await page.locator('.nrn-ui-pop').evaluate(el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:document.documentElement.clientHeight}});
  assert.ok(box.top>=0&&box.bottom<=box.height,'menu fits '+height+': '+JSON.stringify(box));
  await page.locator('.nrn-ui-menuitem',{hasText:'設定を開く'}).click({trial:true});
}
await page.setViewportSize(size);
// 広い画面では内訳と設定が横に並び、狭い画面では縦に並んで画面内に収まる
// NGが増えている間も、メニューの要素は作り直されず、押している途中で数が変わってもクリックできる
{
  const owners=page.getByRole('menuitem',{name:/NGされた投稿者を見る/});
  const node=await owners.elementHandle(),before=await owners.boundingBox(),head=await page.locator('.nrn-hm-head b').textContent();
  const id=await page.locator('[data-decoration-video-id]:not(.nrn-hide)').last().getAttribute('data-decoration-video-id');
  await page.mouse.move(before.x+before.width/2,before.y+before.height/2);await page.mouse.down();
  await page.evaluate(t=>window.__m.config.ngMovies.addAsync(t),id);
  await page.waitForFunction(t=>document.querySelector('.nrn-hm-head b').textContent!==t,head);
  assert.equal(await node.evaluate(el=>el.isConnected),true,'the button is not replaced');
  assert.deepEqual(await owners.boundingBox(),before,'the button does not move');
  await page.mouse.up();
  await page.locator('.nrn-ui-sheet').waitFor();
  await page.keyboard.press('Escape');
  await page.evaluate(t=>window.__m.config.ngMovies.removeAsync([t]),id);
  await page.locator('#nrn-header-ng-menu').click();
}
const cols=()=>page.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();return {page:r('.nrn-hm-page'),set:r('.nrn-hm-settings'),pop:r('.nrn-hm-pop'),width:document.documentElement.clientWidth}});
await page.setViewportSize({width:1200,height:670});
let c=await cols();assert.ok(c.set.left>=c.page.right-1,'two columns');assert.ok(c.pop.right<=c.width,'inside window');
await page.setViewportSize({width:500,height:670});
await page.waitForFunction(()=>document.querySelector('.nrn-hm-pop').getBoundingClientRect().right<=document.documentElement.clientWidth);
c=await cols();assert.ok(c.set.top>=c.page.bottom-1,'stacked when narrow');
await page.setViewportSize(size);
// この検索ではNGを使わない
await page.locator('.nrn-ui-switchrow',{hasText:'この検索ではNGを使わない'}).locator('input').click();
await page.waitForFunction(()=>document.querySelectorAll('.nrn-is-ng.nrn-hide').length===0);
assert.match((await page.locator('#nrn-header-ng-menu').textContent()),/NGを使っていません/);
await page.locator('.nrn-ui-switchrow',{hasText:'この検索ではNGを使わない'}).locator('input').click();
await page.waitForFunction(()=>document.querySelectorAll('.nrn-is-ng.nrn-hide').length>0);
await page.keyboard.press('Escape');
// 右下は1行
const status=await page.locator('#nrn-status-badge').textContent();
assert.ok(!status.includes('\n'),'status is one line: '+status);
// 設定画面: ホーム・画面ごとの設定・検索
await page.locator('#nrn-header-ng-menu').click();
await page.locator('.nrn-ui-menuitem',{hasText:'設定を開く'}).click();
const f=page.frameLocator('iframe').last();
await f.locator('.header').waitFor();
assert.deepEqual(await page.evaluate(()=>{const i=[...document.querySelectorAll('iframe')].pop();return [i.previousElementSibling.style.backdropFilter,getComputedStyle(i.contentDocument.querySelector('.header')).backdropFilter]}),['','none'],'the settings window does not blur the page (slow on a real page)');
await f.locator('.homeStat').first().waitFor();
assert.equal(await f.locator('.homeStat').count(),4);
await f.locator('.tabButton[data-tab=screens]').click();
await f.getByRole('switch',{name:'NG：ranking'}).click();
assert.equal(await M(()=>JSON.parse(window.__m.config.screenOverridesJson.value).ng.ranking),false);
await f.locator('#settingsSearch').fill('閲覧');
assert.equal(await f.locator('[data-keywords*="閲覧済み"]').first().isVisible(),true,'search finds the renamed visited row');
await f.locator('.tabButton[data-tab=display]').click();
await f.locator('#selfAdMode').selectOption('off');
assert.equal(await M(()=>window.__m.config.selfAdWarningEnabled.value),false,'selfAdMode drives the old switch');
await page.waitForFunction(()=>!document.querySelector('.nrn-cb-selfad'));
// 161.1: NG動画の隠し方
await f.locator('#settingsSearch').fill('');
await f.locator('#ngHideStyle').selectOption('faded');
await page.waitForFunction(()=>document.querySelectorAll('.nrn-is-ng.nrn-ng-faded').length>0&&!document.querySelector('.nrn-is-ng.nrn-hide'));
await f.locator('#ngHideStyle').selectOption('blur');
await page.waitForFunction(()=>document.querySelectorAll('.nrn-is-ng.nrn-ng-blur').length>0&&!document.querySelector('.nrn-ng-faded'));
await f.locator('#ngHideStyle').selectOption('hide');
await page.waitForFunction(()=>!document.querySelector('.nrn-ng-blur')&&document.querySelectorAll('.nrn-is-ng.nrn-hide').length>0);
// 161.1: 検索ごとの補充数
await f.locator('.tabButton[data-tab=screens]').click();
await f.getByRole('spinbutton',{name:'この検索で補充する数'}).fill('20');
await f.getByRole('spinbutton',{name:'この検索で補充する数'}).dispatchEvent('change');
assert.equal(await M(()=>JSON.parse(window.__m.config.searchOverridesJson.value)['tag:fixture']?.target),20);
await f.locator('#searchTargetHost button',{hasText:'外す'}).click();
assert.equal(await M(()=>window.__m.config.searchOverridesJson.value),'{}');
// 161.1: まるごと保存・復元
await f.locator('.tabButton[data-tab=data]').click();
assert.equal(await f.locator('#backupHost button',{hasText:'ファイルに書き出す'}).count(),1);
assert.equal(await f.locator('#backupHost button',{hasText:'すべて初期設定に戻す'}).count(),1);
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
// 161.1: 理由の印から「この投稿者は必ず表示」→ 緑の印、元に戻す
await M(()=>{window.__m.config.ngMovieVisible.value=true});
const ngCard=page.locator('.nrn-is-ng:not(.nrn-hide)').first();
await ngCard.waitFor();
const ngId=await ngCard.getAttribute('data-decoration-video-id');
const ownerNg=await page.evaluate(id=>{const m=window.__m.movies.get(id);return Boolean(m.contributor&&m.contributor.type!=='unknown')},ngId);
assert.ok(ownerNg,'the NG card has a known owner');
if(ownerNg){
 await ngCard.scrollIntoViewIfNeeded();
 await ngCard.locator('.nrn-cb-reason').click();
 await page.locator('.nrn-ui-menuitem',{hasText:'は必ず表示'}).click();
 await page.waitForFunction(id=>!window.__m.movies.get(id).ng&&window.__m.movies.get(id).ngSuppressed==='allow',ngId);
 await page.waitForFunction(id=>document.querySelector(`[data-decoration-video-id="${id}"] .nrn-cb-allow`),ngId);
 await page.locator('.nrn-ui-toast button',{hasText:'元に戻す'}).click();
 await page.waitForFunction(()=>!window.__m.config.allowUserIds.array.length); // この試験の GM_setValue は保存しないため、動画の再判定までは見ない
}
await M(()=>{window.__m.config.ngMovieVisible.value=false});
assert.deepEqual(errors,[]);
console.log('New page UI PASS: header NG menu (count, peek, per-search off), card NG button/menu/N key, tag/title/owner sheets, undo toast, recent NG, reason/self-ad marks, one-line status, settings home/screens/search; 161.1 hide styles, per-search target, backup page, allow from reason. Offline only.');
await browser.close();
