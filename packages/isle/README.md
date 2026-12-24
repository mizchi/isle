# isle（TSRX の target、作り直し中）

[ADR 0010](../../docs/adr/0010-rebuild-as-tsrx-target.md) の核です。`.tsrx` を `@tsrx/core`（0.13.3 に固定）で parse と
analyze し、server で HTML と snapshot を描き、browser では最初の操作で必要な chunk だけを取得して再開します。旧実装
（リポジトリ直下の `lib/`、`runtime/`、`compiler/`）とはコードを共有しません。

```sh
pnpm --filter isle test            # 単体テスト
pnpm --filter isle test:e2e        # examples を build して Chromium で再開を確かめる
pnpm --filter isle dev:counter     # http://127.0.0.1:4280
node src/cli.mjs check examples/*/*.tsrx      # compiler の診断。あれば exit 1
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
  `@switch`（`@default` はどこに書いても最後に比べる）、`@try { } @catch (e) { }`、async の component の
  `@try { const x = await …; … } @pending { } @catch (e) { }`（下の「読み込み」）、同じ module の component、
  scope 付きの `<style>`。`@try` は block が描画中に throw したら、それまでに書いた HTML を捨てて `@catch` を描く。`<style>` は同じ子の並びとその下を選び、自分を含む要素は選ばない（TSRX の規則）。
- `data-veriss` は既定で HTML から取り除く。`isle({ contracts: 'keep' })` で残す。

これ以外（`@catch` の reset、`@finally`、spread 属性、`ref`、module 直下の文、setup の
他の文）は
位置付きの診断（`E_ISLE_*`）になり、出力を作りません。

## 読み込み

component を `async function` にすると、`@try` の block の先頭の `const` で await できます（ADR 0012）。

- ページには `@pending` が描かれます。block は server では走らず、browser で loader が始まったときに走り、描いたもの
  （throw したら `@catch`）で `@pending` を置き換えます。server action を await すると、その stub が POST します。
- その `@try` は他の block の外に書きます。block、`@pending`、`@catch` は track を読めます。handler がその track の値を変えると、
  `@pending` に戻って block を走らせ直します。先に始めた読み込みが後から終わっても、新しい結果を上書きしません。
- `@try` を直接持つ要素に `data-isle-reload="keep"` を書くと、読み直しの間は `@pending` に戻らず前の結果を残し、その要素に
  `aria-busy="true"` が付きます（`[aria-busy="true"]` で見た目を変えられます）。
- 同じ要素に `data-isle-load="visible"` を書くと、その要素が画面に入ったときに初めて読み込みます。それまでに track が変わっても
  読まず、入ったときの値で読みます。
- `@pending` と block で後ろの要素が動かないことは、その要素に `data-veriss="noshift: …"` を書くと veriss が検査します。

## component の入れ子

同じ module の component と、`import { Card } from './Card.tsrx'` で別の `.tsrx` から import した component を、
`<Counter initial={5} />` のように props 付きで使えます。子の扱いは子の種類で決まり、import したかどうかでは変わりません。

| 子 | 描き方 | 制約 |
|---|---|---|
| handler を持つ（resumable） | 自分の root と snapshot を持ち、id は親の id から作る（`p.1`）。親とは別に再開する | props は親の track を読めない（`E_ISLE_COMPONENT_CAPTURE`）。親が描き直す block の中に置けない |
| handler を持たない | 親の HTML に展開する。props が親の track を読むと親の region になり、client module が子の関数を持つ | 親の track を受けるなら setup を持てない（`E_ISLE_COMPONENT_REGION`） |

spread、`on*`、`key`、`ref`、`children` 属性を component に渡すこと、未定義の component、互いを描く循環は診断です。
Vite plugin は mount から辿れる resumable な component の chunk だけを読み込みます。

`.tsrx` の import は相対 path で書きます。compiler は import 先から先に compile し（`compileModules`）、import 先の
component が resumable か、browser で描き直せるか（pure）を知ってから import 元を compile します。server module は
import 先の server module を import し、browser が描き直す静的な子は import 先の `?isle=pure&c=Name` から取ります。
import 先の scope 付きの CSS は page の `<style data-isle>` に入ります。循環する import（`E_ISLE_IMPORT_CYCLE`）、
無い名前（`E_ISLE_IMPORT_NAME`）、相対でない path（`E_ISLE_IMPORT_PATH`）、読めない import 先（`E_ISLE_IMPORT_UNREADABLE`。
読めない入口は `E_ISLE_MODULE_UNREADABLE`）は診断です。loader は root を component
の名前で探すので、別の module の同じ名前の component が同じ page で再開するときは build が止まります。

## children

component の開始タグと終了タグの間に書いた markup が `children` prop になり、子は `{children}` と書いた位置にそれを
描きます。TSX と同じ書き方なので、`@tsrx/react` の投影で型検査が通ります（`children?: unknown` と宣言する）。

```tsx
<Frame title="Counter">
  <output>{count.value}</output>
  <button type="button" onClick={() => count.value++}>Add</button>
