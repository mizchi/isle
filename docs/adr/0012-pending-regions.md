# ADR 0012: `@try` の非同期の本体を browser で走らせ、`@pending` の領域を予約として検査する

状態: Accepted（2026-12-23）。「決めたこと」は案のとおり。初版の実装は「実装」に書く。

## 背景

isle のページは build のときに描く。request のときのデータを描く手段がなく、`@pending` は今 `E_ISLE_TRY_PENDING` で
拒んでいる。server action の送信中の表示は track で書けるが、表示が変わる領域の大きさが保たれることは検査されていない。
旧実装の ADR 0004 は、非同期の表示の各段階（loading、ready、error）の内容が予約した領域に収まり、周りが動かないことを
検査する案だった（未実装）。veriss の tsrx adapter は `@try` の本体、`@pending`、`@catch` をそれぞれ状態として検査する
（ADR 0010）。

## 案

### 1. `@try` の本体に `await` を書けるようにし、本体は browser で走らせる

```tsx
@try {
  const items = await listItems();        // server action（または任意の async 関数）
  <ul>@for (const item of items; key item.id) { <li>{item.title}</li> }</ul>
} @pending {
  <p class="loading">Loading…</p>
} @catch (error) {
  <p class="error">Could not load.</p>
}
```

- build のときの HTML には `@pending` を描く。本体の module は、loader が始まったときに取得して走らせ、終わったら region を
  本体の HTML（throw したら `@catch`）に差し替える。
- isle は「最初の event まで component の code を走らせない」ことを前提にしてきた。`await` を含む `@try` を持つ component
  だけはこれが崩れ、本体の chunk を読み込みのときに取りに行く。その component の配信量に本体の分が加わる。
- server action を `@try` の本体から呼べるようにする（今は handler の中だけ）。読み出しに POST を使うので HTTP の cache は
  効かない。読み出し専用の `query`（GET）は後で考える。

### 2. 始める時機は既定で読み込みのとき、`visible` を選べる

`@try` に属性のような指定を置けないので、`data-isle-load="visible"` を `@try` を囲む要素に書く案と、compiler の
option にする案がある。既定は loader の開始時。

### 3. veriss で `@pending` と本体の領域を予約として検査する

- `@pending`、本体、`@catch` の各状態で、region を囲む要素の大きさと、その後ろの要素の位置が変わらないことを noshift の
  契約（`data-veriss="noshift: …"`）で検査する。今の noshift の比較を、この 3 状態に当てる。
- 本体の大きさはデータに依存する（`@for` の行数など）。上限のない内容は Unknown になるので、予約する側は高さを固定して
  overflow させるか、内容の大きさの契約（ADR 0003）を書く必要がある。Unknown を verified に変えない。
- browser での切り替えの時系列（遅い応答、CSS の適用順）は初版では扱わず、状態ごとの比較までとする。

## 決めたこと

1. **本体は browser で走らせる。** request のときに server で描くこと（SSR）はしない。build のときに描いた HTML を配る
   構成を変えない。
2. **読み出しは server action（POST）を使う。** GET の `query` は、cache が要る場面が出てから考える。本体は任意の async
   関数を await してよい。
3. **始める時機は loader の開始時だけにする。** `visible` などの指定は、書き方を含めて後で決める。
4. **予約の検査は必須にしない。** noshift の契約を書いたときだけ検査し、ないときに警告は出さない。

## 実装

- `async` の component の `@try` の block は、先頭に `const` の宣言を置き、その初期値で await できる。宣言した名前は
  block の markup で読める。
- server と build の HTML は、region の marker の中に `@pending` を描き、root に `data-isle-a` を付ける。block は server
  で走らないので、action も呼ばれない。async の component は、handler がなくても snapshot を書く。
- client module は block を描く async 関数を `a` として export する。action はその stub（`?isle=action`）を import する。
  loader は開始時に `[data-isle-a]` の root ごとに client module を取り、各関数の結果で `@pending` を置き換える。throw
  したら、それまでに書いた HTML を捨てて `@catch` を描く。event の queue とは別に走るので、event はデータを待たない。
- 初版では、この region は track を読まない（`E_ISLE_TRY_PENDING_READ`）、他の block の中に置かない
  （`E_ISLE_TRY_PENDING_PLACE`）、client の子を含まない。await はこの block の宣言だけに書く（`E_ISLE_AWAIT`）。
  `@pending` は async の component に書き（`E_ISLE_TRY_PENDING`）、async の component はこの `@try` を持つ
  （`E_ISLE_ASYNC`）。
- veriss では、block（await した値は不明）、`@pending`、`@catch` がそれぞれ状態になる。後ろの要素に
  `data-veriss="noshift: …"` を書くと、block が `@pending` より高いところで反例付きの violated になり、高さを固定した
  枠に入れると verified になる（veriss PR #294 で確かめた）。

## 入れないもの（初版）

- streaming の SSR、request のときの server での描画。
- `@catch` の `reset`（再試行）、`@finally`。
- 切り替えの時系列の検査（ADR 0004 の後半、旧 ADR 0005）。
