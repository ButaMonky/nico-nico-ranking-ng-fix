import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {output} from '../scripts/build.mjs';
// 161.36: フォロワー数・動画の本数・投稿日時・割合の条件。分からない値では隠さない。
const source=await readFile(output,'utf8');
const boundary=source.indexOf('  var MovieViewMode = (function(_super) {');
const checkStart=source.indexOf('  var OwnerCheck = (function() {');
const checkEnd=source.indexOf('return {consider, settle, needed',checkStart);
const checkSource=source.slice(checkStart,source.indexOf('  })()',checkEnd)+6);
const cond=(field,operator,value,not=false)=>({kind:'condition',field,operator,value,not});
const group=(op,children,not=false)=>({kind:'group',op,children,not});

async function setup({followers=10,videos=3,fail=false}={}){
 const asked=[];
 const context=vm.createContext({URL,queueMicrotask,setTimeout,clearTimeout,console:{log(){},warn(){}},
  NgOwnerList:{followersOf:async id=>{asked.push('followers:'+id);if(fail)throw new Error('x');return {followers}}}});
 const lib=vm.runInContext(source.slice(0,boundary)+'return {Movie,Movies,Config,AdvancedNgRules,Network,OwnerId,MetadataReadiness}; })()',context);
 Object.assign(context,lib);
 context.Network={createQueue:()=>(key,task)=>task(),fetchResponse:async url=>{asked.push(url);
  return {ok:true,status:200,json:async()=>({data:{totalCount:videos}})}}};
 vm.runInContext(checkSource,context);
 const config=new lib.Config((k,d)=>d,()=>{});await config.sync();
 const movies=new lib.Movies(config),movie=new lib.Movie('sm1','synthetic');movies.setIfAbsent([movie]);
 const rules=(...expressions)=>{config.advancedNgRulesEnabled.value=true;config.advancedNgRulesJson.value=JSON.stringify(expressions.map(expression=>({expression})));};
 const locked=n=>{movie.tags=Array.from({length:n},(_,i)=>({name:'t'+i,lock:true,on(){}}))};
 const owner=(id,type='user')=>{movie.metadata.ownerId=movie.metadata.ownerType='known';movie.contributor={type,id,ng:false,on(){},off(){}}};
 return {...lib,movie,asked,rules,locked,owner,check:context.OwnerCheck,state:node=>lib.AdvancedNgRules.evaluateState(movie,node)};
}
const locks=group('AND',[cond('lockedTagCount','gte',11),cond('followerCount','lt',50)]);

