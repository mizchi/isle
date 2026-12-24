# ADR 0013: region の中の `@if` と `@for` に印を付け、browser が分岐と key で DOM を対応させる

状態: Accepted（2026-12-24）、実装済み。

## 背景

track を読む `@if` / `@for` は region になり、browser は HTML が変わった region を描き直す。2026-12-24 の a6ded55 で、
同じ分岐の region と key が残る行は DOM を残し、変わった属性と文字だけを書き換えるようにした。input が入力と focus を
保つためである。

region の中の `@if` / `@for`（入れ子の block）は、region の関数が 1 つの HTML として描き、印を持たなかった。a6ded55 は
「入れ子の block があれば作り直す」つもりで、HTML に印があるかで判定していたが、入れ子の block には印がないので判定が
働かず、入れ子の `@for` の行を順番で対応させていた。行を足す、消す、並べ替えると、input の入力が別の項目の行に残る。

## 決めたこと

- region の中（block の中の block）に限り、compiler が HTML に印を書く。server と browser は同じ code で描くので、
  印は両方で同じになる。
  - `@if` / `@switch` / `@try`: 選んだ分岐を `<!--?N-->…<!--/?-->` で囲む（N は分岐の番号。どれも選ばないときは
    `<!--?-->`）。`@try` は本体が 0、`@catch` が 1。
  - `@for`: 全体を `<!--*-->…<!--/*-->` で囲み、各行の前に `<!--=key-->` を置く（`@empty` は `<!--=-->`）。key は
    `encodeURIComponent(型 + ':' + 値)` で、comment に入れられ、等しい key だけが同じ文字列になる。同じ key が 2 回
    出たら、最上位の `@for` と同じく throw する。
- loader は書き換えるとき、兄弟の node を印で block に分ける。
  - 分岐の block は、番号が同じなら中を同じ規則で書き換え、違えば作り直す。同じ tag の input が 2 つの分岐にあっても、
    入力が別の分岐へ移らない。
  - `@for` の block は、行を key で対応させる。残る key の行は中を書き換え、新しい key の行は作る。消えた key の行は
    `place` が取り除く。
- 最上位の region（`<!--[N-->`）と行（`<!--(N-->`）の印はそのまま。印の付かない静的な block（state を読まない）も
  そのまま。

## 代償

- loader が 804 B（gzip 271 B）増えて 5,918 B（gzip 2,574）。
- 入れ子の block の数だけ、HTML に comment が増える（行ごとに `<!--=string%3Aa-->` ほど）。state を読まない最上位の
  block の中の block にも付く（region になるかは中を描いた後で決まるため）。`@try` に `@pending` がある block の中の
  block にも付くが、その block は今は作り直すので、印は使わない。

## 検証

- `e2e/resume.spec.mjs`（`examples/list`）: hint の分岐の中に、項目ごとの input を持つ `@for` と、件数で分かれる `@if`
  （どちらの分岐も input）を置いた。
  - 行を消しても、残った項目の input の入力が残る。並べ替えると、入力は項目と一緒に動き、場所には残らない。
  - 件数が変わって `@if` の分岐が変わると、新しい分岐の input は空。
- loader の 3 つの変更が、それぞれこの e2e で落ちる。印を無視して順番で対応させる、行を順番で対応させる、分岐の番号を
  比べない。
- `test/pending.test.mjs` の 2 件は、`@try` の本体の中の `@for` に印が付いた HTML を期待値にした。
