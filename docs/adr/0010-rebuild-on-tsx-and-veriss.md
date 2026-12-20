# ADR 0010: TSX の部分集合と veriss で作り直す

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

## 判断

### 1. コンポーネントは TSX の部分集合で書く

`.isle` 言語と MoonBit の parser をやめる。Solid の方言に寄せた TSX の部分集合を、isle のコンパイラが解析して
resumable な出力を作る。

```tsx
import { createSignal, createMemo } from 'isle';

export function Counter(props: { initial: number }) {
  const [count, setCount] = createSignal(props.initial);
  const doubled = createMemo(() => count() * 2);
  return (
    <section class="counter" data-veriss="host: fill 320px 960px">
      <h2>Counter</h2>
      <output aria-live="polite" data-veriss="noshift: total; max-length: 9; chars: '0123456789 /'">
        {count()} / {doubled()}
      </output>
      <button type="button" onClick={() => setCount(count() + 1)}>Increment</button>
      <button type="button" onClick={() => setCount(props.initial)}>Reset</button>
    </section>
  );
}
```

Solid の方言にする理由は 2 つある。

- Solid のコンポーネントは一度だけ実行され、signal の読み手だけが更新される。これは isle の「初期化を browser で
  繰り返さない」「動的な部分だけに更新コードを作る」と同じ形で、`createSignal` が保存する値、`createMemo` が純粋な
  導出、`on*` の関数が遅延 chunk の境界にそのまま対応する。
- veriss-solid が Solid の TSX（`<Show>`、`<For>`、`<Switch>`、`class`、`classList`）をすでに読めるので、レイアウトの
  検査をすぐに使える。

TS の型、import、エディターの支援は TypeScript のものをそのまま使う。部分集合の外（`createEffect`、任意の
component 本文の文、class、cast、動的な tag など）は、コンパイラが位置付きのエラーにし、暗黙の実行時処理へ逃がさない。
handler の中では import した関数を呼べる。その関数は handler の chunk から import される。

API は `isle` から import する。名前と意味は Solid に合わせるが、Solid の実行時ライブラリは使わない。veriss-solid
は制御構文を `solid-js` から import したときだけ読むので、`isle` を同じ扱いにする変更を veriss に入れる。

### 2. 契約は veriss と同じ `data-veriss` で書く

`layout SafeGrid {…}`、`@noshift`、`ensures { noshift … }` をやめ、すべて `data-veriss` の宣言にする。

| 旧 | 新 |
|---|---|
| `layout SafeGrid { requires { inline-size: 320px..960px; … } }` | root に `data-veriss="host: fill 320px 960px"` |
| `@noshift` / `ensures { noshift ".action"; }` | `data-veriss="noshift: action"` |
| （なし。テキストの寸法は信頼する仮定） | `data-veriss="max-length: 40; chars: '…'; lines: 1"` |

要素の同一性は、selector の文字列ではなく、`data-veriss` を書いた要素そのものになる。文法は veriss が持ち、isle は
独自の契約の文法を持たない。production の HTML からは `data-veriss` を取り除く（配信量のため。既定で有効）。

### 3. 検査は veriss に任せる

`packages/css-verifier`、Z3、ContractIR / LayoutIR / ObligationIR を削除する。isle のコンパイラが作る状態の展開を
veriss-adapter-core の `analyzeStates` へ渡すか、veriss-solid でソースを直接検査する。どちらにするかは、veriss-solid
が isle の部分集合を Unknown なしで読めるかを実装の最初に測って決める。`PositionedGrid` の space / overlay に当たる
検査は veriss にまだない。必要になった時点で veriss 側に足す。

### 4. コンパイラは TypeScript で書く

入力が TSX なので、parser は `@babel/parser`（veriss の adapter と同じ）を使う。MoonBit の compiler frontend と
有限モデルの一部はやめる。配信する runtime は ES2023 と標準の DOM / ESM のままで、MoonBit / Wasm は含めない。

### 5. 核から作る

最初の段階で作るのは次だけにする。

1. component、props、`createSignal`、`createMemo`、`on*` の handler、`<Show>`、`<For>`（key 付き）
2. SSR の HTML、保存する値の snapshot、handler ごとの遅延 chunk、最初の操作での resume と細かい DOM 更新
3. 最小の Vite plugin（entry と mount、SSR の差し込み位置）
4. veriss での検査（build の gate）

server action と schema / Form、widget（Web Components）、resource の寿命管理、loading の戦略、playground は、核が
固まってから一つずつ足す。旧実装は `main` の履歴に残し、作り直しは `rebuild/tsx` で進める。核が examples の
counter と control-flow 相当を動かせた時点で `main` に置き換える。

### 6. client の区別、handler、production の `data-veriss`（2026-12-20 に決定）

- **client は推論する。** `createSignal` か `on*` の handler を持つ component を client（browser で再開する）とし、
  持たないものは HTML だけにする。旧実装の「明示する」原則は変えるので、どちらになったかはコンパイラの `explain`
  で必ず見せる。
- **handler は inline と名前付きの両方を許す。** `onClick={() => …}` に加え、component 本文の
  `const inc = () => …` も書ける。名前は chunk の名前と診断に使う。本文に許す文は、signal、memo、関数の `const`
  宣言と、最後の `return` だけにする。
- **production の HTML から `data-veriss` を既定で取り除く。** 実行時の `veriss/runtime` で layout shift を noshift
  の名前に結び付ける利用者のために、Vite plugin の option で残せるようにする。

## 検証

- TDD で進める。コンパイラは入力の TSX と期待する出力（HTML、snapshot、chunk の対応）を単体テストで固定する。
- resume は Playwright で確かめる。SSR の HTML を開き、操作して DOM が更新されること、初期化を繰り返さないこと
  （component の本文が browser で実行されないこと）を観測する。
- 配信量は HTML、snapshot、loader、handler の chunk を分けて記録し、旧実装の counter と比べる。
- veriss の検査は、examples の各 component で `verified` / `violated` / `unknown` を確かめ、violated の例は直した版と
  対にする。
