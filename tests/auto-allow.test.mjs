import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
async function load() {
  const code = (await Promise.all(['src/core/events.js','src/core/owner-id.js','src/core/storage.js','src/data/owner-evidence.js','src/ng/auto-allow.js']
    .map(p => readFile(new URL(p, root), 'utf8')))).join('\n');
  const context = vm.createContext({URL, encodeURIComponent, setTimeout, createObject:(proto, props) => Object.create(proto, Object.getOwnPropertyDescriptors(props))});
  vm.runInContext(code + '\nthis.api={AutoAllow,Store,ArrayStore}', context);
  return context.api;
}
function setup({Store, ArrayStore}, initial = {}) {
  const saved = {...initial};
  const get = (k, d) => k in saved ? saved[k] : d, set = (k, v) => { saved[k] = v; };
  const config = {
    autoAllowSourcesJson:new Store(get, set, 'autoAllowSourcesJson', '{}'),
    autoAllowDataJson:new Store(get, set, 'autoAllowDataJson', '{}'),
    advancedNgRulesEnabled:{value:false},
  };
  for (const k of ['allowUserIds','allowChannelIds','allowTags','ngUserIds','ngChannelIds']) config[k] = new ArrayStore(get, set, k);
  return {config, saved};
}
const video = (ownerType, id, name) => ({video:{owner:{ownerType, type:ownerType, visibility:'visible', id, name}}});
function server(routes, calls = []) {
  return async url => {
    const path = url.replace('https://nvapi.nicovideo.jp/v1/users/me/', '');
    calls.push(path);
    const data = routes[path];
    return data === undefined ? {ok:false, status:500} : {ok:true, status:200, json:async () => ({data})};
  };
}
const routes = () => ({
  'following/users?pageSize=100':{items:[{id:1, nickname:'A'}], summary:{hasNext:true, cursor:'c1'}},
  'following/users?pageSize=100&cursor=c1':{items:[{id:2, nickname:'B'}], summary:{hasNext:false}},
  'mylists':{mylists:[{id:9}]},
  'mylists/9?pageSize=100&page=1':{mylist:{items:[video('user','3','C'), video('channel','ch4','D'), {video:{owner:{ownerType:'hidden', type:'unknown', id:null}}}], hasNext:false}},
  'watch-later?pageSize=100&page=1':{watchLater:{items:[video('user','1','A')], hasNext:false}},
  'likes?pageSize=25&page=1':{items:[video('user','5','E')], summary:{hasNext:true, canGetNextPage:false}},
});
const all = JSON.stringify({follow:true, mylist:true, watchLater:true, likes:true});
const sync = (api, config, fetch, now = 1000) => api.AutoAllow.sync(config, {fetch, wait:async () => {}, now:() => now});

test('imports owners from every chosen source, follows cursors and stops at the likes limit', async () => {
  const api = await load(), {config} = setup(api, {autoAllowSourcesJson:all}), calls = [];
  await sync(api, config, server(routes(), calls));
  assert.deepEqual([...api.AutoAllow.entries(config).keys()].sort(), ['channel:4','user:1','user:2','user:3','user:5']);
  assert.equal(calls.filter(c => c.startsWith('likes')).length, 1);
  assert.match(api.AutoAllow.match(config, {type:'channel', id:4, name:''}).label, /D/);
  assert.equal(api.AutoAllow.match(config, {type:'user', id:4}), null);
});

test('a failed source keeps its previous list; truncated likes accumulate; other lists mirror the server', async () => {
  const api = await load(), {config} = setup(api, {autoAllowSourcesJson:all});
  await sync(api, config, server(routes()));
  const next = routes();
  delete next['mylists'];
  next['watch-later?pageSize=100&page=1'] = {watchLater:{items:[], hasNext:false}};
  next['likes?pageSize=25&page=1'] = {items:[video('user','6','F')], summary:{hasNext:true, canGetNextPage:false}};
  const summary = await sync(api, config, server(next), 2000);
  assert.match(summary.mylist.error, /500/);
  const sources = api.AutoAllow.data(config).sources;
  assert.equal(sources.mylist.owners.length, 2);
  assert.equal(sources.watchLater.owners.length, 0);
  assert.equal(sources.likes.owners.map(o => o[0]).sort().join(), 'user:5,user:6');
});

test('switching a source off or excluding an owner removes it; nothing is fetched when all are off', async () => {
  const api = await load(), {config} = setup(api, {autoAllowSourcesJson:all});
  await sync(api, config, server(routes()));
  api.AutoAllow.setEnabled(config, 'follow', false);
  assert.equal(api.AutoAllow.entries(config).has('user:2'), false);
  assert.equal(api.AutoAllow.entries(config).has('user:1'), true, 'still in watch later');
  api.AutoAllow.exclude(config, 'user:1', 'A');
  assert.equal(api.AutoAllow.entries(config).has('user:1'), false);
  const off = setup(api), calls = [];
  await sync(api, off.config, server(routes(), calls));
  assert.equal(calls.length, 0);
});

test('daily schedule with an hour between retries', async () => {
  const api = await load(), {config} = setup(api, {autoAllowSourcesJson:all});
  await config.autoAllowSourcesJson.sync();
  const t = 10_000_000_000;
  assert.equal(api.AutoAllow.due(config, t), true);
  await sync(api, config, server(routes()), t);
  assert.equal(api.AutoAllow.due(config, t + 2 * 3600_000), false);
  assert.equal(api.AutoAllow.due(config, t + 25 * 3600_000), true);
});

test('early candidate filtering keeps possible exceptions but explicit NG wins over the automatic list', async () => {
  const api = await load(), {config} = setup(api, {autoAllowSourcesJson:all});
  const owner = {type:'user', id:2};
  assert.equal(api.AutoAllow.mayShow(config, owner, false), false, 'nothing registered');
  await sync(api, config, server(routes()));
  assert.equal(api.AutoAllow.mayShow(config, owner, false), true);
  assert.equal(api.AutoAllow.mayShow(config, null, false), true, 'owner not known yet');
  assert.equal(api.AutoAllow.mayShow(config, {type:'user', id:99}, false), false);
  assert.equal(api.AutoAllow.mayShow(config, owner, true), false, 'video ID NG');
  config.ngUserIds.add(2);
  assert.equal(api.AutoAllow.mayShow(config, owner, false), false, 'owner ID NG');
  config.allowUserIds.add(2);
  assert.equal(api.AutoAllow.mayShow(config, owner, true), true, 'manual exception still wins');
});
