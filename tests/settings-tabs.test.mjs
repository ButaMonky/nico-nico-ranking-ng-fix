import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

// 161.27: two tabs sharing one storage, built from the real sources.
const src = async p => readFile(new URL('../src/' + p, import.meta.url), 'utf8');
const prefix = (await src('legacy/prefix.js')) + (await src('core/events.js')) + (await src('core/owner-id.js'))
  + (await src('core/storage.js')) + (await src('core/config.js'));
const rest = (await src('core/settings-backup.js')) + (await src('ng/logic-rules.js')) + (await src('ng/verdict-cache.js'));
const marker = prefix.indexOf('  var ThumbInfo = (function(_super) {');
const code = (marker < 0 ? prefix : prefix.slice(0, marker)) + rest
  + 'return {Config, SettingsBackup, NgVerdictCache}; })()';

const disk = () => { const m = new Map(); return {m, get:(k,d) => m.has(k) ? m.get(k) : d, set:(k,v) => m.set(k,v)}; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const settle = () => wait(1700);
const memory = gm => JSON.parse(gm.m.get('ngVerdictCache') || '{"b":{}}').b;
const rules = JSON.stringify([{id:'r1', expression:{kind:'condition', field:'tag', operator:'contains', value:'x'}}]);
async function open(gm) {
  const ctx = vm.runInNewContext(code, {setTimeout, clearTimeout, console, location:{pathname:'/tag/x'}});
  const config = new ctx.Config(gm.get, gm.set);
  await config.sync();
  await ctx.NgVerdictCache.attach(config, gm.get, gm.set, {querySelectorAll:() => []}).ready;
  await wait(10);
  return {config, C:ctx.NgVerdictCache, B:ctx.SettingsBackup};
}

test('161.27: a tab picks up other tabs\' settings before it writes', async () => {
  const gm = disk(), a = await open(gm), b = await open(gm);
  b.config.advancedNgRulesJson.value = rules;
  await b.config.ngTags.addAsync('NEW');
  b.C.remember('sm1', 't:NEW', b.config);
  await settle();
  assert.deepEqual([...await a.config.refresh()].filter(k => k !== 'autoBackupsJson' && k !== 'recentNgJson').sort(), ['advancedNgRulesJson','ngTags']);
  await a.config.ngUserIds.addAsync(5);
  await settle();
  await a.config.ngUserIds.addAsync(6);
  await settle();
  assert.equal(memory(gm)['t:NEW'], 'sm1');
  assert.equal(a.config.advancedNgRulesJson.value, rules);
});

test('161.27: restoring by replacing keeps the memory of settings that stay', async () => {
  const gm = disk();
  gm.set('ngTags', '["T","GONE"]');
  gm.set('ngVerdictCache', JSON.stringify({v:2, b:{'t:T':'sm1 sm2', 't:GONE':'sm3'}}));
  const a = await open(gm), snap = a.B.snapshot(a.config);
  snap.values.ngTags = ['T'];
  a.B.restore(a.config, snap, 'replace');
  await settle();
  assert.deepEqual(memory(gm), {'t:T':'sm1 sm2'});
});

test('161.27: paused or switched-off settings keep their memory; removed ones do not', async () => {
  const gm = disk();
  gm.set('ngTags', '["T"]'); gm.set('advancedNgRulesEnabled', true); gm.set('advancedNgRulesJson', rules);
  const a = await open(gm);
  const key = a.C.indexFromConfig(a.config).ruleIdToKey.get('r1');
  a.C.remember('sm1', 't:T', a.config); a.C.remember('sm2', key, a.config);
  await settle();
  a.config.advancedNgRulesEnabled.value = false;
  a.config.pausedNgEntriesJson.value = JSON.stringify([{store:'ngTags', value:'T'}]);
  await a.config.ngTags.removeAsync(['T']);
  await settle();
  assert.equal(a.C.size, 2);
  assert.equal(a.C.candidateReason('sm1', a.config), null, 'kept but not used while paused');
  assert.equal(a.C.candidateReason('sm2', a.config), null);
  a.config.pausedNgEntriesJson.value = '[]';
  a.config.advancedNgRulesJson.value = '[]';
  await settle();
  assert.deepEqual(memory(gm), {});
});
