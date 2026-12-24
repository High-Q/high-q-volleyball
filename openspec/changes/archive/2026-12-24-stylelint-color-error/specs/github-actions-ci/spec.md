## MODIFIED Requirements

### Requirement: static-checks ジョブが構造ルール検査を CI で並列実行する

ワークフローは `static-checks` ジョブを持たなければならない（SHALL）。`static-checks` ジョブは `needs: install` を宣言し（SHALL）、`install` 完了後に他の typecheck / lint / test / build / e2e と並列で起動しなければならない（SHALL）。本ジョブは以下の step を実行しなければならない（SHALL）:

1. `service_role` 文字列の grep 検査（`apps/*/src/` 配下に出現したら fail）
2. `dependency-cruiser` の依存方向検証（違反で fail）

各 step は非ゼロ終了で job を fail させなければならない（SHALL、別要件で warning として定義された step を除く）。stylelint は本ジョブではなく `lint` ジョブで実行する（static-rule-enforcement の stylelint 要件を参照）。

#### Scenario: static-checks が install を needs に持つ
- **WHEN** `.github/workflows/ci.yml` の `jobs.static-checks` を読み込む
- **THEN** `needs: install` が含まれる

#### Scenario: static-checks が他ジョブと並列に起動する
- **WHEN** install が成功した後の挙動を観察する
- **THEN** typecheck / lint / test / build / e2e / static-checks が同時刻に起動する

#### Scenario: service_role grep step が fail で job fail
- **WHEN** `apps/reservation/src/foo.ts` に `service_role` 文字列がある状態で CI が走る
- **THEN** static-checks job が fail する
