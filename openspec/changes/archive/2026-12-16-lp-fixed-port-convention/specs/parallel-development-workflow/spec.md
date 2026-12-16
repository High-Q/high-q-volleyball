## ADDED Requirements

### Requirement: 開発サーバーの既定ポート

lp / admin / reservation の開発サーバー設定は、メインツリーのポート（lp 5175 / admin 5173 / reservation 5174）を既定値として持つ SHALL。既定値のポートが使用中のとき、開発サーバーは空きポートへ自動で移ってはならず MUST NOT、エラーで起動を止める SHALL。slot では起動時の `--port` 指定が既定値より優先され、slot のポートで起動する SHALL。

#### Scenario: メインで --port 無しで起動する

- **WHEN** 開発者がメインツリーで lp / admin / reservation の開発サーバーを `--port` を付けずに起動する
- **THEN** それぞれ lp 5175 / admin 5173 / reservation 5174 で起動し、lp と admin を同時に起動しても衝突しない

#### Scenario: 既定ポートが使用中

- **WHEN** 既定値のポートを別のプロセスが使用している状態で、開発者が `--port` を付けずに開発サーバーを起動する
- **THEN** 開発サーバーは別のポートへ移らず、ポートが使用中である旨のエラーで起動を止める

#### Scenario: slot で --port を付けて起動する

- **WHEN** 開発者が slot B で `pnpm --filter @high-q/lp dev --port 5375` を実行する
- **THEN** lp は設定の既定値ではなく 5375 で起動する
