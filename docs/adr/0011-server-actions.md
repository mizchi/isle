# ADR 0011: server action を `*.server.ts` に書き、form と handler から呼ぶ

状態: Accepted（2026-12-23）。最初の段階を `packages/isle` に実装した。

## 背景

ADR 0010 は、server action と schema / Form を核の後に一つずつ足すとした。旧実装の設計（`docs/forms.md`、
`docs/schema-contracts.md`、`docs/security-boundaries.md`）は、専用の DSL で schema、view、policy、非同期検証まで
持つ。TSRX の target では module 直下に書けるのは import、型、component だけなので、同じ DSL は持ち込めない。

## 判断

### 1. action は `*.server.ts` の export

```ts
// newsletter.server.ts
import { action } from 'isle/server';
export const subscribe = action({
  email: { type: 'string', minLength: 3, maxLength: 120, format: 'email' },
  weekly: { type: 'boolean' },
}, async ({ email, weekly }, { request }) => ({ email, weekly }));
```

- file 名が `.server.ts`（`.mts`、`.js`、`.mjs`）で終わる module の export を action とする。compiler はその module を
  読まず、名前だけで決める。
- schema は field ごとの `string` / `number` / `boolean` と、HTML の制約に対応する規則（minLength、maxLength、pattern、
  format: 'email'、min、max、integer）。旧実装の Schema IR の共通部分で、sameAs、equals、optional、配列、object は
  まだ持たない。未知の規則、正規表現でない pattern は `action()` の呼び出しで throw する。

### 2. `.tsrx` では form の `action` と handler からだけ使う

```tsx
import { subscribe } from './newsletter.server.ts';
const send = async (event: SubmitEvent) => {
  const result = await subscribe(event.target as HTMLFormElement);
  message.value = result.ok ? 'Subscribed' : 'Check the form';
};
<form action={subscribe} onSubmit={send}>…</form>
```

- `<form action={subscribe}>` は `method="post" action="/__isle/action/<id>"` になる。JavaScript がなくても form は
  action に POST し、server は送ってきたページへ 303 で戻す。`method` を併記すると `E_ISLE_ACTION_FORM`。
- handler の中では呼び出せる。handler の chunk は action の module ではなく、`./newsletter.server.ts?isle=action&n=subscribe`
  を import し、Vite plugin はそこに `isle/remote` の stub（`fetch` で POST するだけ）を返す。action の module は
  browser に届かない（e2e で、読み込んだ script に module の文字列がないことを確かめる）。
- それ以外の場所（テンプレートの式、属性、setup の値）は `E_ISLE_ACTION_PLACE`。namespace import は
  `E_ISLE_ACTION_IMPORT`。
- id は module の root からの path と export 名の hash（16 桁）。ページに server の file の配置を出さない。
- 送信中の表示は track で書く（`pending.value = true` を `await` の前に）。loader は handler の track への書き込みを
  次の microtask で DOM に出すので、action を待つ間に表示が変わる（2026-12-23 に追加。e2e で、応答を止めた間に
  表示と button の disabled が出ることを確かめる）。

### 2a. form の input は schema から制約を受ける

（2026-12-23 に追加）form の `action` が action のとき、その中の input、textarea、select は `name` の field から属性を受け
る。browser の検証と server の検査を揃え、制約を一か所に書くため。

- `minLength` が 1 以上なら `required` と `minlength`（空の値は `minlength` を満たすので `required` も要る）、`maxLength` は
  `maxlength`、`pattern` は input の `pattern`。number は空なら server で `type` の issue になるので `required`、`type="number"`
  に `min`、`max`、`step`（integer なら 1、それ以外は any。既定の 1 は小数を拒み、server より厳しくなる）。email は
  `type="email"`、boolean は `type="checkbox"`。
- schema にない `name` は `E_ISLE_ACTION_FIELD`（server が unknown で拒むため）。schema が付ける属性を自分で書くと
  `E_ISLE_ACTION_ATTRIBUTE`、type が field と食い違うのも同じ。`name` が式の input、form の外の input、子 component の中の
  input は見ない。
- compiler は `.server.ts` を実行しないので、graph が import 先を parse して schema を静的に読む。schema と各 field は
  object literal か top-level の const で、値は literal。読めない schema の form は `E_ISLE_ACTION_SCHEMA`。`compile` を
  単独で呼んだとき（schema を渡さないとき）は属性を足さない。

### 2b. form は submit のときの値で送る

