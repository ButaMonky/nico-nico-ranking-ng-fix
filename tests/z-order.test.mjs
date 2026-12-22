import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';

// ZenzaWatchのプレイヤー（CONSTANT.BASE_Z_INDEX = 6000002）より上に画面を出さない。
test('z-order: every z-index stays below the ZenzaWatch player', async () => {
  const root = new URL('../src/', import.meta.url);
  const files = (await readdir(root, {recursive: true})).filter(f => f.endsWith('.js'));
  for (const file of files) {
    const text = await readFile(new URL(file.replaceAll('\\', '/'), root), 'utf8');
    for (const [, value] of text.matchAll(/z-?[iI]ndex\s*[:=]\s*['"]?(\d+)/g)) {
      assert.ok(Number(value) < 6000000, `${file}: z-index ${value}`);
    }
  }
});
