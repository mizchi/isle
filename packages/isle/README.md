# isle（TSRX の target、作り直し中）

[ADR 0010](../../docs/adr/0010-rebuild-as-tsrx-target.md) の核です。`.tsrx` を `@tsrx/core`（0.13.3 に固定）で parse と
analyze し、server で HTML と snapshot を描き、browser では最初の操作で必要な chunk だけを取得して再開します。旧実装
（リポジトリ直下の `lib/`、`runtime/`、`compiler/`）とはコードを共有しません。

```sh
pnpm --filter isle test            # 単体テスト
pnpm --filter isle test:e2e        # counter と list を build して Chromium で再開を確かめる
pnpm --filter isle dev:counter     # http://127.0.0.1:4280
node src/cli.mjs explain examples/list/List.tsrx
```

## 書けるもの

```tsx
import { track } from 'isle';

export function Counter({ initial }: { initial: number }) @{
  let count = track(initial);                     // 保存する値。browser では snapshot から読む
  const doubled = track(() => count.value * 2);   // 導出。式 1 つだけ
  const reset = () => { count.value = initial; }; // 名前付きの handler。chunk 1 つになる

  <section>
    <output>{count.value} / {doubled.value}</output>
    <button type="button" onClick={() => count.value++}>Increment</button>
    <button type="button" onClick={reset} disabled={count.value === initial}>Reset</button>
    <style>button { min-height: 44px; }</style>
  </section>
}
```

- component は `export function`。setup があれば `@{ … }`、なければ `return <element/>` だけ。root は HTML 要素 1 つ。
- props は名前付きの 1 引数か、1 段の分割代入（既定値は可）。
- setup に書けるのは `track(value)`、`track(() => expr)`、handler（`const f = () => …` か `function f() {}`）、
  `const` の値だけ。`const` と track の初期値は server で一度だけ計算し、track を読めない。
- track は `.value` で読み書きする。書けるのは handler の中だけ。
- テンプレートは HTML 要素、テキスト、`{式}`、`@if` / `@else if` / `@else`、`@for (…; index i; key k) {} @empty {}`、
  scope 付きの `<style>`。`<style>` は同じ子の並びとその下を選び、自分を含む要素は選ばない（TSRX の規則）。
- `data-veriss` は既定で HTML から取り除く。`isle({ contracts: 'keep' })` で残す。

これ以外（component の呼び出し、`@switch`、`@try`、spread 属性、`ref`、module 直下の文、setup の他の文）は
位置付きの診断（`E_ISLE_*`）になり、出力を作りません。

## 出力

| 出力 | 中身 |
|---|---|
| server module | `Component(props, { id })` が HTML と snapshot の `<script type="isle/s">` を返す |
| `?isle=client&c=Name` | binding の表（`b`）、handler ごとに触れる track（`w`）、導出と region の関数 |
| `?isle=h&c=Name&h=N` | handler 1 つ。`(state, props, consts, captures, event)` を受ける |

client かどうかは track か handler の有無で決まり、`explain` の `client` と `reasons` に出ます。handler のない
component は snapshot も client module も作りません。

HTML の印は次のとおりです。`<!--[N-->…<!--]N-->` が track を読むテキストと region、`<!--(N-->…<!--)N-->` が
`@for` の行、`data-isle-b` が動的な属性、`data-isle-on` が handler、`data-isle-c` が行の handler が捕まえた値です。
track を読む `@if` / `@for` は region になり、server module と client module が同じ関数で HTML を作ります。browser
は handler の後、触れた track を読む binding だけを計算し直し、HTML が変わったものだけを差し替えます。`@for` は
key と HTML が変わらない行の DOM を残します。

## 配信量（2026-12-20 に測定）

`examples/counter` の build（Vite 8.3.5）と、旧実装の `examples/counter` の build を比べました。旧 counter は
ボタン 1 つ、新 counter は見出しとボタン 2 つと scope 付きの CSS を持つので、同じ部品ではありません。

| | 旧実装 | 新実装 |
|---|---|---|
| 読み込み時の JS | 1,635 B（gzip 880） | 2,669 B（gzip 1,340） |
| 最初の操作で取得する JS | runtime 4,448 B（gzip 2,149）と handler 85 B | client module 262 B（gzip 202）と handler 71〜81 B |
| 最初の操作までの JS の合計 | 6,168 B（gzip 約 3,120） | 3,002 B（gzip 約 1,630） |
| snapshot 1 つ | 111 B | 72 B |
| mount 1 つの HTML（snapshot 込み） | 321 B（gzip 216） | 512 B（gzip 273） |

新実装の読み込み時の JS は loader 全体で、旧実装は loader を分けて最初の操作で runtime を取りに行く形です。

## 未実装

- veriss での検査。`src/check.mjs` の `checkWithVeriss` は接続点で、veriss-tsrx がつながるまで Unknown を返します。
- component の入れ子、`@switch`、`@try`、server action、Form、loading の戦略。
- `.tsrx` の型検査とエディターの支援（TSRX の Volar mapping を使う予定）。
- handler は module の取得後に走るので、`event.preventDefault()` は効きません（`submit` だけ loader が止めます）。
- region の中の binding は細かく更新せず、region（`@for` なら行）ごと描き直します。
