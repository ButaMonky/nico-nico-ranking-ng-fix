// スクリプトの起動が遅く、本体が server-response を消したあとでも、同じページを1回だけ
// 取り直して検索データを読めること。通信はすべて置き換える（データは架空）。
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {build, output} from './build.mjs';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.NRN_PLAYWRIGHT || 'playwright');
await build();
const source = await readFile(output, 'utf8');
const ids = Array.from({length:6}, (_, i) => 'sm' + (i + 1));
const items = ids.map(id => ({id, title:'架空の動画 ' + id, owner:{ownerType:'user', type:'user', visibility:'visible', id:'11', name:'投稿者A'}, count:{view:1, like:2, comment:3, mylist:4}, duration:60, registeredAt:'2026-01-01T00:00:00+09:00'}));
const meta = JSON.stringify({data:{response:{$getSearchVideoV2:{data:{items}}}}}).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const cards = ids.map(id => `<div data-decoration-video-id="${id}" data-anchor-area="main"><a data-anchor-area="main" href="/watch/${id}">架空の動画 ${id}</a></div>`).join('');
const html = `<!doctype html><meta charset="utf-8"><meta name="server-response" content="${meta}"><main aria-label="nicovideo-content"><section>${cards}</section></main>`;
const browser = await chromium.launch({headless:true, executablePath:process.env.NRN_BROWSER});
try {
  const page = await browser.newPage();
  const errors = [];
  let documents = 0;
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => { if (r.request().url().includes('/tag/')) documents++; return r.fulfill({contentType:'text/html; charset=utf-8', body:html}); });
  await page.addInitScript(() => {
    window.GM_getValue = (k, f) => f; window.GM_setValue = () => {}; window.GM_openInTab = () => {};
    window.GM_xmlhttpRequest = o => { setTimeout(() => o.onload?.({status:404, responseText:''}), 10); return {abort() {}}; };
  });
  await page.goto('http://nrn.test/tag/fixture?page=2');
  await page.evaluate(() => document.querySelector('meta[name="server-response"]').remove());
  await page.addScriptTag({content:source});
  await page.waitForFunction(() => document.querySelectorAll('.nrn-parsed').length === 6);
  await page.waitForTimeout(7000);   // 仕様変更の確認は6秒後
  assert.equal(documents, 2, 'the page is fetched again exactly once');
  assert.equal(await page.locator('#nrn-health-notice').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Late start page data PASS');
} finally { await browser.close(); }
