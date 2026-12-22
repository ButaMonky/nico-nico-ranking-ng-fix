// ランキングのカード（通常・ニコニ広告）で、タグロック数の行と投稿者が文字の列の中に見えること。
// 本家の構造（文字の列の中の「折り返して隠す」列）を合成して確かめる。通信はすべて置き換える。
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {build, output} from './build.mjs';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.NRN_PLAYWRIGHT || 'playwright');
await build();
const source = await readFile(output, 'utf8');
const css = `body{margin:0;width:700px}.grid{display:grid;grid-template-columns:240px 1fr;gap:6px;margin-bottom:24px}
.thumb{width:240px;height:135px;background:#999}.body{display:flex;flex-direction:column;gap:8px;max-height:135px}
.inner{display:flex;flex-direction:column;flex-wrap:wrap;overflow:hidden;gap:2px}.inner>*{width:100%}.meta{display:flex;flex-direction:column;gap:4px}
a{display:block}p{margin:0}`;
const thumb = '<div class="thumb asp_16:9"></div>';
const normal = id => `<div class="grid" data-decoration-video-id="${id}" data-anchor-area="main">
<div class="pos_relative"><a data-anchor-area="main" href="/watch/${id}">${thumb}</a></div>
<div class="body"><div class="inner"><a data-anchor-area="main" href="/watch/${id}">動画の題名</a><div style="height:100px;flex:none">説明文</div></div>
<div class="meta"><div>再生 1</div></div></div></div>`;
const ad = id => `<div class="wrap"><a data-anchor-area="main" data-anchor-page="ranking_genre" data-anchor-detail="nicoad" href="/watch/${id}">
<div class="grid"><div class="pos_relative">${thumb}</div><div class="body"><div class="inner"><p>広告の題名</p><div style="height:100px;flex:none">提供：だれか</div></div>
<div class="meta"><div>ニコニ広告</div></div></div></div></a></div>`;
const xml = id => `<nicovideo_thumb_response status="ok"><thumb><video_id>${id}</video_id><title>t</title><description>d</description><genre>ゲーム</genre><view_counter>1</view_counter><comment_num>1</comment_num><mylist_counter>1</mylist_counter><length>1:00</length><user_id>1</user_id><user_nickname>投稿者A</user_nickname><tags><tag lock="1">A</tag><tag>B</tag></tags></thumb></nicovideo_thumb_response>`;
const browser = await chromium.launch({headless:true, executablePath:process.env.NRN_BROWSER});
try {
  const page = await browser.newPage({viewport:{width:900, height:800}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const html = `<!doctype html><meta charset="utf-8"><style>${css}</style><main aria-label="nicovideo-content"><section>${normal('sm1')}${ad('sm2')}${normal('sm3')}</section></main>`;
  await page.route('**/*', r => r.fulfill({contentType:'text/html; charset=utf-8', body:html}));
  await page.addInitScript(({sm1, sm2, sm3}) => {
    const settings = {ngLockedTagCountEnabled:true, ngLockedTagCountThreshold:11};
    window.GM_getValue = (k, f) => k in settings ? settings[k] : f;
    window.GM_setValue = () => {}; window.GM_openInTab = () => {};
    window.GM_xmlhttpRequest = o => {
      const id = String(o.url).match(/getthumbinfo\/(\w+)/)?.[1];
      setTimeout(() => o.onload?.({status:id ? 200 : 404, responseText:{sm1, sm2, sm3}[id] || ''}), 10);
      return {abort() {}};
    };
  }, {sm1:xml('sm1'), sm2:xml('sm2'), sm3:xml('sm3')});
  await page.goto('http://nrn.test/ranking/genre/fixture');
  await page.addScriptTag({content:source});
  await page.waitForFunction(() => document.querySelectorAll('.nrn-cb-info').length === 3, null, {timeout:10000});
  await page.waitForTimeout(500);
  const boxes = await page.evaluate(() => [...document.querySelectorAll('.grid')].map(grid => {
    const root = grid.closest('.wrap') || grid;
    const thumb = grid.querySelector('.thumb').getBoundingClientRect();
    return ['.nrn-cb-info', '.nrn-compact-owner'].flatMap(selector => [...root.querySelectorAll(selector)].map(el => {
      const r = el.getBoundingClientRect(), clip = el.closest('.inner');
      return {selector, beside:r.left >= thumb.right && r.top >= thumb.top && r.top < thumb.bottom,
        clipped:Boolean(clip) && r.left >= clip.getBoundingClientRect().right};
    }));
  }));
  for (const [i, list] of boxes.entries()) {
    assert.ok(list.some(x => x.selector === '.nrn-cb-info'), 'lock count row in card ' + i);
    for (const x of list) assert.deepEqual([x.beside, x.clipped], [true, false], `card ${i} ${x.selector}`);
  }
  // タグのボタン: 一覧から1回で NG／必ず表示を登録・解除できる
  const card = page.locator('[data-decoration-video-id="sm1"]');
  await card.hover();
  await card.locator('.nrn-cn-tagbtn').click();
  const allow = page.getByRole('button', {name:'投稿者Aを必ず表示'});
  await allow.click();
  await page.waitForFunction(() => document.querySelector('.nrn-cn-q.allow[aria-pressed="true"]'));
  if (process.env.NRN_SHOT) await page.screenshot({path:process.env.NRN_SHOT});
  await allow.click();
  await page.waitForFunction(() => !document.querySelector('.nrn-cn-q[aria-pressed="true"]'));
  await page.getByRole('button', {name:'BをNG'}).click();
  await page.waitForFunction(() => document.querySelector('[data-decoration-video-id="sm1"]').classList.contains('nrn-hide'));
  assert.equal(await page.locator('.nrn-cn-quick').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Ranking card info PASS');
} finally { await browser.close(); }
