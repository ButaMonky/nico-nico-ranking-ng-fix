import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {sourceParts} from '../scripts/build.mjs';
const source=(await Promise.all(sourceParts.map(part=>readFile(new URL('../'+part,import.meta.url),'utf8')))).join('');
const read=name=>readFile(new URL('../src/data/'+name,import.meta.url),'utf8');
const tick=async()=>{for(let i=0;i<20;i++)await new Promise(r=>setTimeout(r,1));};
// user: what the users API answers. Shapes observed on 2026-12-22.
async function setup({user={status:404,meta:{status:404,errorCode:'NOT_FOUND'}},ad={ownerId:10,ownerName:'gone',ownerIcon:'https://img.nicoprofile.nimg.jp/usericon/defaults/blank.jpg'},stored={}}={}){
 const calls=[];
 const fetch=async url=>{calls.push(url);
  const isAd=url.includes('api.nicoad.');const status=isAd?200:user.status;
  const body=isAd?{meta:{status:200},data:{id:url.split('/').pop(),...ad}}:{meta:user.meta};
  return {ok:status===200,status,url,text:async()=>JSON.stringify(body)};};
 const context=vm.createContext({URL,AbortController,setTimeout,clearTimeout,performance,fetch});
 const end=source.indexOf('  var MovieViewMode =');
 const lib=vm.runInContext(source.slice(0,end)+'return {Movie,Movies,Config,ThumbInfoListener,Network,OwnerEvidence,OwnerId,MetadataReadiness,AdvancedNgRules};})()',context);
 Object.assign(context,lib);
 const OwnerNameSource=vm.runInContext(await read('owner-name-source.js')+';OwnerNameSource',context);
 const AccountStatus=vm.runInContext(await read('account-status.js')+';AccountStatus',context);
 const config=new lib.Config((k,d)=>k in stored?stored[k]:d,()=>{});await config.sync();
 const movies=new lib.Movies(config);
 movies.accountStatus=AccountStatus.create(movies,OwnerNameSource.create(movies));
 const add=(id='sm2')=>{const m=new lib.Movie(id,'synthetic');movies.setIfAbsent([m]);return m;};
 const detail=(id='sm2',contributor=null)=>lib.ThumbInfoListener.forCompleted(movies)({id,contributor,description:'',tags:[]});
 return {...lib,AccountStatus,config,movies,add,detail,calls};
}
const userCalls=h=>h.calls.filter(url=>url.includes('/v1/users/'));

const condition=(field,operator,value='')=>({kind:'condition',field,operator,value,not:false});
const rules=(children,extra={})=>JSON.stringify([{id:'r1',name:'deleted',enabled:true,expression:{kind:'group',op:'AND',not:false,children},...extra}]);
const useRule=(h,children=[condition('ownerDeleted','isTrue')],extra)=>{h.config.advancedNgRulesJson.value=rules(children,extra);h.config.advancedNgRulesEnabled.value=true;};
const hidden=(h,id,userId=10)=>h.ThumbInfoListener.forSearch(h.movies)(id,{type:'user',id:userId,name:null,visibility:'hidden'});

test('without a rule that asks: the name and icon are filled in, the account is not checked, nothing is hidden',async()=>{
 const h=await setup();const m=h.add();h.detail();
 assert.equal(m.metadataSettled,false);await tick();
 assert.equal(m.contributor.name,'gone');assert.equal(m.owner.iconUrl,'https://img.nicoprofile.nimg.jp/usericon/defaults/blank.jpg');
 assert.equal(userCalls(h).length,0);assert.equal(m.ng,false);assert.equal(m.metadataSettled,true);
 const old=await setup({stored:{ngDeletedAccountMovies:true}});const o=old.add();old.detail();await tick();
 assert.equal(o.ng,false,'the retired 161.5 setting is ignored');assert.equal(userCalls(old).length,0);
});
test('a deleted account is one condition of a compound rule: it hides only together with the rest',async()=>{
 const h=await setup();useRule(h,[condition('ownerDeleted','isTrue'),condition('title','contains','synthetic')]);
 const m=h.add();h.detail();await tick();
 assert.equal(m.accountStatus,'deleted');assert.equal(m.ng,true);assert.deepEqual(userCalls(h),['https://nvapi.nicovideo.jp/v1/users/10']);
 const other=await setup();useRule(other,[condition('ownerDeleted','isTrue'),condition('title','contains','elsewhere')]);
 const o=other.add();other.detail();await tick();assert.equal(o.ng,false);
});
test('a rule added after loading starts the check; turning it off shows the video again',async()=>{
 const h=await setup();const m=h.add();hidden(h,'sm2');await tick();assert.equal(userCalls(h).length,0);assert.equal(m.contributor.name,'gone');
 useRule(h);await tick();assert.equal(m.ng,true);assert.equal(userCalls(h).length,1);
 h.config.advancedNgRulesEnabled.value=false;await tick();assert.equal(m.ng,false);
});
test('an existing account, an error and an unexpected 404 are never read as deleted',async()=>{
 for(const user of [{status:200,meta:{status:200}},{status:503,meta:{status:503}},{status:404,meta:{status:404,errorCode:'OTHER'}},{status:400,meta:{status:400,errorCode:'INVALID_PARAMETER'}}]){
  const h=await setup({user});useRule(h);const m=h.add();h.detail();await tick();
  assert.equal(userCalls(h).length,1);assert.equal(m.ng,false);assert.equal(m.metadataSettled,true);
 }
});
test('a named uploader, a channel video and a failed detail are not checked; "not deleted" is known for the first',async()=>{
 const h=await setup();useRule(h,[condition('ownerDeleted','isFalse')]);
 const here=h.add();h.detail('sm2',{type:'user',id:10,name:'here'});
 h.add('so3');h.detail('so3');
 const failed=h.add('sm4');h.ThumbInfoListener.forErrorOccurred(h.movies)({id:'sm4',error:{type:'TIMEOUT'}});
 await tick();assert.equal(userCalls(h).length,0);assert.equal(here.ng,true,'the uploader still exists');assert.equal(failed.ng,false);
});
test('an allowed uploader stays visible; a video already hidden by ID still gets the name',async()=>{
 const h=await setup();useRule(h);h.config.allowUserIds.add(10);const m=h.add();h.detail();await tick();
 assert.equal(m.accountStatus,'deleted');assert.equal(m.ng,false);
 const byId=await setup();byId.config.ngMovies.add('sm2');const n=byId.add();hidden(byId,'sm2');await tick();
 assert.equal(n.contributor.name,'gone');assert.equal(userCalls(byId).length,0);
});
test('one users API request answers every video of the same uploader',async()=>{
 const h=await setup();useRule(h);const all=['sm2','sm3','sm4'].map(id=>h.add(id));for(const m of all)h.detail(m.id);await tick();
 assert.ok(all.every(m=>m.ng));assert.equal(userCalls(h).length,1);
});
