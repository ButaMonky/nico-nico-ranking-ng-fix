// 型検査（npm run typecheck）専用の宣言。実行時には使われない。
// ユーザースクリプト管理拡張（Tampermonkey / Violentmonkey）が用意する関数と、
// このスクリプトが window に置く診断用の値（__nrn で始まる名前）を宣言する。
declare var GM_getValue: (key: string, defaultValue?: any) => any;
declare var GM_setValue: (key: string, value: any) => void;
declare var GM_xmlhttpRequest: (details: any) => { abort(): void };
declare var GM_openInTab: (url: string, options?: any) => any;
declare var GM_info: any;
declare var GM: any;
declare var unsafeWindow: Window & typeof globalThis;
// prefix.js の d3-dsv 互換部分（UMD）が参照する名前。
declare var define: any;
declare var d3: any;
interface Window {
  [key: `__nrn${string}`]: any;
  __reactRouterDataRouter?: any;
}
