## 1. 予約通知の呼び出し（TDD）

- [x] 1.1 `apps/reservation/src/shared/api/reservation-notification.spec.ts` を新規作成する。`identity-document-notification.spec.ts` と同じ構成（`./supabase` を mock、`console.warn` を spy）で、正常系（`send-reservation-notification` を `{ body: { reservationId, eventType } }` で呼ぶ）/ セッション欠落で invoke をスキップ / invoke がエラーを返しても throw しない / invoke が throw しても外に伝搬しない / Edge Function が `{ ok: false, error }` を返したら warn を残す、の 5 ケースを書く（既存の振る舞いの固定なので緑で通ることを確認する）
- [x] 1.2 回帰テストを追加して赤を確認する: 予約 ID に `"abc%o"` を渡し、(a) invoke がエラーを返す場合に `console.warn` の第 1 引数が `"[reservation-notification] invoke failed (ignored)"` と一致し `"%o"` を含まないこと、第 2 引数が `{ eventType, reservationId }`、第 3 引数がエラーであること、(b) `{ ok: false, error: "mail-failed" }` の場合に第 2 引数が `{ eventType, reservationId, error: "mail-failed" }` であること
- [x] 1.3 `reservation-notification.ts` の `console.warn` 4 箇所を「固定の文言 + 文脈のオブジェクト（+ エラー）」の形に直す（D1 / D2）。文言は既存の接頭辞と英文をそのまま使う: `no session; skipping` / `invoke failed (ignored)` / `edge function reported failure` / `threw (ignored)`。1.1・1.2 が緑になることを確認する
- [x] 1.4 1 コミットにする

## 2. 本人確認書類の通知の呼び出し（TDD）

- [x] 2.1 `identity-document-notification.spec.ts` に回帰テストを追加して赤を確認する: ID に `"abc%o"` を渡し、invoke がエラーを返す場合に `console.warn` の第 1 引数が `"[identity-document-pending-notification] invoke failed (ignored)"` と一致し、第 2 引数が `{ identityDocumentId }`、第 3 引数がエラーであること
- [x] 2.2 `identity-document-notification.ts` の `console.warn` 4 箇所を 1.3 と同じ形に直し（`payload.error` は文脈のオブジェクトの `error` に入れる）、既存テストと 2.1 が緑になることを確認する
- [x] 2.3 1 コミットにする

## 3. ドキュメント

- [x] 3.1 `docs/06-品質・セキュリティ/07-ロギング方針.md` の「フロントエンドのログ方針」に小節「外部の値を書式文字列に埋め込まない」を追加する。内容: `console.*` の最初の引数は書式文字列として `%s` / `%o` などが解釈されること、外部の値（URL パラメータ・入力値・API の応答・ID 類）は最初の引数に埋め込まず「固定の文言 + 文脈のオブジェクト」で渡すこと、CodeQL `js/tainted-format-string` がこれを検知すること、Good / Bad のコード例
- [x] 3.2 1 コミットにする（openspec の stage は対象パスを明示する）

## 4. 最終確認

- [x] 4.1 `pnpm -r test` / `pnpm -r typecheck` / `pnpm -r lint` が緑であることを確認する
- [x] 4.2 ローカル動作確認を案内する（verify-locally Skill）: slot B の reservation で予約 → キャンセルを行い、通知メールの呼び出しがこれまでどおり成功する（コンソールに `[reservation-notification]` の警告が出ない）ことを確認する。翔太郎くんの OK を待つ
- [ ] 4.3 PR を作成し、CI（必須 8 チェック + CodeQL）が緑であることを見届ける。PR の CodeQL で新しいアラートが出ていないことも確認する（#20 / #21 が閉じるのは master のスキャン後）
- [ ] 4.4 マージ後、master の CodeQL スキャンでアラート #20 / #21 が Fixed になり、code scanning の open が 0 件になったことを確認する
