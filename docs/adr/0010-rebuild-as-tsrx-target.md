# ADR 0010: TSRX の target として作り直し、契約と検査を veriss に寄せる

状態: Accepted（2026-12-20）。

## 背景

2026-11-13 の実装は、検査の側と記述の側の両方で、目的からずれている。

検査の側では、isle は veriss の前身の `packages/css-verifier` と Z3 を抱えている。veriss で進んだもの（`data-veriss` の
契約、フォントから求めるテキスト寸法、3 ブラウザーでの照合）が入っていない。テキストの寸法は信頼する仮定のままで、
長さや文字をテンプレートに宣言する手段がない。

記述の側では、同じことに書き方が 2 つある。114 個の `.isle` で数えた。

| 対象 | 書き方 A | 書き方 B |
|---|---|---|
| event | `event toggle(e: EventSnapshot<MouseEvent>) {…}` と `on:click={toggle}`（19 ファイル、53 行） | 要素の中の `on click { … }`（14 ファイル、34 行） |
| noshift | 要素の `@noshift` | `layout` の `ensures { noshift ".action"; }` |
| props | `(title: string)` | `({ title }: { title: string })` |

`layout` の block には、CSS の宣言に見えて CSS ではないもの（`inline-size: 160px..640px;`）と、文
（`space map = ".map";`、`overlay ".controls" within map;`）が混ざる。自分のテンプレートの要素を文字列の selector で
指していて、テンプレートの要素がすでに持つ同一性を使っていない。profile（`SafeGrid`、`PositionedGrid`）が文法の
keyword なので、表現を増やすたびに文法を変える必要がある。

表現力も足りない。props は必須の `string`、`number`、`boolean` だけで、省略、既定値、リテラルの union を書けない。
server action の本文は `return await op(grant, …)` の形だけ。独自言語なので、import、型の共有、エディターの支援がない。

## 参考にしたもの