（2026-12-23 に追加）handler は module が届いてから走るので、`subscribe(event.target)` がその時点の form を読むと、
submit の後に書き換えた値が送られる（e2e で再現した。handler の chunk の取得を止めている間に入力を変えると、変えた後の
値が届いた）。loader は submit の event のときに `new FormData(form, submitter)` を取り、handler が走る間だけ form を key に
`globalThis[Symbol.for('isle.forms')]` の WeakMap に置く。`isle/remote` は form を渡されたらそれを送る。loader が届く前の
submit は、event を溜める inline script が同じ時点で値を取って event に付ける。

### 2c. 認可と、action が自分で行う検査は `run` に書く

（2026-12-23 に追加）isle は session を持たず、schema は input の属性のために静的に読める形を保つ。そのため認可と、
非同期の検証や field 間の検証は宣言にせず、`run` の中のコードで書き、その結果を返す道具だけを用意する。

- context: `run(input, { ...context, request })`。context は server の側が request から作る（`createActionHandler(actions,
  { context })`、Vite plugin の `actionContext`）。`request` は context で上書きできない。context を作る関数が throw したら
  500 の `internal` で、action は呼ばない。型は利用者が `interface ActionContext` を宣言のマージで広げる。
- `deny(reason)`: `unauthenticated` は 401、`forbidden`（既定）は 403。JSON は `{ ok: false, error }`、JavaScript のない form
  には見出しと戻るリンクだけの HTML のページ。成功の 303 とは区別する。
- `invalid(issues)`: schema の issue と同じ 422 と `{ ok: false, issues }`。issue は `{ field, code, message? }` で、
  JavaScript のない form のページでは `message` を（なければ `code` を）文にする。形が違えば `invalid()` が throw する。
- `deny` と `invalid` の印は `Symbol.for`。dev では Vite が action の module と一緒に `isle/server` を別の instance で読み、
  preview と production では build の bundle が自分の copy を持つので、plugin の `handleAction` と同じ symbol でないと
  ただの値として 200 で返ってしまう（dev のテストで実際にそうなった）。

### 2d. optional と multiple

（2026-12-23 に追加）string と number の field に `optional: true` か `multiple: true` を書ける（両方は書けない）。

- optional: 送られない、または空の値は `undefined` で、制約を検査しない。input に `required` を付けない（HTML の
  `minlength` も空の値には効かないので、browser と server が揃う）。型は `T | undefined`。
- multiple: 同じ名前の値をすべて配列で受け、各値に制約を当てる（issue の code は field ごとに一度）。個数は `minItems`、
  `maxItems`。送られなければ空の配列（何も選ばない checkbox の組は何も送らない）。select には `multiple` を付け、
  checkbox と radio には文字列の制約を付けない。型は `T[]`。`remote` に record を渡すと、配列は値ごとの entry になる。
- `pattern` の RegExp は、それを使う instance が持っていなければその場で作る。dev と preview では action を作る instance
  と post に答える instance が違い、作った側の WeakMap は答える側から見えない（`pattern` を持つ field で 500 になった）。

### 3. server は decode と検査を自分で行う

`isle/server` の `handleAction(request, action)` は Web 標準の Request から Response を作る。Vite plugin は dev と
preview でこれを `POST /__isle/action/<id>` に繋ぐ。

production 用に、`vite build` は client の出力（`dist`）の隣の `dist-server/actions.mjs` に module を出す（2026-12-23 に
追加）。entry の module が import する action を id で引く `actions` と、`createActionHandler(actions)` で作った
`handle(request)` を export する。

- client の出力の中には置かない。そこは file として配信されるので、action の code が URL で読めてしまう。
- `handle` は action の path 以外には `undefined` を返し、server は他の route に進む。id は own property だけを引く。
- preview はこの module で答える。dev は従来どおり、今の module の graph から id で action を探して source から読む。
- 依存の package は SSR の build の既定どおり external にし、bundle しない（server に node_modules がある前提）。

- 他の origin からの POST（`Origin` が違う、または `Sec-Fetch-Site: cross-site`）は 403。form は他のサイトからも
  POST できるため。
- FormData を schema で厳密に decode する。各 field はちょうど一つ（checkbox は有無で true / false）、余分な名前、
  file、重複、`Number()` が受け付ける空白・16 進・Infinity・-0 は issue。issue は `{ field, code }` だけで値を含めない。
- browser の検証を信用しない。検査を通ったときだけ action を呼ぶ。失敗は 422（JSON では `{ ok: false, issues }`）。
- action が throw したら 500 と `internal` だけを返し、エラーの文面は server の log にだけ出す。
- `Accept: application/json` には `{ ok: true, value }` を、それ以外（JavaScript のない form）には同じ origin の
  Referer への 303 を返す。
