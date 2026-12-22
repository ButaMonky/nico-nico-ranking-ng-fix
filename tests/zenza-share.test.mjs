import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const src = async p => readFile(new URL('../src/' + p, import.meta.url), 'utf8');
const source = (await src('core/owner-id.js')) + (await src('ng/verdict-cache.js')) + (await src('ng/candidate-filter.js')) + (await src('ng/zenza-share.js'));
const AdvancedNgRules = {parse: json => JSON.parse(json || '[]')};
const emitter = (extra = {}) => { const m = new Map(); return Object.assign({on(n,f){(m.get(n)||m.set(n,new Set()).get(n)).add(f)}, off(n,f){m.get(n)?.delete(f)}, emit(n){for(const f of m.get(n)||[])f()}}, extra); };

const load = (init = {}) => {
  const gm = new Map(Object.entries(init)), local = new Map(), events = [];
  let writes = 0, now = 1000;
  const ctx = {setTimeout, clearTimeout, console, AdvancedNgRules, location:{pathname:'/tag/x'}, Date:{now:() => now}};
  vm.runInNewContext(source + ';globalThis.Z=ZenzaShare;globalThis.F=CandidateFilter', ctx);
  const win = {
    localStorage:{getItem:k => local.has(k) ? local.get(k) : null, setItem:(k,v) => { writes++; local.set(k,v); }, removeItem:k => local.delete(k)},
    CustomEvent:class { constructor(type) { this.type = type; } }, dispatchEvent:e => events.push(e.type),
  };
  const config = {}; for (const k of ['zenzaShareEnabled','ngMovies','ngUserIds','allowTags','allowUserIds','ngTags','ngTitles','ngChannelIds']) config[k] = emitter({value:gm.get(k)});
  const attach = () => ctx.Z.attach(config, (k,d) => gm.has(k) ? gm.get(k) : d, (k,v) => gm.set(k,v), win);
  return {Z:ctx.Z, F:ctx.F, gm, config, attach, events, tick:t => { now = t; }, get writes() { return writes; },
    shared:() => local.has('nrnShare.ng.v1') ? JSON.parse(local.get('nrnShare.ng.v1')) : null};
};
const settings = (o = {}) => ({zenzaShareEnabled:true,
  ngMovies:JSON.stringify(['sm1', {value:'sm2', text:'x'}, 'sm3', 'sm4']),
  ngUserIds:JSON.stringify([10, 11, 12]), ngChannelIds:JSON.stringify([20]), allowUserIds:JSON.stringify([11]),
  ruleMetaJson:JSON.stringify({'ngUserIds:12':{screens:['tag']}, 'ngMovies:sm3':{screens:['tag']}}),
  ngTags:JSON.stringify(['FOO']), ngVerdictCache:JSON.stringify({v:2, b:{'t:FOO':'sm5 sm6', 't:GONE':'sm7', 'u:10':'sm8'}}), ...o});

test('share: manual IDs first, only valid memory, allow and screen-limited entries left out', async () => {
  const h = load(settings({zenzaShareAllowedIds:JSON.stringify(['sm4'])}));
  h.attach(); await h.Z.flush();
  const s = h.shared();
  assert.deepEqual(s, {v:1, updatedAt:1000, videoIds:['sm2','sm1','sm6','sm8','sm5'], userIds:['10'], channelIds:['20'], allowVideoIds:['sm4']});
  assert.deepEqual(h.events, ['nrn-share-ng-updated']);
});

test('share: same content is not rewritten, startup refreshes updatedAt, OFF removes the key', async () => {
  const h = load(settings());
  h.attach(); await h.Z.flush();
  const first = h.writes;
  h.tick(2000); await h.Z.flush();
  assert.equal(h.writes, first);
  h.attach(); await h.Z.flush();
  assert.equal(h.shared().updatedAt, 2000);
  h.gm.set('zenzaShareEnabled', false); await h.Z.flush();
  assert.equal(h.shared(), null);
});

test('share: never-toggled setting is ON; an explicit OFF writes nothing', async () => {
  const fresh = settings(); delete fresh.zenzaShareEnabled;
  const on = load(fresh);
  on.attach(); await on.Z.flush();
  assert.ok(on.shared());
  const h = load(settings({zenzaShareEnabled:false}));
  h.attach(); await h.Z.flush();
  assert.equal(h.shared(), null);
  assert.equal(h.writes, 0);
});

test('share: memory off sends manual IDs only; cap keeps manual IDs', async () => {
  const off = load(settings({ngVerdictCacheEnabled:false}));
  off.attach(); await off.Z.flush();
  assert.deepEqual(off.shared().videoIds, ['sm4','sm2','sm1']);
  const many = Array.from({length:20010}, (_, i) => 'sm' + (100 + i)).join(' ');
  const h = load(settings({ngVerdictCache:JSON.stringify({v:2, b:{'t:FOO':many}})}));
  h.attach(); await h.Z.flush();
  assert.equal(h.shared().videoIds.length, 20000);
  assert.deepEqual(h.shared().videoIds.slice(0, 4), ['sm4','sm2','sm1','sm20109']);
});

test('share: manually allowed movies are remembered, auto-allowed are not', async () => {
  const h = load(settings());
  h.attach(); await h.Z.flush();
  const movie = (id, key) => emitter({id, metadataSettled:true, allowedBy:key ? {key} : null});
  const a = movie('sm5', 'allowTags:X'), b = movie('sm6', 'autoAllow:user:1');
  h.Z.track(a, h.config); h.Z.track(b, h.config);
  await h.Z.flush();
  assert.deepEqual(h.shared().allowVideoIds, ['sm5']);
  assert.ok(!h.shared().videoIds.includes('sm5'));
  a.allowedBy = null; a.emit('ngReasonsChanged'); await h.Z.flush();
  assert.deepEqual(h.shared().allowVideoIds, []);
});

test('share: candidates skipped before loading are included, and dropped once found not NG', async () => {
  const h = load(settings({ngTitles:JSON.stringify(['BAD'])}));
  h.config.ngTags.set = new Set(['FOO']); h.config.ngTitles.set = new Set(['BAD']);
  h.config.ngUserIds.set = new Set([10]); h.config.ngChannelIds.set = new Set(); h.config.ngMovies.set = new Set();
  h.attach(); await h.Z.flush();
  const filter = h.F.create(h.config);
  const byTag = {id:'sm30', title:'x', snapshotTags:['foo']}, byTitle = {id:'sm31', title:'a bad one'}, fine = {id:'sm32', title:'ok'};
  filter.partition([byTag, byTitle, fine], item => item.snapshotTags ? 'bulkTag' : '');
  await h.Z.flush();
  const ids = () => h.shared().videoIds;
  assert.deepEqual(ids().filter(id => /^sm3\d$/.test(id)).sort(), ['sm30','sm31']);
  assert.deepEqual(ids().slice(0, 3), ['sm4','sm2','sm1']);
  const movie = emitter({id:'sm30', metadataSettled:true, ng:false, allowedBy:null});
  h.Z.track(movie, h.config); await h.Z.flush();
  assert.ok(!ids().includes('sm30'));
  h.gm.set('ngTitles', '[]'); await h.Z.flush();
  assert.ok(!ids().includes('sm31'), 'removed setting drops its skipped videos');
});
