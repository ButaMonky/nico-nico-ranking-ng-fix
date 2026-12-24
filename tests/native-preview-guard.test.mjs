import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../src/nico/native-preview-guard.js',import.meta.url),'utf8');
const load=()=>vm.runInNewContext(source+';NativePreviewGuard',{console:{warn(){}},Boolean,Object});
// Mirrors the site's logger: send() reads the play position through a closure that can be broken.
class Logger{constructor(get){this.getCurrentTime=get;this.sent=[];}setHasPlayed(){}setUnmutedOnce(){}setToWatch(){}
 send(){this.sent.push(this.getCurrentTime()*1000);}}
const broken=()=>{throw new ReferenceError("Cannot access 'R' before initialization");};
const tree=logger=>({parentElement:{'__reactFiber$x':{memoizedState:null,return:{memoizedState:{memoizedState:'idle',next:{memoizedState:{current:logger},next:null}},return:null}},parentElement:null}});
test('native preview guard: the logger found from the video no longer throws, and still sends when healthy',()=>{
 const guard=load();let listener;const removed=[];
 guard.install({document:{addEventListener:(_n,fn)=>{listener=fn;},removeEventListener:n=>removed.push(n)}});
 const first=new Logger(()=>2);
 listener({target:tree(first)});
 assert.deepEqual(removed,['playing']);
 first.send();assert.deepEqual(first.sent,[2000]);
 assert.doesNotThrow(()=>new Logger(broken).send(),'later previews share the patched class');
});
test('native preview guard: unrelated videos are ignored',()=>{
 const guard=load();
 assert.equal(guard.findLogger({parentElement:null}),null);
 assert.equal(guard.findLogger(tree({send(){}})),null);
});