</Frame>
```

渡した markup の更新の持ち主は**親**です。markup の式と handler は親の scope に書かれていて、読む track の値は親の
snapshot にあります。子が持ち主になると、子は親の state を知らないので描き直せません。そのため markup の中の text
や属性は親の binding になり、親の track が変わると、子の DOM の中にあるその部分だけが更新されます。子の要素は
描き直しません。markup に付く scope 付きの CSS も、書いた場所である親の `<style>` のものです。

子の種類で次の制約があります。

- 静的な子: 親の root の中に展開されるので、渡した markup に親の track や handler があってよい。子の props が親の
  track を読むときは、子ごと親の region になり、渡した markup も一緒に描き直す。
- resumable な子: 子の root の中の DOM は子のものなので、渡せるのは静的な markup だけ（親の track を読む、または親の
  handler を持つと `E_ISLE_COMPONENT_CHILDREN`）。server で一度だけ描く。
- 子は `{children}` を 1 回だけ、`@if`、`@for`、`@switch`、`@try` の外に書く（`E_ISLE_CHILDREN_PLACE`）。block の
  中で 2 回描くと親の印が重なり、browser で描き直すと親の表と合わなくなるため。
- `children` は親の compiler が描いた HTML だという印（`Symbol.for('isle.html')`）を持つ値だけを HTML として書く。
  mount の props で渡した文字列は text として escape する。`children="…"` の属性は診断。

## server action と Form

[ADR 0011](../../docs/adr/0011-server-actions.md)。action は `*.server.ts` に `isle/server` の `action(schema, run)` で書き、
`.tsrx` からは form の `action` と handler でだけ使います。

```tsx
import { subscribe } from './newsletter.server.ts';
const send = async (event: SubmitEvent) => {
  const result = await subscribe(event.target as HTMLFormElement);
  message.value = result.ok ? `Subscribed ${result.value.email}` : 'Check the form';
};
<form action={subscribe} onSubmit={send}>…</form>
```

- form は `method="post" action="/__isle/action/<id>"` になり、JavaScript がなくても POST して、server が元のページへ
  303 で戻します。検証で拒んだときは、何を直すかを並べた HTML のページ（422）を返し、元のページへのリンクを付けます。
  各行の field は、form の label（`aria-label`、囲む `<label>`、`for` で指す `<label>` の静的な文字列）で示します。
  ページは build のときに描いたものなので、元のページにエラーを差し込むことはしません。
- handler の chunk は action の module ではなく stub（`isle/remote`）を import します。action の module は browser に
  届きません。
- handler が action に form を渡すと、submit のときの値を送ります。handler は module が届いてから走るので、その間に
  書き換えた値は送りません。
- server（`handleAction`）は、他の origin からの POST を 403 にし、FormData を schema で
  厳密に decode して検査してから `run` を呼びます。失敗は 422 と `{ field, code }` の一覧で、値やエラーの文面は返しません。
- form の中の input、textarea、select は、`name` の field から制約を属性として受けます（`maxLength` → `maxlength`、
  `minLength` が 1 以上 → `required` と `minlength`、number → `type="number" required` と `min`、`max`、`step`、email →
  `type="email"`、boolean → `type="checkbox"`）。browser が求める入力と server の検査が揃い、制約を二重に書きません。
  schema にない `name` は `E_ISLE_ACTION_FIELD`、schema が付ける属性を自分で書くと `E_ISLE_ACTION_ATTRIBUTE` です。schema は
  `.server.ts` を実行せずに読むので、`action({ … }, run)` の object literal（または top-level の const）に literal で書きます。
  読めなければ `E_ISLE_ACTION_SCHEMA` です。
- string と number の field は `optional: true`（空なら `undefined`、`required` を付けない）か `multiple: true`（同じ名前の
  値を配列で受ける。checkbox の組や `<select multiple>`。個数は `minItems`、`maxItems`）にできます。
- それ以外の場所で action の名前を使うと `E_ISLE_ACTION_PLACE`、`method` の併記は `E_ISLE_ACTION_FORM` です。

`vite build` は、client の出力（`dist`）の隣の `dist-server/actions.mjs` に、ページが使う action だけを集めた server 用の
module を出します。client の出力は file として配信されるので、その中には置きません。自分の server では、その `handle` を
他の route より先に呼びます。

```js
import { handle } from './dist-server/actions.mjs';
// action への POST なら Response、それ以外の request なら undefined
const response = (await handle(request)) ?? serveStatic(request);
```

認可と、action が自分で行う検査（登録済みかどうか、field 間の一致など）は `run` に書きます。`run` の第 2 引数には
`request` と、server が request から作る context が入ります。

```ts
export const remove = action({ id: { type: 'string' } }, async ({ id }, { user }) => {
  if (!user) return deny('unauthenticated');   // 401
  if (!(await canEdit(user, id))) return deny(); // 403
  if (await locked(id)) return invalid([{ field: 'id', code: 'locked', message: 'is locked' }]); // 422
  return removeItem(id);
});
```

context は production では `createActionHandler(actions, { context: request => ({ user: ... }) })`（`actions` は
`dist-server/actions.mjs` から）で、dev と preview では Vite plugin の `actionContext` で作ります。型は
`declare module 'isle/server' { interface ActionContext { user?: User } }` で宣言します。

dev は action を source から、preview はこの module から読みます。`examples/newsletter` が例です（`e2e/actions.spec.mjs`、
`test/actions-build.test.mjs`）。

## 早い操作

`index.html` の head に、loader が届く前の event を capture で溜める短い script を入れます。loader は自分の listener
を付けてから溜めた event を順に流すので、client module が届く前のクリックも失われず、1 回ずつ反映されます
（`e2e/early-events.spec.mjs`）。`submit` だけは溜めるときに `preventDefault` します。

## レイアウトの検査

`isle layout <file.tsrx> [Component…]` は、veriss-tsrx の isle 方言で各 component の状態を展開し、veriss で viewport の
幅ごとに検査します。`@for` の item は値として読み、track で切り替わる分岐はそれぞれ状態になります。exit は verified で
0、violated で 1、Unknown で 3 です。Unknown は合格ではなく、誤りが見つかったわけでもないので、別の値にしています。

```sh
pnpm exec isle layout examples/counter/Counter.tsrx
```

検査の option は `veriss-tsrx --target isle` の既定と同じです（border-box、UA の margin なし、16px の既定の font size）。
component の `<style>` は source から読みます。isle の compiler が scope を付けた CSS は class 名が TSRX と違うので渡しません。
scope が付く要素は、isle の出力と veriss-tsrx の状態で同じであることを counter で確かめました。

Vite plugin では `isle({ check: checkWithVeriss })`（`isle/check`）で build の gate になり、verified 以外で build が止まります。
import 先の component は要約で検査するので、要約を変えない CSS の誤り（tsrx の compiler が消す規則など）は親の検査に
出ません。そのため、判定が依存した component（`dependencies`）をそれぞれ単体でも検査し、置き場所によらない誤り
（`W_CSS_*`、`E_CSS_*`、`E_CONTRACT_SYNTAX`）だけを、その module の行で報告に加えます。単体の検査のほかの結果
（main や h1 がない、親が与えない幅での違反）は、親の検査が置き場所で判定するので加えません。gate を通った build でも、
警告があれば Vite の log に出します（結果の `warnings`）。
2026-12-21 の時点で、counter、list、choice、resume は verified です。それぞれ、壊した対照が violated になることも確かめて
います（counter では操作の列を 200px に固定すると E_LAYOUT_TRACKS、output の前に状態で出入りする段落を置くと
E_LAYOUT_NOSHIFT）。nested（同じ module の子 component）も verified です。別の module から import した子は、veriss がその module を読み、子を一つずつ要約してから、親が子に与える幅と
渡す children を要約と照合します（veriss の ADR 0031）。`isle layout` と Vite plugin の `check` は import 先を読む
`resolve` を渡し、`checkWithVeriss` の結果の `dependencies` に、判定が依存した子の要約（file、component、fingerprint）が
並びます。children を描く Frame は、渡される children が「viewport - 16px」の幅に収まることを義務として報告し、その
義務は Page の側で検査されます。2026-12-23 の時点で、modules の Page は verified です（veriss を 99ffed41 に上げて
Unknown がなくなりました。どの変更で消えたかは切り分けていません）。inbox（別の module の Stat を noshift の toolbar に
置く）も verified です。親の `list-style: none` が、list item を持たない子への差として Unknown になっていたのを、veriss の
93218ef3 で直しました（Stat を 480px の列に広げた対照は violated）。children の Page も、veriss を df9b0fbd に上げて verified になりました。Toggle は children を grid の item として受け、
`grid-template-columns: minmax(0, 1fr)` で列の幅を item に依らないものにしています（veriss の #293。この宣言を外すと
Unknown に戻ります）。feed（ADR 0012）も verified です。`@pending` の後ろの段落の noshift は、`@try` を高さ固定の枠に
入れて保っています（枠を外すと E_LAYOUT_NOSHIFT）。その段落はリンクを含みます。色を書かないリンクは、veriss を 406a916b に上げて
ブラウザーの既定の色（未訪問 #0000ee）で判定されるようになりました（veriss の #298）。それまではコントラストが Unknown で、build が通りませんでした。
この版から veriss 本体は git 依存のときに install で `dist/` を build するので、root の `pnpm-workspace.yaml` の `allowBuilds` で
その commit を許可しています（pin を上げたら key の commit も変える）。
veriss が判定できるように、操作の行は inline に並べず grid にしています（inline の行は font なしでは baseline が
分からず Unknown になります）。

## 型検査

`isle check` は isle の compiler の診断だけを見ます。TypeScript の型は TSRX の `tsrx-tsc`（`@tsrx/typescript-plugin`）
で検査します。投影は isle の `isle/tsrx` で、TSRX を TSX にし、`@try` や `@for` の補助の型を `isle/tsrx-types` から、
JSX の型を `isle/jsx-runtime` から取ります。React も `@types/react` も要りません。TypeScript 7 では `tsrx-tsc` が
native の `tsc` を `--runExternalCode` で動かし、`.tsrx` は `@tsrx/content-mapper` で読むので、tsconfig の top level に
`contentMappers` が要ります（TypeScript 5.9 と 6 はこの key を無視し、`plugins` の経路で読みます）。

```json
{
  "tsrx": { "compiler": "isle/tsrx", "platform": "web" },
  "contentMappers": [{ "package": "@tsrx/content-mapper", "extensions": [".tsrx"] }],
  "compilerOptions": {
    "strict": true, "noEmit": true, "module": "preserve", "moduleResolution": "bundler",
    "allowImportingTsExtensions": true, "jsx": "preserve", "jsxImportSource": "isle",
    "plugins": [{ "name": "@tsrx/typescript-plugin" }]
  }
}
```

この package の `tsconfig.examples.json` がこの形で、`test/typecheck.test.mjs` が examples を検査します。

2026-12-24 に typescript 7.1.2、`@tsrx/typescript-plugin` 0.7.28、`@tsrx/content-mapper` 0.1.6 で確かめました。
- examples の `.tsrx` 15 file すべてが通り、検査が読む file に React のものはありません。typescript 6.0.3 でも同じです。
- 型の誤り 6 つが `.tsrx` の元の行で出ます（`test/fixtures/typecheck`）。`string` への `number` の代入、handler での
  `number` の track への `string` の代入、未定義の名前、`@for` の item の型の誤り、`@try` の block で await した値の型の
  誤り、`@catch` の `unknown` の値の property。`index i` は number です。
- 2026-12-23 までは `@tsrx/react` の投影を借りていました（`"compiler": "@tsrx/react"` と `@types/react`）。同じ 6 つの誤りは
  どちらの投影でも同じ行・同じ文で出ます。`JSX.Element` が `any` なのは、その投影が `@catch` の描くものを `ReactNode`
  と照合するためで、借りる構成のままでも通るように残しています。isle の compiler は markup を値として使うことを
  `E_ISLE_JSX_VALUE` で拒むので、`any` で失うものはありません。
- HTML の要素の属性は、HTML の仕様の属性名、`data-*`、`aria-*`、`GlobalEventHandlersEventMap` の event の handler
  （`onKeyDown` でも `onKeydown` でもよい。compiler は名前を小文字にする）だけを受け付けます。綴りの誤り（`onClik`、`clas`）は
  TS2322 になり、TypeScript が近い名前を示します。form の `action` は server action も受け付けます。SVG、MathML、
  カスタム要素など `HTMLElementTagNameMap` にない tag の属性は見ません。属性の値は、`class` 以外は文字列・数・真偽値です。
- エディターでは、TypeScript 6.0.3 の tsserver に `@tsrx/typescript-plugin` を読ませた構成で、`.tsrx` の診断、hover の
  型、補完、定義への移動が元の位置で動くことを確かめました（tsserver を直接動かして）。TypeScript 7 の language server では
  確かめていません。

`@tsrx/solid` の投影は `@for` の index を `Accessor<number>` にするので、`index i` を数として使う isle の file が通りません。
`@solidjs/compiler` の `projectTsrxForTypecheck` は native binding の experimental な API で、Solid の意味で投影します。

## 出力

| 出力 | 中身 |
|---|---|
| server module | `Component(props, { id })` が HTML と snapshot の `<script type="isle/s">` を返す |
| `?isle=client&c=Name` | binding の表（`b`）、handler ごとに触れる track（`w`）、導出と region の関数 |
| `?isle=h&c=Name&h=N` | handler 1 つ。`(state, props, consts, captures, event)` を受ける |
| `?isle=pure&c=Name` | setup も handler も持たない component の描画関数。別 module の client module が import する |

client かどうかは track か handler の有無で決まり、`explain` の `client` と `reasons` に出ます。handler のない
component は snapshot も client module も作りません。

HTML の印は次のとおりです。`<!--[N-->…<!--]N-->` が track を読むテキストと region、`<!--(N-->…<!--)N-->` が
`@for` の行、region の中の `<!--?N-->…<!--/?-->` と `<!--*-->…<!--/*-->` が選んだ分岐と `@for`（行の前に `<!--=key-->`）、
`data-isle-b` が動的な属性、`data-isle-on` が handler、`data-isle-c` が行の handler が捕まえた値です。
track を読む `@if` / `@for` は region になり、server module と client module が同じ関数で HTML を作ります。browser
は handler が track に書いた次の microtask と handler の終わりに、触れた track を読む binding だけを計算し直し、HTML が
変わったものだけを差し替えます。async の handler が `await` の前に書いた値（送信中の表示など）は、待つ間に出ます。
`items.value.push(…)` のような書き換えは、遅くとも handler の終わりに出ます。`@for` は key が残る行の DOM を、`@if` は同じ分岐の
DOM を残し、HTML が変わった属性と文字だけを書き換えます。そのため、行の番号や件数の表示が変わっても、中の input は入力と focus
を保ちます。分岐が変わったときは作り直します。region の中の `@if` / `@for` には、選んだ分岐と行の key を表す印が付き
（`<!--?N-->`、`<!--*-->`、`<!--=key-->`、ADR 0013）、同じ規則で分岐ごと・key ごとに書き換えます。

## 配信量（2026-12-20 に測定）

`examples/counter` の build（Vite 8.3.5）と、旧実装の `examples/counter` の build を比べました。旧 counter は
ボタン 1 つ、新 counter は見出しとボタン 2 つと scope 付きの CSS を持つので、同じ部品ではありません。

| | 旧実装 | 新実装 |
|---|---|---|
| 読み込み時の JS | 1,635 B（gzip 880） | 2,966 B（gzip 1,460）と HTML の中の capture script 284 B |
| 最初の操作で取得する JS | runtime 4,448 B（gzip 2,149）と handler 85 B | client module 262 B（gzip 202）と handler 71〜81 B |
| 最初の操作までの JS の合計 | 6,168 B（gzip 約 3,120） | 約 3,580 B（gzip 約 1,850、capture script 込み） |
| snapshot 1 つ | 111 B | 72 B |
| mount 1 つの HTML（snapshot 込み） | 321 B（gzip 216） | 512 B（gzip 273） |

2026-12-23 に同じ方法（Node の `zlib.gzipSync`）で測り直すと、新実装の読み込み時の JS は 3,372 B（gzip 1,640）、capture
script は 331 B でした（client module と handler は同じ）。
同じ日に async の component の読み込み（ADR 0012）を足した後は 3,657 B（gzip 1,742）です。async の component を
持たないページも、この 285 B（gzip 102 B）を読み込みます。
2026-12-24 に track を読む block の読み直しを足した後は 3,996 B（gzip 1,857）です（さらに 339 B、gzip 115 B）。
`data-isle-reload="keep"` を足した後は 4,140 B（gzip 1,920）です（さらに 144 B、gzip 63 B）。
`data-isle-load="visible"` を足した後は 4,311 B（gzip 1,994）です（さらに 171 B、gzip 74 B）。
region の DOM を残して書き換えるようにした後は 5,114 B（gzip 2,303）です（さらに 803 B、gzip 309 B）。
入れ子の block を印で対応させた後は 5,918 B（gzip 2,574）です（さらに 804 B、gzip 271 B）。

新実装の読み込み時の JS は loader 全体で（入れ子の root を飛ばす処理と、溜めた event を流す処理を含む）、旧実装は loader を分けて最初の操作で runtime を取りに行く形です。

## 未実装

- server action の policy の宣言（ADR 0011 の「今回入れなかったもの」）。
- TypeScript 7 の language server でのエディターの支援は確かめていません。属性の値の型は要素ごとに見ません（`type` の値など）。
- handler は module の取得後に走るので、`event.preventDefault()` は効きません（`submit` だけ loader が止めます）。
- `@try` に `@pending` がある block は、読み直すたびに作り直します（`data-isle-reload="keep"` でも、中の input の入力は残りません）。
