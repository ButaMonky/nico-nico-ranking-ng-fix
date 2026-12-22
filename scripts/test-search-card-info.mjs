// 検索の縦長カードで、タグロック数の行が題名の行数に関係なく題名のすぐ下（日付の上）に見えること。
// 本家の構造（サムネイル・2行で切る題名のリンク・日付・投稿者）を合成して確かめる。通信はすべて置き換える。
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {build, output} from './build.mjs';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.NRN_PLAYWRIGHT || 'playwright');
await build();
const source = await readFile(output, 'utf8');
const css = `body{margin:0;width:500px;font:14px/20px sans-serif}.body{display:flex;flex-direction:column;width:240px}
.thumb{width:240px;height:135px;background:#999}.lc_2{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;height:40px}`;
const titles = {sm1:'短い題名', sm2:'二行になる長い題名'.repeat(6), sm3:'三つ目'};
const card = id => `<div data-decoration-video-id="${id}" data-anchor-area="main"><div class="body">
<div class="pos_relative"><a data-anchor-area="main" href="/watch/${id}"><div class="pos_relative asp_16:9 thumb"></div></a></div>
<a data-anchor-area="main" class="lc_2" href="/watch/${id}">${titles[id]}</a><div class="meta"><time>2026/1/1</time></div>
<a class="owner" href="/user/1">投稿者A</a></div></div>`;
const xml = id => `<nicovideo_thumb_response status="ok"><thumb><video_id>${id}</video_id><title>t</title><description>d</description><view_counter>1</view_counter><comment_num>1</comment_num><mylist_counter>1</mylist_counter><length>1:00</length><user_id>1</user_id><user_nickname>投稿者A</user_nickname><tags>${id === 'sm3' ? '<tag>B</tag>' : '<tag lock="1">A</tag><tag>B</tag>'}</tags></thumb></nicovideo_thumb_response>`;
const browser = await chromium.launch({headless:true, executablePath:process.env.NRN_BROWSER});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const html = `<!doctype html><meta charset="utf-8"><style>${css}</style><main aria-label="nicovideo-content"><section>${Object.keys(titles).map(card).join('')}</section></main>`;
  await page.route('**/*', r => r.fulfill({contentType:'text/html; charset=utf-8', body:html}));
  await page.addInitScript(xmls => {
    const settings = {ngLockedTagCountEnabled:true, ngLockedTagCountThreshold:11};
    window.GM_getValue = (k, f) => k in settings ? settings[k] : f;
    window.GM_setValue = () => {}; window.GM_openInTab = () => {};
    window.GM_xmlhttpRequest = o => {
      const id = String(o.url).match(/getthumbinfo\/(\w+)/)?.[1];
      setTimeout(() => o.onload?.({status:id ? 200 : 404, responseText:xmls[id] || ''}), 10);
      return {abort() {}};
    };
  }, Object.fromEntries(Object.keys(titles).map(id => [id, xml(id)])));
  await page.goto('http://nrn.test/tag/fixture');
  await page.addScriptTag({content:source});
  const rows = () => page.evaluate(() => [...document.querySelectorAll('[data-decoration-video-id]')].map(root => {
    const info = root.querySelector('.nrn-cb-info'), title = root.querySelector('.lc_2');
    return info && [info.previousElementSibling === title, info.getBoundingClientRect().top >= title.getBoundingClientRect().bottom,
      info.nextElementSibling?.className, info.textContent];
  }));
  await page.waitForFunction(() => document.querySelectorAll('.nrn-cb-info').length === 3, null, {timeout:10000});
  await page.waitForTimeout(500);
  assert.deepEqual(await rows(), [[true, true, 'meta', '1/2'], [true, true, 'meta', '1/2'], [true, true, 'meta', '0/1']]);
  assert.deepEqual(errors, []);
  console.log('Search card info PASS');
} finally { await browser.close(); }
