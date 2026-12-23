import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

test('owner list: page NG movies and autofill-excluded candidates are grouped by owner', async () => {
  const code = await readFile(new URL('../src/ui/ng-owner-list.js', import.meta.url), 'utf8');
  const context = {
    Network:{createQueue:() => () => {}},
    OwnerId:{safe:v => Number(v), canonical:v => String(v)},
    OwnerEvidence:{normalize:o => o?.type ? o : null},
    NgActions:{reasonsOf:() => [{label:'タイトル「x」'}]},
    CandidateFilter:{reason:() => 'title'},
  };
  vm.runInNewContext(code + '\nresult = NgOwnerList', context);
  const movies = new Map([
    ['sm1', {id:'sm1', title:'a', ng:true, contributor:{type:'user', id:1, name:'投稿者A'}}],
    ['sm2', {id:'sm2', title:'b', ng:true, contributor:{type:'unknown'}}],
    ['sm3', {id:'sm3', title:'c', ng:false, contributor:{type:'user', id:2}}],
  ]);
  const page = {
    movieRoots:[...movies.keys()].map(movieId => ({movieId, elem:{isConnected:true}})),
    _autoFillNgExcludedItems:() => [
      {id:'sm4', title:'d', owner:{id:1, channelId:null}},
      {id:'sm5', title:'e', owner:{id:null, channelId:7}},
      {id:'sm6', title:'f', owner:{type:'user', id:9}},
    ],
  };
  const config = {allowUserIds:{set:new Set([9])}, allowChannelIds:{set:new Set()}, ngUserIds:{set:new Set()}, ngChannelIds:{set:new Set()}};
  const {rows, unknown, pending} = context.result.collect(page, {movies, config});
  assert.deepEqual(Array.from(rows, r => [r.key, r.videos.length]), [['user:1', 2], ['channel:7', 1]]);
  assert.equal(unknown, 1);
  assert.equal(pending.length, 1);
});

test('owner list: counts and thumbnails come from data already held, unknown stays unknown', async () => {
  const code = await readFile(new URL('../src/ui/ng-owner-list.js', import.meta.url), 'utf8');
  const context = {
    Network:{createQueue:() => () => {}}, OwnerId:{safe:v => Number(v), canonical:v => String(v)},
    OwnerEvidence:{normalize:o => o?.type ? o : null}, NgActions:{reasonsOf:() => []}, CandidateFilter:{reason:() => 'title'},
  };
  vm.runInNewContext(code + '\nresult = NgOwnerList', context);
  const owner = {type:'user', id:1};
  const page = {movieRoots:[], _autoFillNgExcludedItems:() => [
    {id:'sm1', title:'a', owner, duration:0, count:{view:0, comment:0}, thumbnail:{listingUrl:'http://example.invalid/a'}},
    {id:'sm2', title:'b', owner, duration:65, count:{view:5, comment:2, like:1}, thumbnail:{listingUrl:'https://example.invalid/b'}},
  ]};
  const set = () => ({set:new Set()});
  const {rows} = context.result.collect(page, {movies:new Map(), config:{allowUserIds:set(), allowChannelIds:set()}});
  const videos = JSON.parse(JSON.stringify(rows[0].videos));
  assert.deepEqual(videos, [
    {id:'sm1', title:'a', views:0, comments:0},
    {id:'sm2', title:'b', views:5, comments:2, likes:1, duration:65, thumb:'https://example.invalid/b'},
  ]);
});

test('owner list: counts missing from the model are read from the shown card', async () => {
  const code = await readFile(new URL('../src/ui/ng-owner-list.js', import.meta.url), 'utf8');
  const context = {
    Network:{createQueue:() => () => {}}, OwnerId:{safe:v => Number(v), canonical:v => String(v)},
    OwnerEvidence:{normalize:o => o}, NgActions:{reasonsOf:() => []}, CandidateFilter:{reason:() => null},
  };
  vm.runInNewContext(code + '\nresult = NgOwnerList', context);
  const elem = {isConnected:true,
    querySelector:s => s === 'a time span' ? {textContent:'4:18'} : {getAttribute:() => 'https://example.invalid/thumbnails/1'},
    querySelectorAll:() => ['9.8万', '5,207', '4,246'].map(textContent => ({textContent}))};
  const movies = new Map([['sm1', {id:'sm1', title:'a', ng:true, contributor:{type:'user', id:1}}]]);
  const set = () => ({set:new Set()});
  const {rows} = context.result.collect({movieRoots:[{movieId:'sm1', elem}]}, {movies, config:{allowUserIds:set(), allowChannelIds:set()}});
  assert.deepEqual(JSON.parse(JSON.stringify(rows[0].videos[0])),
    {id:'sm1', title:'a', views:98000, comments:5207, likes:4246, duration:258, thumb:'https://example.invalid/thumbnails/1'});
});
