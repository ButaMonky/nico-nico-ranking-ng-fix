// 自動継ぎ足しが最終ページまで取得して「正常終了」する経路の回帰テスト（オフライン・合成データのみ）。
// 160.41 以前は、終了時のまとめログが存在しない変数（startedAt, detailCacheStats）を
// 参照して例外になっていた。件数の少ないタグでは毎回この経路を通る。
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {root} from './build.mjs';
const output=execFileSync(process.execPath,['scripts/benchmark-autofill.mjs','--scenario','none','--exhaust'],{cwd:root,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
const runs=JSON.parse(output).scenarios[0].runs;
for(const run of runs){
 assert.equal(run.state.phase,'stopped','reached the final page and stopped normally');
 assert.equal(run.state.gaveUp,true);
 assert.equal(run.state.visible,128,'every synthetic video is shown');
}
console.log('AutoFill final page PASS: stops at the last page without an exception; all candidates shown. Offline only.');
