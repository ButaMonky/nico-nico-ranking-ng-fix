// 161.1: ルールごとの設定（効く画面・一致方法・期限）、例外（必ず表示）、まるごと保存・復元。
// 生成したスクリプトの判定部分を読み込み、Movie.ng まで通して確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {output} from '../scripts/build.mjs';

async function load(pathname = '/tag/実況') {
  const source = await readFile(output, 'utf8');
  const boundary = '  var MovieViewMode = (function(_super) {';
  assert.equal(source.split(boundary).length, 2);
  const ctx = {location: {pathname, search: '', href: 'https://www.nicovideo.jp' + pathname}};
  return vm.runInNewContext(source.slice(0, source.indexOf(boundary)) +
    'return {Config,Movie,Movies,Tag,ThumbInfoListener,RuleMeta,NgActions,SettingsBackup,ScreenScope,location:typeof location!=="undefined"?location:null}; })()', ctx, {timeout: 2000});
}
async function setup(pathname) {
  const api = await load(pathname);
  const data = new Map();
  const config = new api.Config((k, d) => data.has(k) ? data.get(k) : d, (k, v) => data.set(k, v));
  await config.sync();
  const movies = new api.Movies(config);
  return {...api, config, movies, data};
}
const detail = (ThumbInfoListener, movies, id, tags, owner = {type:'user', id:42, name:'someone'}) =>
  ThumbInfoListener.forCompleted(movies)({id, title:'title', description:'', tags:tags.map(name => ({name, lock:false})), contributor:owner});

test('title match modes: exact, prefix, regex and kana/width folding', async () => {
  const {config, movies, Movie, RuleMeta} = await setup();
  const a = new Movie('sm1', '【実況】テスト'), b = new Movie('sm2', 'テスト実況'), c = new Movie('sm3', 'ﾃｽﾄ')
  movies.setIfAbsent([a, b, c]);
  config.ngTitles.add('テスト');
  assert.deepEqual([a.ng, b.ng, c.ng], [true, true, false], 'contains by default');
  RuleMeta.set(config, RuleMeta.key('ngTitles', 'テスト'), {match: 'prefix'});
  assert.deepEqual([a.ng, b.ng, c.ng], [false, true, false]);
  RuleMeta.set(config, RuleMeta.key('ngTitles', 'テスト'), {match: 'exact', fold: true});
  assert.deepEqual([a.ng, b.ng, c.ng], [false, false, true], 'half-width katakana folds to the same word');
  config.ngTitles.add('^【.+】');
  RuleMeta.set(config, RuleMeta.key('ngTitles', '^【.+】'), {match: 'regex'});
  assert.equal(a.ng, true);
  RuleMeta.set(config, RuleMeta.key('ngTitles', '^【.+】'), {match: 'regex'});
  assert.equal(RuleMeta.validRegex('('), false);
});

test('allow list wins over NG and records why; removing it hides again', async () => {
  const {config, movies, Movie, ThumbInfoListener, NgActions} = await setup();
  const m = new Movie('sm1', 'title');
  movies.setIfAbsent([m]);
  detail(ThumbInfoListener, movies, 'sm1', ['実況', '公式']);
  config.ngTags.add('実況');
  assert.equal(m.ng, true);
  config.allowTags.add('公式');
  assert.equal(m.ng, false);
  assert.equal(m.ngSuppressed, 'allow');
  assert.match(m.allowedBy.label, /公式/);
  config.allowTags.remove(['公式']);
  assert.equal(m.ng, true);
  assert.equal(m.ngSuppressed, null);
  config.allowUserIds.add('42');
  assert.equal(m.ng, false, 'an allowed owner (string ID input) is matched as the same ID');
  assert.match(m.allowedBy.label, /someone/);
});

