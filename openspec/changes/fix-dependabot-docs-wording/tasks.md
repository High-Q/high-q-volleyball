## 1. docs の修正

- [x] 1.1 `docs/03-アーキテクチャ/03-インフラ・CICD構成.md` の「Dependabot アラートの扱い」で、#424 で足した 1 行の「マージ後に open へ戻して fixed に閉じるのを確かめる」を「dismiss 済みのアラートは、脆弱版が依存から消えると dismiss のまま自動で fixed になる（開き直しは要らない）。マージ後に fixed になったことを確かめ、ならなければ `pnpm why -r` で残っている経路を調べる」に直す
- [x] 1.2 同じ節の手順 1 の「解決木から消えるなら」を「依存から消えるなら」に直す
- [x] 1.3 `grep -rn 解決木 docs openspec/specs .claude CLAUDE.md` で、spec（Sync で直る）以外に残っていないことを確かめる

## 2. 確認・コミット

- [x] 2.1 `openspec validate fix-dependabot-docs-wording --strict` が通ることを確かめる
- [x] 2.2 docs と change を 1 コミットにする（openspec の stage は対象パスを明示する）
- [x] 2.3 セキュリティレビューの判定: ドキュメントと spec だけのため対象外（`docs/03-アーキテクチャ/05-開発ワークフロー.md`「[4.5]」の対象外の例「ドキュメントだけ」）。PR 本文に理由とあわせて書く
- [x] 2.4 画面の変更が無いので、ローカルの動作確認は無し。docs の差分を翔太郎くんに見てもらい、OK を待つ

## 3. PR・出荷

- [ ] 3.1 PR を作成し、`gh pr checks --watch` で CI の必須チェックの緑を確かめる
- [ ] 3.2 Sync（`openspec archive` で spec に反映）のあと、`grep -rn 解決木 docs openspec/specs` が 0 件であることを確かめる
