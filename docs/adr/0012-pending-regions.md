# ADR 0012: `@try` の非同期の本体を browser で走らせ、`@pending` の領域を予約として検査する

状態: Proposed（2026-12-23）。判断が要る点は「決めること」にまとめた。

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

## 決めること

1. **本体をどこで走らせるか。** 案は browser。代わりに request のときに server で描く（SSR）なら、isle に request の
   ときの描画を足すことになり、今の「build のときに描いた HTML を配る」構成が変わる。
2. **読み出しの手段。** 案は server action（POST）の再利用。GET の `query` を最初から足す選択もある。
3. **始める時機の指定の書き方。** 囲む要素の `data-isle-load` か、compiler の option か。
4. **予約の検査を必須にするか。** `@pending` を持つ region に noshift の契約がなければ、警告にするか、何もしないか。

## 入れないもの（初版）

- streaming の SSR、request のときの server での描画。
- `@catch` の `reset`（再試行）、`@finally`。
- 切り替えの時系列の検査（ADR 0004 の後半、旧 ADR 0005）。