test('followers are asked only when they decide the result',async()=>{
 const h=await setup({followers:10});h.rules(locks);
 h.locked(3);h.owner(5);await h.check.settle(h.movie);
 assert.deepEqual(h.asked,[],'other condition already false');
 h.locked(11);
 assert.equal(h.movie.metadataSettled,false,'not settled while checking');
 await h.check.settle(h.movie);
 assert.deepEqual(h.asked,['followers:5']);
 assert.equal(h.movie.ng,true);
});
test('50 followers or more is kept; a channel or a failed lookup is never hidden, even under NOT',async()=>{
 const many=await setup({followers:50});many.rules(locks);many.locked(11);many.owner(5);await many.check.settle(many.movie);
 assert.equal(many.movie.ng,false);
 for(const options of [{followers:null},{fail:true}]){
  const h=await setup(options);h.rules(group('AND',[cond('lockedTagCount','gte',11),cond('followerCount','gte',50,true)]));
  h.locked(11);h.owner(5);await h.check.settle(h.movie);
  assert.equal(h.movie.ng,false);assert.equal(h.asked.length,1,'asked once, not in a loop');
 }
 const channel=await setup();channel.rules(locks);channel.locked(11);channel.owner(5,'channel');
 await channel.check.settle(channel.movie);
 assert.deepEqual(channel.asked,[]);assert.equal(channel.movie.ng,false);
});
test('followers OR old account: a user ID match needs no lookup',async()=>{
 const h=await setup({followers:0});
 h.rules(group('AND',[cond('lockedTagCount','gte',11),group('OR',[cond('followerCount','gte',50),cond('userId','lte',1000)],true)]));
 h.locked(11);h.owner(500);await h.check.settle(h.movie);
 assert.deepEqual(h.asked,[]);assert.equal(h.movie.ng,false);
 h.owner(5000);await h.check.settle(h.movie);
 assert.equal(h.movie.ng,true);
});
test('owner video count comes from the video list total',async()=>{
 const h=await setup({videos:3});h.rules(cond('ownerVideoCount','lte',3));h.owner(7);await h.check.settle(h.movie);
 assert.match(h.asked[0],/\/v3\/users\/7\/videos/);assert.equal(h.movie.ng,true);
});
test('posted date is compared in Japan time; relative days; unknown stays undecided',async()=>{
 const h=await setup();
 assert.equal(h.state(cond('registeredAt','gte','2026-01-01')),null);
 assert.equal(h.state(cond('registeredAt','gte','2026-01-01',true)),null);
 h.movie.observeSearchFields({registeredAtMs:Date.parse('2026-01-01T00:30:00+09:00')},'search');
 assert.equal(h.state(cond('registeredAt','gte','2026-01-01')),true);
 assert.equal(h.state(cond('registeredAt','lte','2025-12-31')),false);
 assert.equal(h.state(cond('registeredAt','lte','2026-01-01')),true);
 assert.equal(h.state(cond('registeredAt','gte','')),null);
 assert.equal(h.state(cond('registeredAt','gte','2026-02-30')),null);
 h.movie.observeSearchFields({registeredAtMs:Date.now()-3*86400000},'search');
 assert.equal(h.state(cond('registeredAt','withinDays',7)),true);
 assert.equal(h.state(cond('registeredAt','olderDays',7)),false);
});
test('rates are percentages of views; zero views stays undecided',async()=>{
 const h=await setup();
 h.movie.observeSearchFields({viewCount:0,commentCount:5,likeCount:5},'search');
 assert.equal(h.state(cond('commentRate','lt','1')),null);
 h.movie.observeSearchFields({viewCount:1000},'search');
 assert.equal(h.state(cond('commentRate','lt','0.6')),true);
 assert.equal(h.state(cond('likeRate','gt','0.5')),false);
 assert.equal(h.state(cond('likeRate','lt','abc',true)),null);
});
test('rules on changing values are marked so their NG memory expires',async()=>{
 const h=await setup(),R=h.AdvancedNgRules;
 assert.equal(R.isVolatile(locks),true);
 assert.equal(R.isVolatile(cond('registeredAt','withinDays',3)),true);
 assert.equal(R.isVolatile(group('AND',[cond('registeredAt','gte','2026-01-01'),cond('userId','gt',1),cond('durationSeconds','lt',5)])),false);
});
test('cheap conditions are checked first whatever order they are written in',async()=>{
 const title=cond('title','contains','synthetic'),miss=cond('title','contains','nothing'),few=cond('followerCount','lt',10);
 for(const children of [[few,miss],[miss,few]]){
  const h=await setup({followers:0});h.rules(group('AND',children));h.owner(5);await h.check.settle(h.movie);
  assert.deepEqual(h.asked,[],'title does not match: no lookup');
  assert.equal(h.MetadataReadiness.required(h.movie,h.movie._metadataConfig).has('tags'),false);
 }
 const either=await setup();either.rules(group('OR',[few,title]));either.owner(5);await either.check.settle(either.movie);
 assert.deepEqual(either.asked,[],'title already matches under OR');assert.equal(either.movie.ng,true);
 const both=await setup({followers:0});both.rules(group('AND',[few,title]));both.owner(5);await both.check.settle(both.movie);
 assert.equal(both.asked.length,1);assert.equal(both.movie.ng,true);
});
test('tags are settled before the owner lookup, and a tag that decides the rule skips it',async()=>{
 const h=await setup({followers:0});h.rules(group('AND',[cond('followerCount','lt',10),cond('tag','contains','spam')]));
 h.owner(5);await h.check.settle(h.movie);assert.deepEqual(h.asked,[]);
 h.movie.tags=[{name:'other',lock:false,on(){}}];await h.check.settle(h.movie);assert.deepEqual(h.asked,[]);
 h.movie.tags=[{name:'spam',lock:false,on(){}}];await h.check.settle(h.movie);assert.equal(h.asked.length,1);
});
test('a condition that can never be filled in does not block the lookup under OR',async()=>{
 const h=await setup({followers:0});h.rules(group('OR',[cond('viewCount','lt',10),cond('followerCount','lt',5)]));
 h.owner(5);await h.check.settle(h.movie);
 assert.equal(h.asked.length,1);assert.equal(h.movie.ng,true);
});
test('tag and tag lock can be matched by part of the name; exact match is unchanged',async()=>{
 const h=await setup();
 assert.equal(h.state(cond('tag','includes','淫夢')),null,'tags not loaded yet');
 assert.equal(h.state(cond('tag','notIncludes','淫夢')),null);
 h.movie.tags=[{name:'真夏の夜の淫夢',lock:false,on(){}},{name:'BB劇場',lock:true,on(){}}];
 assert.equal(h.state(cond('tag','includes','淫夢')),true);
 assert.equal(h.state(cond('tag','contains','淫夢')),false);
 assert.equal(h.state(cond('tag','includes','bb')),true,'case is ignored like the exact match');
 assert.equal(h.state(cond('lockedTag','includes','淫夢')),false,'only locked tags');
 assert.equal(h.state(cond('lockedTag','includes','劇場')),true);
 assert.equal(h.state(cond('lockedTag','notIncludes','淫夢')),true);
 assert.equal(h.state(cond('tag','includes','')),false);
});
test('a withdrawn uploader (404) has no follower count, never zero',async()=>{
 const start=source.indexOf('  var NgOwnerList = (function() {');
 const list=source.slice(start,source.indexOf('return {open, openVideos, collect',start));
 const context=vm.createContext({Date,setTimeout:()=>1,clearTimeout(){},console,
  Network:{createQueue:()=>(key,task)=>task(),fetchResponse:async()=>({ok:false,status:404,json:async()=>({})})}});
 vm.runInContext(list+'return {followersOf} })()',context);
 const followersOf=context.NgOwnerList.followersOf;
 assert.equal((await followersOf('5')).followers,null);
 const h=await setup({followers:null});h.rules(cond('followerCount','lt',10));h.owner(5);await h.check.settle(h.movie);
 assert.equal(h.movie.ng,false);
 for(const node of [cond('followerCount','lt',10),cond('followerCount','eq',0),cond('followerCount','lte',0),cond('followerCount','gte',10,true)])
  assert.equal(h.state(node),null);
});
test('a video count of 0 is treated as unknown, since we are looking at one of their videos',async()=>{
 const h=await setup({videos:0});h.rules(cond('ownerVideoCount','lte',3));h.owner(7);await h.check.settle(h.movie);
 assert.equal(h.movie.ng,false);assert.equal(h.asked.length,1);
 for(const node of [cond('ownerVideoCount','lt',10),cond('ownerVideoCount','eq',0),cond('ownerVideoCount','gte',1,true)])
  assert.equal(h.state(node),null);
});
