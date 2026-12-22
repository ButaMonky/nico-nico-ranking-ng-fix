// 型検査：src を build.mjs と同じ順で連結し、TypeScript の checkJs で検査する。
// 実行時の配布物（dist）は変わらない。TypeScript が必要（npm i -D typescript、
// または PATH 上の tsc）。使い方: node scripts/typecheck.mjs
//
// 古いコードは「関数に後からプロパティを足す」「Node を Element として扱う」など
// 動的な書き方が多く、その種の指摘（TS2339）は実害がないため数えない。
// それ以外（未定義の名前 TS2304/TS2552、タイプミス TS2551、引数の数 TS2554 など）は
// すべて失敗にする。新しく出た指摘は無視せず直すこと。
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { root, sourceParts } from './build.mjs';

const ignoredCodes = new Set(['TS2339']);
const dir = await mkdtemp(join(tmpdir(), 'nrn-typecheck-'));
try {
  // ファイル境界を残して、指摘を元のファイルと行に戻せるようにする。
  const marks = [];
  let text = '', line = 1;
  for (const part of sourceParts) {
    // 同梱の HLS.js は検査対象外（第三者のコード）。
    const body = part.includes('vendor/') ? 'var Hls;\n' : await readFile(resolve(root, part), 'utf8');
    marks.push([line, part]);
    text += body.endsWith('\n') ? body : body + '\n';
    line += (body.endsWith('\n') ? body : body + '\n').split('\n').length - 1;
  }
  const file = join(dir, 'nrn.js');
  await writeFile(file, text);
  const local = resolve(root, 'node_modules/.bin/tsc');
  const tsc = existsSync(local) ? local : 'tsc';
  const run = spawnSync(tsc, ['--allowJs', '--checkJs', '--noEmit', '--pretty', 'false', '--skipLibCheck', '--strict', 'false', '--noImplicitAny', 'false',
    '--target', 'es2022', '--lib', 'es2023,dom,dom.iterable', file, resolve(root, 'types/userscript-globals.d.ts')], {encoding: 'utf8'});
  if (run.error) {
    console.log('Typecheck SKIP: TypeScript が見つかりません（npm i -D typescript で導入できます）。');
    process.exit(0);
  }
  const where = n => { let hit = marks[0]; for (const m of marks) if (m[0] <= n) hit = m; return `${hit[1]}:${n - hit[0] + 1}`; };
  const problems = [];
  for (const row of run.stdout.split('\n')) {
    const m = row.match(/^.*nrn\.js\((\d+),(\d+)\): error (TS\d+): (.*)$/);
    if (m && !ignoredCodes.has(m[3])) problems.push(`${where(Number(m[1]))}:${m[2]} ${m[3]} ${m[4]}`);
    else if (!m && /error TS/.test(row)) problems.push(row);
  }
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`Typecheck FAIL: ${problems.length} 件`);
    process.exit(1);
  }
  console.log('Typecheck PASS: src 全体（動的プロパティの指摘 TS2339 を除く）。');
} finally {
  await rm(dir, {recursive: true, force: true});
}
