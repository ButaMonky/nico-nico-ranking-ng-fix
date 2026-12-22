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