test('screen scope: a rule limited to ranking does not hide on a tag page', async () => {
  const {config, movies, Movie, ThumbInfoListener, RuleMeta} = await setup('/tag/実況');
  const m = new Movie('sm1', 'title');
  movies.setIfAbsent([m]);
  detail(ThumbInfoListener, movies, 'sm1', ['実況']);
  config.ngTags.add('実況');
  assert.equal(m.ng, true);
  RuleMeta.set(config, RuleMeta.key('ngTags', '実況'), {screens: ['ranking']});
  assert.equal(m.ng, false);
  assert.equal(m.ngSuppressed, 'screen');
  RuleMeta.set(config, RuleMeta.key('ngTags', '実況'), {screens: ['ranking', 'tag']});
  assert.equal(m.ng, true);
});

test('expired entries are removed on sync; strongest hide style wins', async () => {
  const {config, RuleMeta} = await setup();
  config.ngTags.add('古い');
  RuleMeta.set(config, RuleMeta.key('ngTags', '古い'), {expires: Date.now() - 1000});
  RuleMeta.expire(config);
  assert.equal(config.ngTags.array.length, 0);
  assert.equal(Object.keys(RuleMeta.all(config)).length, 0);
  RuleMeta.set(config, 'ngTags:A', {hide: 'faded'});
  RuleMeta.set(config, 'ngTags:B', {hide: 'reduce'});
  assert.equal(RuleMeta.hideStyle(config, ['ngTags:A', 'ngTags:B']), 'reduce');
  assert.equal(RuleMeta.hideStyle(config, ['ngTags:C']), 'hide');
});

test('backup: snapshot excludes viewing data; merge adds, replace overwrites; reset returns defaults', async () => {
  const {config, SettingsBackup} = await setup();
  config.ngTags.add('A'); config.visitedMovies.add('sm9'); config.ngHideStyle.value = 'blur';
  const snap = SettingsBackup.snapshot(config);
  assert.ok(!('visitedMovies' in snap.values), 'viewing history is never exported');
  assert.ok(!('autoBackupsJson' in snap.values));
  const text = JSON.stringify(snap);
  config.ngTags.clear(); config.ngTags.add('B'); config.ngHideStyle.value = 'hide';
  SettingsBackup.restore(config, text, 'merge');
  assert.deepEqual([...config.ngTags.array].sort(), ['A', 'B']);
  assert.equal(config.ngHideStyle.value, 'hide', 'merge keeps current scalar settings');
  SettingsBackup.restore(config, text, 'replace');
  assert.deepEqual([...config.ngTags.array], ['A']);
  assert.equal(config.ngHideStyle.value, 'blur');
  assert.throws(() => SettingsBackup.parse('{"x":1}'));
  SettingsBackup.saveAuto(config); SettingsBackup.saveAuto(config);
  assert.equal(SettingsBackup.list(config).length, 1, 'identical snapshots are not repeated');
  SettingsBackup.reset(config);
  assert.equal(config.ngTags.array.length, 0);
  assert.equal(config.ngHideStyle.value, 'hide');
  assert.deepEqual([...config.visitedMovies.array], ['sm9'], 'reset leaves viewing history alone');
});

test('auto backup: deleting right after adding keeps the state from before the delete', async () => {
  const {config, SettingsBackup} = await setup();
  const saved = () => Array.from(SettingsBackup.list(config)).map(s => [...s.values.ngTags].sort().join(''));
  config.ngTags.add('A'); SettingsBackup.saveAuto(config);
  config.ngTags.add('B'); SettingsBackup.saveAuto(config);
  assert.deepEqual(saved(), ['AB'], 'additions within 30 minutes share one slot');
  config.ngTags.remove(['B']); SettingsBackup.saveAuto(config);
  assert.deepEqual(saved(), ['A', 'AB']);
  config.ngTags.remove(['A']); SettingsBackup.saveAuto(config);
  assert.deepEqual(saved(), ['', 'AB'], 'repeated deletes do not fill the five slots');
});

test('per-search fill target', async () => {
  const {config, ScreenScope} = await setup('/tag/実況');
  assert.equal(ScreenScope.targetFor(config), null);
  ScreenScope.setSearchTarget(config, 60);
  assert.equal(ScreenScope.targetFor(config), 60);
  ScreenScope.setSearchTarget(config, '');
  assert.equal(ScreenScope.targetFor(config), null);
});
