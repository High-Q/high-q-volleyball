# Tasks: イベント一覧の並び順の既定を期間ごとに切り替える

> **承認ゲート**: Design が承認済みであること。ロジック変更のため TDD（RED→GREEN→REFACTOR）で実装する。

ブランチ: `fix/413-events-list-default-sort-dir`（作成済み）

## 1. テストを先に直す（赤を確認）

- [x] 1.1 `apps/admin/src/features/events-filter/composables/useEventsFilter.spec.ts` に design §5 のケースを追加・更新する
  - URL 指定なし → `period='upcoming'` / `dir='asc'`（既存のまま）
  - `period=this-month` / `last-month` / `past-all` / `all` で `dir` 未指定 → `dir='desc'`（`it.each`）
  - `period=past-all&dir=asc` → `dir='asc'`（明示を尊重）
  - `period=past-all&dir=banana` → `dir='desc'`（不正値は期間の既定へ）。既存の「不正な period / dir / sort」ケースは `period` も不正なので `upcoming` の `asc` のまま
  - `?period=past-all&dir=asc` から `setPeriod('upcoming')` → `dir='asc'` で URL に `dir` なし。`?period=upcoming&dir=desc` から `setPeriod('all')` → `dir='desc'` で URL に `dir` なし（D2）
  - `?period=past-all` から `setSort('date','asc')` → URL `dir=asc`、`setSort('date','desc')` → URL に `dir` なし（D3）
  - `isFiltered`: `?period=past-all` は true（期間による）、`?period=past-all` と `?period=past-all&dir=desc` が同じ状態として扱われる（URL に `dir=desc` が残らないことも確認）
- [x] 1.2 `pnpm --filter @high-q/admin test -- useEventsFilter` で、追加ケースが失敗することを確認する

## 2. 実装

- [x] 2.1 `apps/admin/src/features/events-filter/types.ts` に `defaultDirFor(period: Period): SortDir`（`upcoming` → `asc`、それ以外 → `desc`）を追加し、`FilterState` / `DEFAULT_FILTER` のコメントに期間ごとの既定を書く（`DEFAULT_FILTER.dir` は `asc` のまま = `upcoming` の既定）
- [x] 2.2 `useEventsFilter.ts` の `parseFilter` で、`dir` 未指定・不正値のとき `defaultDirFor(period)` を使う
- [x] 2.3 `serialize` と `isFiltered` の `dir` の比較相手を `defaultDirFor(filter.period)` に変える
- [x] 2.4 `setPeriod` で `dir` を `defaultDirFor(period)` に戻す（`sort` は保つ）
- [x] 2.5 1.2 のテストが緑になることを確認する

## 3. 最終確認

- [x] 3.1 `pnpm -r test` / `pnpm -r lint` / `pnpm --filter @high-q/admin typecheck` が通ることを確認する
- [ ] 3.2 翔太郎くんにローカル確認手順を案内して OK をもらう（verify-locally Skill で URL を確定。「すべて」+ 検索で新しい順・「今後」は古い順・期間切替で戻る・列見出しで切替・リロードで保持）
- [ ] 3.3 OK をもらったら PR を作成し（本文に #413 を紐付け）、CI が緑になるまで見届ける
