// NGされた投稿者の一覧: 投稿者ごとにまとまり、フォロワーが多い順に並び、その場で「必ず表示」と
// その取り消しができること。通信はすべて置き換える（人物と数値は架空）。
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {build, output} from './build.mjs';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.NRN_PLAYWRIGHT || 'playwright');
await build();
const source = await readFile(output, 'utf8');
const videos = {sm1:['11', '投稿者A'], sm2:['22', '投稿者B'], sm3:['11', '投稿者A'], sm4:['33', '']};   // 33 は退会して名前も無い。名前は広告情報にだけ残る
const card = id => `<div data-decoration-video-id="${id}" data-anchor-area="main"><a data-anchor-area="main" href="/watch/${id}">NG対象の動画 ${id}</a>${['sm1', 'sm3'].includes(id) ? '' : '<p class="ff_metaNumber"><span>9.8万</span></p>'}</div>`;
const xml = id => `<nicovideo_thumb_response status="ok"><thumb><video_id>${id}</video_id><title>NG対象の動画 ${id}</title><description>d</description><view_counter>1</view_counter><comment_num>1</comment_num><mylist_counter>1</mylist_counter><length>1:00</length><user_id>${videos[id][0]}</user_id>${videos[id][1] ? `<user_nickname>${videos[id][1]}</user_nickname>` : ''}<tags><tag>A</tag></tags></thumb></nicovideo_thumb_response>`;
const followers = {11:5, 22:12345};   // 33 は退会（404）
const browser = await chromium.launch({headless:true, executablePath:process.env.NRN_BROWSER});
try {
  const page = await browser.newPage({viewport:{width:1000, height:700}});
  const errors = [], asked = [], named = [];
  page.on('pageerror', e => errors.push(e.message));
  const html = `<!doctype html><meta charset="utf-8"><header><form role="search"><input type="search"></form></header><main aria-label="nicovideo-content"><section>${Object.keys(videos).map(card).join('')}</section></main>`;
  await page.route('**/*', r => r.fulfill({contentType:'text/html; charset=utf-8', body:html}));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+3MxZ5wAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://secure-dcdn.cdn.nimg.jp/**', r => r.fulfill({contentType:'image/png', body:png}));
  await page.route('https://nvapi.nicovideo.jp/v1/users/*', r => {
    const id = r.request().url().split('/').pop();
    asked.push(id);
    const headers = {'access-control-allow-origin':'*', 'access-control-allow-headers':'x-frontend-id,x-frontend-version'};
    if (r.request().method() === 'OPTIONS') return r.fulfill({status:204, headers});
    if (!(id in followers)) return r.fulfill({status:404, headers, body:'{}'});
    return r.fulfill({headers, contentType:'application/json', body:JSON.stringify({data:{user:{followerCount:followers[id], nickname:'n' + id, icons:{small:'https://secure-dcdn.cdn.nimg.jp/fixture/' + id + '.png'}}}})});
  });
  // カードに数字が無い動画。sm1 は Snapshot にあり、sm3 は新しくて無いので1本ずつ取る
  const bulk = [], singles = [];
  await page.route('https://nvapi.nicovideo.jp/v1/videos?*', r => {
    const id = new URL(r.request().url()).searchParams.get('watchIds');
    const headers = {'access-control-allow-origin':'*', 'access-control-allow-headers':'x-frontend-id,x-frontend-version'};
    if (r.request().method() === 'OPTIONS') return r.fulfill({status:204, headers});
    singles.push(id);
    return r.fulfill({headers, contentType:'application/json', body:JSON.stringify({data:{items:[{watchId:id, video:{duration:60, count:{view:500, comment:6, like:7}}}]}})});
  });
  await page.exposeFunction('nrnBulk', url => {
    const ids = [...new URL(url).searchParams].filter(([k]) => k.startsWith('filters[contentId]')).map(([, v]) => v);
    bulk.push(ids);
    return JSON.stringify({data:ids.filter(id => id !== 'sm3').map(id => ({contentId:id, viewCounter:41, commentCounter:2, likeCounter:3, lengthSeconds:230}))});
  });
  await page.route('https://api.nicoad.nicovideo.jp/v1/contents/video/*', r => {
    const id = r.request().url().split('/').pop();
    named.push(id);
    // カード側の名前の補完には記録なしと答え、一覧が自分で取り直すことを確かめる
    if (named.length === 1) return r.fulfill({status:404, headers:{'access-control-allow-origin':'*'}, body:'{}'});
    return r.fulfill({headers:{'access-control-allow-origin':'*'}, contentType:'application/json',
      body:JSON.stringify({meta:{status:200}, data:{id, ownerId:Number(videos[id][0]), ownerName:'投稿者C'}})});
  });
  await page.addInitScript(xmls => {
    const settings = {ngTitles:'["NG対象"]'};
    // 再読み込みをまたいで残るように sessionStorage に置く
    const saved = JSON.parse(sessionStorage.getItem('gm') || '{}');
    window.GM_getValue = (k, f) => k in saved ? saved[k] : k in settings ? settings[k] : f;
    window.GM_setValue = (k, v) => { saved[k] = v; sessionStorage.setItem('gm', JSON.stringify(saved)); }; window.GM_openInTab = () => {};
    window.GM_xmlhttpRequest = o => {
      if (String(o.url).startsWith('https://snapshot.search.nicovideo.jp/') && String(o.url).includes('viewCounter')) {
        window.nrnBulk(o.url).then(responseText => o.onload({status:200, responseText}));
        return {abort() {}};
      }
      const id = String(o.url).match(/getthumbinfo\/(\w+)/)?.[1];
      setTimeout(() => o.onload?.({status:id ? 200 : 404, responseText:xmls[id] || ''}), 10);
      return {abort() {}};
    };
  }, Object.fromEntries(Object.keys(videos).map(id => [id, xml(id)])));
  await page.goto('http://nrn.test/ranking/genre/fixture');
  await page.addScriptTag({content:source});
  await page.waitForFunction(() => document.querySelectorAll('[data-decoration-video-id].nrn-hide').length === 4, null, {timeout:10000});
  await page.waitForTimeout(500);
  // 開かなくても、フォロワーが多い投稿者を隠していれば警告する
  await page.waitForFunction(() => document.querySelector('.nrn-hm-warnmark')?.textContent.includes('1'));
  assert.deepEqual([...asked].sort(), ['11', '22', '33']);
  await page.getByRole('button', {name:'確認する'}).waitFor();
  await page.locator('#nrn-header-ng-menu').click();
  await page.getByRole('menuitem', {name:/NGされた投稿者を見る/}).click();
  await page.waitForFunction(() => document.querySelectorAll('.nrn-ol-followers')[0]?.textContent.includes('12,345'));
  await page.waitForFunction(() => [...document.querySelectorAll('.nrn-ol-name')].at(-1)?.textContent === '投稿者C');
  assert.deepEqual(named, ['sm4', 'sm4']);
  // 数字の無い動画はまとめて聞き、無かった分だけ1本ずつ。分かった数字で再生数の多い順に並ぶ
  await page.waitForFunction(() => document.querySelectorAll('.nrn-ol-stats [aria-label^="いいね"]').length === 4);
  assert.deepEqual(bulk.flat().sort(), ['sm1', 'sm2', 'sm3', 'sm4']);
  assert.deepEqual(singles, ['sm3']);
  const rowA = page.locator('.nrn-ol-row', {hasText:'投稿者A'});
  assert.deepEqual(await rowA.locator('.nrn-ol-video').evaluateAll(a => a.map(x => x.href.split('/').pop())), ['sm3', 'sm1']);
  const names = await page.locator('.nrn-ol-name').allTextContents();
  assert.deepEqual(names, ['投稿者B', '投稿者A', '投稿者C']);
  assert.equal(await page.getByRole('button', {name:/並べ替え/}).count(), 0);
  // 名前の横にアイコン（APIのもの、無ければIDから作るCDNの画像）
  await page.waitForFunction(() => [...document.querySelectorAll('.nrn-ol-icon')].every(i => i.dataset.nrnIconState === 'loaded'));
  const icons = await page.locator('.nrn-ol-icon').evaluateAll(list => list.map(i => i.src));
  assert.deepEqual(icons.map(src => src.split('/').pop()), ['22.png', '11.png', '33.jpg']);
  const rows = await page.locator('.nrn-ol-row').allTextContents();
  assert.match(rows[1], /2本を非表示・タイトル「NG対象」/);
  assert.match(rows[2], /退会など/);
  // 隠した動画は投稿者ごとに3本まで、手元の数字つきで出る
  assert.equal(await page.locator('.nrn-ol-row').nth(1).locator('.nrn-ol-video').count(), 2);
  assert.equal(await page.locator('.nrn-ol-row').nth(0).locator('.nrn-ol-stats [title="再生"]').first().textContent(), '98,000');   // カードの数字が優先
  if (process.env.NRN_SHOT) await page.screenshot({path:process.env.NRN_SHOT});
  await page.getByRole('button', {name:'投稿者Aを必ず表示'}).click();
  await page.waitForFunction(() => !document.querySelector('[data-decoration-video-id="sm1"]').classList.contains('nrn-hide')
    && !document.querySelector('[data-decoration-video-id="sm3"]').classList.contains('nrn-hide'));
  assert.equal(await page.locator('.nrn-ol-row.allowed').count(), 1);
  await page.getByRole('button', {name:'投稿者Aの必ず表示を戻す'}).click();
  await page.waitForFunction(() => document.querySelector('[data-decoration-video-id="sm1"]').classList.contains('nrn-hide'));
  // 人数の境目は自由に変えられる（超えたときだけ警告）
  const limit = page.getByRole('spinbutton', {name:'警告するフォロワー数'});
  assert.equal(await limit.inputValue(), '10');
  assert.equal(await page.locator('.nrn-ol-row.warn').count(), 1);
  await limit.fill('4'); await limit.press('Tab');
  await page.waitForFunction(() => document.querySelector('.nrn-hm-warnmark')?.textContent.includes('2'));
  assert.equal(await page.locator('.nrn-ol-row.warn').count(), 2);
  await limit.fill('12345'); await limit.press('Tab');
  await page.waitForFunction(() => !document.querySelector('.nrn-hm-warnmark'));
  // 「今後は表示しない」は警告だけを消す。「ユーザーIDをNG」はIDを登録し、警告もしない。どちらも取り消せる。
  await limit.fill('10'); await limit.press('Tab');
  const warned = () => page.waitForFunction(() => document.querySelector('.nrn-hm-warnmark') && document.querySelector('.nrn-ol-row.warn'));
  const quiet = () => page.waitForFunction(() => !document.querySelector('.nrn-hm-warnmark') && !document.querySelector('.nrn-ol-row.warn'));
  await warned();
  const press = name => page.getByRole('button', {name}).click();
  await press('投稿者Bのユーザー IDをNG'.replace(' ', ''));
  await quiet();
  assert.match(await page.evaluate(() => sessionStorage.getItem('gm')), /ngUserIds[^\]]*22/);
  // 押した行は閉じるまで残り、「必ず表示」は出ない
  assert.equal(await page.locator('.nrn-ol-row:visible').count(), 3);
  assert.equal(await page.getByRole('button', {name:'投稿者Bを必ず表示'}).count(), 0);
  // 開き直すと IDでNGした相手は出ない。チェックを入れると一番下に出る
  await page.keyboard.press('Escape');
  const reopen = async () => {
    await page.locator('#nrn-header-ng-menu').click();
    await page.getByRole('menuitem', {name:/NGされた投稿者を見る/}).click();
  };
  await reopen();
  const visible = () => page.locator('.nrn-ol-row:visible .nrn-ol-name').allTextContents();
  assert.deepEqual(await visible(), ['投稿者A', '投稿者C']);
  assert.match(await page.locator('.nrn-ol .nrn-ui-sheet-sub').textContent(), /IDでNGした1人は表示していません/);
  await page.getByLabel('IDでNGした投稿者も表示').check();
  await page.waitForFunction(() => [...document.querySelectorAll('.nrn-ol-row:not([hidden]) .nrn-ol-name')].at(-1).textContent === '投稿者B');
  assert.equal(await page.getByRole('button', {name:'投稿者Bを必ず表示'}).count(), 0);
  await press('投稿者BのIDのNGを取り消す');
  await warned();
  await page.getByLabel('IDでNGした投稿者も表示').uncheck();
  await press('投稿者Bの警告を今後は表示しない');
  await quiet();
  assert.equal(await page.locator('[data-decoration-video-id="sm2"].nrn-hide').count(), 1, 'the NG itself stays');
  assert.doesNotMatch(await page.evaluate(() => sessionStorage.getItem('gm')), /ngUserIds[^\]]*22/);
  await press('投稿者Bの警告を戻す');
  await warned();
  await press('投稿者Bの警告を今後は表示しない');
  await quiet();
  // 開き直しても取り直さない
  await page.waitForTimeout(1200);
  assert.match(await page.evaluate(() => JSON.parse(sessionStorage.getItem('gm')).followerCache), /"33":\[null,"投稿者C","",[0-9]+,1\]/);
  const count = asked.length;
  await page.keyboard.press('Escape');
  await page.locator('#nrn-header-ng-menu').click();
  await page.getByRole('menuitem', {name:/NGされた投稿者を見る/}).click();
  await page.waitForTimeout(300);
  assert.equal(asked.length, count);
  // ページを読み直しても、1日は保存した結果を使う
  await page.waitForTimeout(1500);
  await page.reload();
  await page.addScriptTag({content:source});
  await page.waitForFunction(() => document.querySelectorAll('[data-decoration-video-id].nrn-hide').length === 4, null, {timeout:10000});
  await page.locator('#nrn-header-ng-menu').click();
  await page.getByRole('menuitem', {name:/NGされた投稿者を見る/}).click();
  await page.waitForFunction(() => document.querySelector('.nrn-ol-followers')?.textContent.includes('12,345'));
  assert.deepEqual(await page.locator('.nrn-ol-name').allTextContents(), ['投稿者B', '投稿者A', '投稿者C']);
  assert.equal(await page.locator('.nrn-ol-confirmed:visible').count(), 1);
  assert.equal(await page.locator('.nrn-hm-warnmark').count(), 0, 'the choice survives a reload');
  assert.equal(asked.length, count);
  assert.deepEqual(errors, []);
  console.log('NG owner list PASS');
} finally { await browser.close(); }
