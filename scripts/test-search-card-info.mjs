// 検索の縦長カードで、タグロック数が投稿者名の隣に見えること。投稿者の行が無いカードは題名のすぐ下（日付の上）。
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
.thumb{width:240px;height:135px;background:#999}.foot{display:flex;flex-direction:column;gap:4px}.lc_2{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;height:40px}`;
const titles = {sm1:'短い題名', sm2:'二行になる長い題名'.repeat(6), sm3:'三つ目', sm4:'投稿者の行が無い'};
const card = id => `<div data-decoration-video-id="${id}" data-anchor-area="main"><div class="body">
<div class="pos_relative"><a data-anchor-area="main" href="/watch/${id}"><div class="pos_relative asp_16:9 thumb"></div></a></div>
<a data-anchor-area="main" class="lc_2" href="/watch/${id}">${titles[id]}</a>${id === 'sm4' ? '<div class="meta"><time datetime="2026-01-01">2026/1/1</time></div>'
  : `<div class="foot"><div class="meta"><time datetime="2026-01-01">2026/1/1</time></div><a class="owner" href="/user/1">${id === 'sm3' ? '長い投稿者名'.repeat(8) : '投稿者A'}</a></div>`}</div></div>`;
const xml = id => `<nicovideo_thumb_response status="ok"><thumb><video_id>${id}</video_id><title>t</title><description>d</description><view_counter>1</view_counter><comment_num>1</comment_num><mylist_counter>1</mylist_counter><length>1:00</length>${id === 'sm4' ? '' : `<user_id>1</user_id><user_nickname>${id === 'sm3' ? '長い投稿者名'.repeat(8) : '投稿者A'}</user_nickname>`}<tags>${id === 'sm3' ? '<tag>B</tag>' : '<tag lock="1">A</tag><tag>B</tag>'}</tags></thumb></nicovideo_thumb_response>`;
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
  await page.waitForFunction(() => document.querySelectorAll('.nrn-cb-info').length === 4, null, {timeout:10000});
  await page.waitForTimeout(500);
  const rows = await page.evaluate(() => [...document.querySelectorAll('[data-decoration-video-id]')].map(root => {
    const info = root.querySelector('.nrn-cb-info'), owner = root.querySelector('.owner'), title = root.querySelector('.lc_2');
    const i = info.getBoundingClientRect(), o = owner?.getBoundingClientRect();
    return owner ? [info.previousElementSibling === owner, i.left >= o.right && i.top < o.bottom && i.bottom > o.top,
      i.right <= root.querySelector('.body').getBoundingClientRect().right, info.textContent]
      : [info.previousElementSibling === title, i.top >= title.getBoundingClientRect().bottom, info.nextElementSibling?.classList[0], info.textContent];
  }));
  assert.deepEqual(rows, [[true, true, true, '1/2'], [true, true, true, '1/2'], [true, true, true, '0/1'], [true, true, 'meta', '1/2']]);
  // ボタンはサムネイルの外。リストは投稿者の行の右端、タイルは日付の行の右端。
  const spot = id => page.evaluate(id => {
    const root = document.querySelector(`[data-decoration-video-id="${id}"]`), line = root.querySelector('.nrn-cn-line');
    return [line?.querySelectorAll('button').length, line?.parentElement.className.split(' ')[0], Boolean(line?.closest('a, .thumb'))];
  }, id);
  const show = async (mode, parent) => {
    await page.evaluate(mode => { document.querySelector('[data-decoration-video-id="sm1"]').dataset.nrnResultLayout = mode; }, mode);
    await page.waitForFunction(parent => document.querySelector(`[data-decoration-video-id="sm1"] .${parent} > .nrn-cn-line`), parent, {timeout:5000});
    assert.deepEqual(await spot('sm1'), [2, parent, false]);
  };
  // タイルではボタンを重ねて出すので、下の投稿者の行は動かない（隣のカードと高さがそろう）。
  await show('list', 'foot');
  await show('tile', 'meta');
  // 日付の行と投稿者の行の間は、本家の指定（4px）のまま。
  assert.equal(await page.evaluate(() => {
    const foot = document.querySelector('[data-decoration-video-id="sm1"] .foot');
    return foot.querySelector('.owner').getBoundingClientRect().top - foot.querySelector('.meta').getBoundingClientRect().bottom;
  }), 4);
  await show('list', 'foot');
  assert.deepEqual(errors, []);
  console.log('Search card info PASS');
} finally { await browser.close(); }
