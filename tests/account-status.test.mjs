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
 const lib=vm.runInContext(source.slice(0,end)+'return {Movie,Movies,Config,ThumbInfoListener,Network,OwnerEvidence,OwnerId,MetadataReadiness};})()',context);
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

test('deleted account: owner from nicoad (name and icon), confirmed by the users API, hidden',async()=>{
 const h=await setup();const m=h.add();h.detail();
 assert.equal(m.metadataSettled,false,'not settled while the account is being checked');
 await tick();
 assert.equal(m.contributor.name,'gone');assert.equal(m.owner.iconUrl,'https://img.nicoprofile.nimg.jp/usericon/defaults/blank.jpg');
 assert.equal(m.ownerDeleted,true);assert.equal(m.ng,true);assert.equal(m.metadataSettled,true);
 assert.deepEqual(userCalls(h),['https://nvapi.nicovideo.jp/v1/users/10']);
 h.config.ngDeletedAccountMovies.value=false;await tick();assert.equal(m.ng,false);
 h.config.ngDeletedAccountMovies.value=true;await tick();assert.equal(m.ng,true);
});
test('an existing account, an error and an unexpected 404 are never read as deleted',async()=>{
 for(const user of [{status:200,meta:{status:200}},{status:503,meta:{status:503}},{status:404,meta:{status:404,errorCode:'OTHER'}},{status:400,meta:{status:400,errorCode:'INVALID_PARAMETER'}}]){
  const h=await setup({user});const m=h.add();h.detail();await tick();
  assert.equal(userCalls(h).length,1);assert.equal(m.ng,false);assert.equal(m.metadataSettled,true);
 }
});
test('videos whose detail names the uploader, channel videos and failed details are not checked',async()=>{
 const h=await setup();h.add();h.detail('sm2',{type:'user',id:10,name:'here'});
 h.add('so3');h.detail('so3');
 const failed=h.add('sm4');h.ThumbInfoListener.forErrorOccurred(h.movies)({id:'sm4',error:{type:'TIMEOUT'}});
 await tick();assert.equal(h.calls.length,0);assert.equal(failed.ng,false);
});
test('a hidden uploader in search results is checked without any detail request, even when already NG',async()=>{
 const h=await setup();h.config.ngMovies.add('sm2');const m=h.add();
 h.ThumbInfoListener.forSearch(h.movies)('sm2',{type:'user',id:10,name:null,visibility:'hidden'});await tick();
 assert.equal(m.contributor.name,'gone');assert.equal(m.ownerDeleted,true);assert.equal(userCalls(h).length,1);
 const shown=h.add('sm3');h.ThumbInfoListener.forSearch(h.movies)('sm3',{type:'user',id:11,name:'here',visibility:'visible'});await tick();
 assert.equal(shown.ownerDeleted,false);assert.equal(userCalls(h).length,1);
});
test('turned off: no request; an allowed uploader stays visible',async()=>{
 const off=await setup({stored:{ngDeletedAccountMovies:false}});off.add();off.detail();await tick();assert.equal(off.calls.length,0);
 const h=await setup();h.config.allowUserIds.add(10);const m=h.add();h.detail();await tick();
 assert.equal(m.ownerDeleted,true);assert.equal(m.ng,false);
});
test('one users API request answers every video of the same uploader',async()=>{
 const h=await setup();const all=['sm2','sm3','sm4'].map(id=>h.add(id));for(const m of all)h.detail(m.id);await tick();
 assert.ok(all.every(m=>m.ng));assert.equal(userCalls(h).length,1);
});
