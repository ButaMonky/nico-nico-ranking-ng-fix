// 161.42: ページ移動の前後で、隠すはずの動画が一度も描画されないことを毎フレーム確かめる。
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {build, output} from './build.mjs';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.NRN_PLAYWRIGHT || 'playwright');
await build();
const source = await readFile(output, 'utf8');
const fixture = await readFile(new URL('../tests/fixtures/layout-list.html', import.meta.url), 'utf8');
const browser = await chromium.launch({headless:true, executablePath:process.env.NRN_BROWSER});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.fulfill(route.request().resourceType() === 'document'
    ? {contentType:'text/html; charset=utf-8', body:'<!doctype html><html><head></head><body></body></html>'}
    : {contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
  await page.goto('http://nrn.test/tag/x');
  const html = await page.evaluate(fixture => {
    const template = new DOMParser().parseFromString(fixture, 'text/html').querySelector('[data-decoration-video-id]');
    window.cardsHtml = ids => ids.map(id => template.outerHTML.replaceAll(template.dataset.decorationVideoId, id)).join('');
    return '<main aria-label="nicovideo-content"><section><div id="results">' + cardsHtml(['sm91000001','sm91000002','sm91000003']) + '</div></section></main>';
  }, fixture);
  await page.setContent('<!doctype html><html><head><style>img{width:160px;height:90px}</style></head><body>' + html + '</body></html>');
  await page.evaluate(fixture => {
    const template = new DOMParser().parseFromString(fixture, 'text/html').querySelector('[data-decoration-video-id]');
    window.cardsHtml = ids => ids.map(id => template.outerHTML.replaceAll(template.dataset.decorationVideoId, id)).join('');
    window.GM_getValue = (k, d) => ({ngMovies:'["sm91000002","sm92000002"]', selfAdWarningEnabled:false, openNewWindow:false,
      autoFillEnabled:true, autoFillTargetCount:1}[k] ?? d);
    window.GM_setValue = () => {};
    window.GM_xmlhttpRequest = () => ({abort() {}});
    window.fetch = () => new Promise(() => {});
  }, fixture);
  await page.addScriptTag({content:source});
  const visible = () => page.evaluate(() => [...document.querySelectorAll('[data-decoration-video-id]')]
    .filter(c => c.getClientRects().length).map(c => c.dataset.decorationVideoId));
  await page.waitForFunction(() => document.querySelector('#nrn-header-ng-menu'));
  assert.deepEqual(await visible(), ['sm91000001','sm91000003']);
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    // 2ページ目の sm92000001 は、1ページ目の補充で表示済み。
    sessionStorage.setItem('nrn.shownBefore.v1', JSON.stringify({'http://nrn.test/tag/x?':{time:Date.now(), pages:{1:['sm92000001']}}}));
    window.seen = new Set();
    const tick = () => {
      for (const c of document.querySelectorAll('[data-decoration-video-id]')) if (c.getClientRects().length) seen.add(c.dataset.decorationVideoId);
      requestAnimationFrame(() => setTimeout(tick));
    };
    requestAnimationFrame(tick);
  });
  // URLだけ先に変わり、本家の描き替えは後から来る。
  await page.evaluate(() => history.pushState({}, '', '/tag/x?page=2'));
  await page.waitForTimeout(400);
  assert.deepEqual(await visible(), ['sm91000001','sm91000003'], 'old page keeps its NG card hidden until the new results arrive');
  await page.evaluate(() => { document.getElementById('results').innerHTML = cardsHtml(['sm92000001','sm92000002','sm92000003']); });
  await page.waitForTimeout(500);
  assert.deepEqual(await visible(), ['sm92000003']);
  assert.deepEqual(await page.evaluate(() => [...seen].sort()), ['sm91000001','sm91000003','sm92000003'], 'no hidden video was ever painted');
  assert.equal(await page.locator('[data-nrnhold]').count(), 0);
  // 本家がカードを使い回して動画IDだけ差し替えても、残らず解放する。
  await page.evaluate(() => {
    history.pushState({}, '', '/tag/y');
    for (const card of document.querySelectorAll('[data-decoration-video-id]')) {
      const id = card.dataset.decorationVideoId, next = id.replace('sm92', 'sm93');
      card.innerHTML = card.innerHTML.replaceAll(id, next); card.dataset.decorationVideoId = next;
    }
  });
  await page.waitForTimeout(500);
  assert.deepEqual(await visible(), ['sm93000001','sm93000002','sm93000003']);
  assert.equal(await page.locator('[data-nrnhold]').count(), 0);
  // 一覧が描き替わらない移動でも、少し待てば始め直して非表示が戻る。
  await page.evaluate(() => history.pushState({}, '', '/tag/y?ref=same'));
  await page.waitForTimeout(6000);
  assert.equal(await page.locator('#nrn-header-ng-menu').count(), 1);
  assert.deepEqual(errors, []);
  console.log('SPA hold PASS: hidden cards are never painted across a page change; held marks are released.');
} finally { await browser.close(); }
