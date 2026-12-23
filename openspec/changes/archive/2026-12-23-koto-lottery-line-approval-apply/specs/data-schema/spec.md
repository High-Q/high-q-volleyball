## ADDED Requirements

### Requirement: court_lottery_rounds テーブル
システムは体育館抽選の月ごとの回を記録する `court_lottery_rounds` テーブルを以下の列で定義 MUST する: `id` (UUID PK)、`target_month` (date NOT NULL UNIQUE — 対象月の 1 日)、`status` (text NOT NULL default `pending` — `pending`（返信待ち）/ `approved`（承認済み）/ `declined`（申し込まない）のいずれか。CHECK 制約で限定)、`reply_deadline_at` (timestamptz NOT NULL — 返信の期限)、`list_sent_at` (timestamptz — 最後に一覧を送った時刻)、`decided_at` (timestamptz — 返信を記録した時刻)、`reminded_at` (timestamptz — 再通知した時刻)、`created_at` (timestamptz NOT NULL default now)、`updated_at` (timestamptz NOT NULL default now)。

本テーブルは RLS を有効化 MUST し、`anon` / `authenticated` からの読み書きは許可 MUST NOT（オーナー個人の抽選の状態であり会員に露出しない）。Edge Function / GitHub Actions のジョブは `service_role` で読み書き MUST する。`anon` / `authenticated` / `service_role` の 3 ロールへ明示的に GRANT を定義 MUST する（`service_role` にのみ CRUD を付与し、`anon` / `authenticated` には付与しない）。

#### Scenario: 月ごとに 1 行
- **WHEN** 同じ `target_month` の回を 2 回挿入しようとする
- **THEN** UNIQUE 制約違反となり、回は 1 行のまま

#### Scenario: 状態は 3 つに限る
- **WHEN** `status` に `pending` / `approved` / `declined` 以外の値を入れようとする
- **THEN** CHECK 制約違反となり保存されない

#### Scenario: 会員ロールからの露出禁止
- **WHEN** `anon` または `authenticated` ロールが `court_lottery_rounds` を SELECT しようとする
- **THEN** GRANT / RLS により参照できない

### Requirement: court_lottery_candidates テーブル
システムは体育館抽選の回ごとに通知した候補と申込状況を記録する `court_lottery_candidates` テーブルを以下の列で定義 MUST する: `id` (UUID PK)、`round_id` (UUID NOT NULL — `court_lottery_rounds.id` への FK、回の削除で一緒に削除)、`list_no` (integer NOT NULL — 通知した一覧の番号。1 以上)、`facility_name` (text NOT NULL)、`room_name` (text NOT NULL)、`slot_date` (date NOT NULL)、`time_band` (text NOT NULL — `morning` / `afternoon` / `night` のいずれか。CHECK 制約で限定)、`capacity` (integer NOT NULL — 通知したときの枠数)、`applicants` (integer NOT NULL — 通知したときの応募数)、`recommended` (boolean NOT NULL default false)、`apply_status` (text NOT NULL default `notified` — `notified`（未承認）/ `approved`（承認済み）/ `applying`（申込中）/ `applied`（申込済み）/ `failed`（失敗）のいずれか。CHECK 制約で限定)、`apply_note` (text — 失敗の理由など)、`applied_at` (timestamptz)、`created_at` (timestamptz NOT NULL default now)、`updated_at` (timestamptz NOT NULL default now)。

同じ回の中で番号と枠の一意性を担保するため、`round_id` + `list_no` と、`round_id` + `facility_name` + `room_name` + `slot_date` + `time_band` に、それぞれ UNIQUE 制約を付与 MUST する。

本テーブルは RLS を有効化 MUST し、`anon` / `authenticated` からの読み書きは許可 MUST NOT。Edge Function / GitHub Actions のジョブは `service_role` で読み書き MUST する。`anon` / `authenticated` / `service_role` の 3 ロールへ明示的に GRANT を定義 MUST する（`service_role` にのみ CRUD を付与し、`anon` / `authenticated` には付与しない）。

#### Scenario: 同じ回で番号は重ならない
- **WHEN** 同じ回に同じ `list_no` の候補を 2 回挿入しようとする
- **THEN** UNIQUE 制約違反となり保存されない

#### Scenario: 同じ回で同じ枠は重ならない
- **WHEN** 同じ回に、施設・室場・日付・時間帯が同じ候補を 2 回挿入しようとする
- **THEN** UNIQUE 制約違反となり保存されない

#### Scenario: 回を消すと候補も消える
- **WHEN** `court_lottery_rounds` の行を削除する
- **THEN** その回の候補も削除される

#### Scenario: 会員ロールからの露出禁止
- **WHEN** `anon` または `authenticated` ロールが `court_lottery_candidates` を SELECT しようとする
- **THEN** GRANT / RLS により参照できない