- JavaScript のない form（`Accept` に `text/html`）を検証で拒んだときは、422 で HTML のページを返す（2026-12-23 に
  追加）。各 issue を「field: 直す内容」の文（`must be at least 3 characters` など、schema の値を入れる）で並べ、
  同じ origin の Referer へのリンクを付ける。送られた値は出さず、field の名前（未知の field では送られた名前）は
  escape する。isle のページは build のときに描くので、元のページにエラーを差し込む形にはしない。browser の戻る
  操作は入力を残すので、リンクの横にそう書く。`Accept` に `text/html` がないもの（curl など）には従来どおり text。

## 今回入れなかったもの

- policy の宣言（action ごとの guard など）と isle 側の session。全 action で同じ前置きが増えたら考える。
- schema の宣言としての相関（sameAs など）。相関は `run` の中で `invalid()` を返す。
- 子 component の中の input の検査。form の中に直接書いた input だけを見る。
- JavaScript のない form のエラーのページの文面を変えること、英語以外の言語。

## 検証

- `test/server.test.mjs`: decode と各規則、422 で action を呼ばないこと、303 の戻り先が同じ origin だけのこと、他の
  origin・他の method・未知の action・throw する action の扱い、schema の誤りの throw。
- `test/actions.test.mjs`: form の展開、handler の stub の import（別名の import を含む）、browser の module が action
  の module を import しないこと、各診断。
- `e2e/actions.spec.mjs`（`examples/newsletter`）: handler からの呼び出しでページが再読み込みされずに結果が出ること、
  script に action の module の文字列がないこと、browser の検証を外した入力を server が field と code で拒むこと、
  JavaScript なしで POST と 303 が起きること、JavaScript なしで server が拒んだ入力に直す内容のページが出て、リンクで元の
  ページに戻れること。
- `e2e/actions.spec.mjs` の 2 件: handler の chunk の取得、または loader の取得を止めた間に入力を変えても、submit のときの
  値が送られること。
- `test/server.test.mjs` の 3 件と `test/action-context.test.mjs`: context が `run` に届き request を上書きできないこと、
  context の失敗が 500 になること、`deny` の 401 / 403 とページ、`invalid` の 422 とページ、dev と preview の両方で
  plugin の `actionContext` が届くこと。`e2e/actions.spec.mjs` で、登録済みの email を action が `invalid` で拒むこと。
- `test/action-fields.test.mjs`: 各 field の属性（region の中の input を含む、browser の描き直しでも同じ）、const で書いた
  field、各診断。`e2e/actions.spec.mjs` で、input に属性が出て `maxlength` を超えて入力できないこと。
- `test/actions-build.test.mjs`: build が `dist-server/actions.mjs` を出し、その id が HTML の form と一致し、`handle` が
  POST に答え、action の code が `dist` のどの file にもないこと。
- `examples/newsletter` は veriss の build の gate で verified。

## 追記: エラーのページで label を使う（2026-12-24）

JavaScript のない form を検証で拒んだときのページで、field を名前ではなく form の label で示す。

- compiler が、action を持つ form の中の field ごとに label を読む。順に、`aria-label`、field を囲む `<label>`、
  field の id を `for` で指す `<label>`。静的な文字列だけを使い（label の中の field は除き、空白は 1 つにまとめる）、
  式を含む label、`aria-labelledby`、同じ名前の field が違う label を持つ場合（radio や checkbox の組）は読まない。
- 同じ action に post する form が複数あるときは、すべての form で同じ label の field だけを残す。どの form から来た
  post かを server は区別しないので、form によって違う名前を出さないため。
- build は `dist-server/actions.mjs` から `labels`（action の id ごと）を export し、`handle` に渡す。dev と preview の
  server も同じ label を使う。自前の server は `createActionHandler(actions, { labels })` で渡す。
- label を読めない field と、schema にない field（送られた名前）は、これまでどおり名前で示す。JSON の応答の `field`
  は名前のまま。
- 検証: `test/actions.test.mjs`（読む規則と、form によって違う label を捨てること）、`test/server.test.mjs`（label で
  示し、未知の field は名前、escape すること）、`test/actions-build.test.mjs`（build の `labels` と `handle`）、
  `test/action-context.test.mjs`（dev と preview）、`e2e/actions.spec.mjs`（JavaScript なしのページに `Email: …`）。
  dev と preview で label を渡さない変更は、どちらも `test/action-context.test.mjs` で落ちる。