[TSRX](https://github.com/tsrx-org/tsrx)（TypeScript Render Extensions、MIT）は、TypeScript に文として書く
テンプレートを足した言語で、parser と analyzer（`@tsrx/core`）が framework に依らない AST を作り、target ごとの
compiler（`@tsrx/react`、`@tsrx/solid`、`@tsrx/ripple` など）がそれを各 framework のコードへ変換する。
[Ripple](https://github.com/Ripple-TS/ripple) は TSRX の target の一つで、独自の runtime を持つ。

2026-12-20 に `@tsrx/core` 0.13.3 で次を parse し、`JSXIfExpression`、`JSXForExpression`、`JSXStyleElement`（CSS も
parse 済み）の node が得られることを確かめた。

```tsx
import { track } from 'isle';

export function List({ items }: { items: { id: string; title: string }[] }) @{
  let open = track(false);
  const toggle = () => { open.value = !open.value; };

  <section class="list" data-veriss="host: fill 320px 960px">
    @if (open.value) { <p>open</p> } @else { <p>closed</p> }
    <ul>
      @for (const item of items; index i; key item.id) {
        <li data-veriss="max-length: 40">{item.title}</li>
      } @empty { <li>none</li> }
    </ul>
    <button type="button" onClick={toggle} data-veriss="noshift: toggle">toggle</button>
    <style>.list { display: grid; }</style>
  </section>
}
```

`@switch (mode) { @case 'a': { … } @default: { … } }`（`JSXSwitchExpression`）と
`@try { … } @pending { … } @catch (e, reset) { … }`（`JSXTryExpression`）も parse できる。

## 判断

### 1. コンポーネントは TSRX で書き、isle は TSRX の target になる

`.isle` 言語と MoonBit の parser をやめる。入力は `.tsrx` で、`@tsrx/core` の `parseModule` と `analyzeTsrx` を
通した AST を、isle の target compiler が resumable な出力（SSR の HTML、snapshot、handler ごとの chunk）へ変換する。
`@tsrx/solid` と同じ形の package を isle の中に置く。

TSRX に乗る理由は次のとおり。

- 旧 `.isle` で書き方が割れていたところが、TSRX では一つに決まっている。event は `onClick={fn}`、props は
  TypeScript の引数の型、分岐と反復は `@if`、`@for`（`index`、`key`、`@empty`）、`@switch`、`@try`。
- テンプレートの制御構文が JS の式ではなく専用の node なので、isle が状態を列挙するときに式を解釈して分岐を探す
  必要がない。key は `@for` の文法の一部になる。
- `<style>` は旧 `.isle` と同じく component の中に書け、scope 付きになる。CSS は parse 済みで渡ってくる。
- TS の型、import、エディターの支援（Volar の mapping、VS Code の拡張）を TSRX のものとして使える。

reactivity は Ripple の形に合わせる。`track(value)` が保存する値、`track(() => …)` が純粋な導出、読み書きは
`.value`。component の本文（`@{ … }` の setup）は SSR で一度だけ実行し、browser では再実行しない。これは
isle の「初期化を browser で繰り返さない」と同じ意味で、Ripple が本文を mount ごとに実行するのとは違う。API は
`isle` から import し、Ripple の runtime は使わない。

部分集合の外（`effect`、setup に許さない文、class、動的な tag など）は、isle の target がエラーにし、暗黙の
実行時処理へ逃がさない。TSRX の構文として正しくても、isle が resume できないものは位置付きの診断にする。

### 2. 契約は veriss と同じ `data-veriss` で書く

`layout SafeGrid {…}`、`@noshift`、`ensures { noshift … }` をやめ、すべて `data-veriss` の宣言にする。

| 旧 | 新 |
|---|---|
| `layout SafeGrid { requires { inline-size: 320px..960px; … } }` | root に `data-veriss="host: fill 320px 960px"` |
| `@noshift` / `ensures { noshift ".action"; }` | `data-veriss="noshift: action"` |
| （なし。テキストの寸法は信頼する仮定） | `data-veriss="max-length: 40; chars: '…'; lines: 1"` |

要素の同一性は、selector の文字列ではなく、`data-veriss` を書いた要素そのものになる。文法は veriss が持ち、isle は
独自の契約の文法を持たない。

### 3. 検査は veriss に任せ、veriss に TSRX の adapter を足す

`packages/css-verifier`、Z3、ContractIR / LayoutIR / ObligationIR を削除する。veriss に `veriss-tsrx` を足し、
`@tsrx/core` の AST から状態を展開して `analyzeStates` へ渡す。`@if` と `@switch` は分岐ごと、`@for` は 0、1、2 件と
`@empty`、`@try` は本体、`@pending`、`@catch` のそれぞれを状態にする。scope 付きの `<style>` は、TSRX が付ける
hash の class と合わせて読む。

adapter は isle に依らず、React、Solid、Ripple のどの target の `.tsrx` も読める。target によって変わる意味
（class の書き方、属性の値の扱い）は、veriss-solid の Solid 1.x と 2.0 のように target ごとの方言として分ける。
`PositionedGrid` の space / overlay に当たる検査は veriss にまだない。必要になった時点で veriss 側に足す。

### 4. コンパイラは TypeScript で書く

parser は `@tsrx/core` を使う。MoonBit の compiler frontend と有限モデルの一部はやめる。配信する runtime は
ES2023 と標準の DOM / ESM のままで、MoonBit / Wasm は含めない。`@tsrx/core` は beta（0.13.x）なので版を完全に
固定し、上げるときは isle と veriss-tsrx のテストを通してから上げる。

### 5. 核から作る

最初の段階で作るのは次だけにする。

1. component、props、`track`、handler、`@if`、`@for`（key 付き）、scope 付きの `<style>`
2. SSR の HTML、保存する値の snapshot、handler ごとの遅延 chunk、最初の操作での resume と細かい DOM 更新
3. 最小の Vite plugin（entry と mount、SSR の差し込み位置）
4. veriss-tsrx での検査（build の gate）

`@switch`、`@try`、server action と schema / Form、widget（Web Components）、resource の寿命管理、loading の戦略、
playground は、核が固まってから一つずつ足す。旧実装は `main` の履歴に残し、作り直しは `rebuild/tsx` で進める。
核が examples の counter と control-flow 相当を動かせた時点で `main` に置き換える。

### 6. client の区別、handler、production の `data-veriss`（2026-12-20 に決定）

- **client は推論する。** `track` か handler を持つ component を client（browser で再開する）とし、持たないものは
  HTML だけにする。旧実装の「明示する」原則は変えるので、どちらになったかはコンパイラの `explain` で必ず見せる。
- **handler は inline と名前付きの両方を許す。** `onClick={() => …}` に加え、setup の `const toggle = () => …` も
  書ける。名前は chunk の名前と診断に使う。setup に許す文は、`track`、関数の `const` 宣言、値の `const` 宣言
  （props と定数から求まるもの）だけにする。
- **production の HTML から `data-veriss` を既定で取り除く。** 実行時の `veriss/runtime` で layout shift を noshift
  の名前に結び付ける利用者のために、Vite plugin の option で残せるようにする。

## 検証

- TDD で進める。target compiler は入力の `.tsrx` と期待する出力（HTML、snapshot、chunk の対応）を単体テストで
  固定する。
- resume は Playwright で確かめる。SSR の HTML を開き、操作して DOM が更新されること、初期化を繰り返さないこと
  （setup が browser で実行されないこと）を観測する。
- 配信量は HTML、snapshot、loader、handler の chunk を分けて記録し、旧実装の counter と比べる。
- veriss-tsrx は veriss の規約どおり、展開した状態を `@tsrx/solid` か `@tsrx/react` で実際に描いた DOM と比べる
  e2e を置く。examples の各 component で `verified` / `violated` / `unknown` を確かめ、violated の例は直した版と
  対にする。
