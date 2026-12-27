# monorepo-workspace Specification

## Purpose
TBD - created by archiving change monorepo-migration. Update Purpose after archive.
## Requirements
### Requirement: ワークスペースルートにpnpm workspaces設定が存在する
リポジトリルートの`pnpm-workspace.yaml`がワークスペースとして`apps/*`と`packages/*`を宣言しなければならない（SHALL）。

#### Scenario: pnpm installがワークスペース全体に対して実行される
- **WHEN** リポジトリルートで `pnpm install` を実行する
- **THEN** `apps/lp`・`apps/admin`・`apps/reservation`・`packages/shared` の依存関係がすべてインストールされる

### Requirement: LPアプリが`apps/lp`に配置される
現在のルートにある`src/`・`public/`・`index.html`・`vite.config.js`が`apps/lp/`以下に配置されなければならない（SHALL）。

#### Scenario: LPアプリのビルドがフィルタコマンドで実行できる
- **WHEN** `pnpm --filter @high-q/lp build` を実行する
- **THEN** `apps/lp/dist/` にビルド成果物が生成される

#### Scenario: LPアプリの開発サーバーが起動できる
- **WHEN** `pnpm --filter @high-q/lp dev` を実行する
- **THEN** Vite開発サーバーがlocalhost上で起動する

### Requirement: admin・reservation・sharedのスケルトンが存在する

`apps/admin/`・`apps/reservation/`・`packages/shared/`・`packages/design-tokens/`・`packages/ui/`・`packages/tailwind-preset/` が各自の `package.json` を持ち、pnpm ワークスペースに認識されなければならない（SHALL）。

#### Scenario: スケルトンパッケージがワークスペースリストに表示される

- **WHEN** `pnpm list -r --depth 0` を実行する
- **THEN** `@high-q/lp`・`@high-q/admin`・`@high-q/reservation`・`@high-q/shared`・`@high-q/design-tokens`・`@high-q/ui`・`@high-q/tailwind-preset` がすべて一覧に表示される

#### Scenario: 新規パッケージが workspace 依存として解決できる

- **WHEN** `apps/admin` または `apps/reservation` の `package.json` で `"@high-q/design-tokens": "workspace:*"`、`"@high-q/ui": "workspace:*"`、`"@high-q/tailwind-preset": "workspace:*"` を宣言し `pnpm install` を実行する
- **THEN** 各 `node_modules` 配下に対応する symlink が作成され、import が解決される

### Requirement: RenderがLPアプリをビルド・配信できる
Renderの設定でRoot Directoryが`apps/lp`に設定され、masterブランチへのマージ後も継続してLPがデプロイされなければならない（SHALL）。

#### Scenario: productionマージ後にRenderが自動デプロイする
- **WHEN** `master`を`production`ブランチにマージする（Renderダッシュボードの設定変更済みであること）
- **THEN** RenderがRoot Directory `apps/lp` をビルドし、LPサイトが正常に表示される

### Requirement: 新規パッケージ `@high-q/tailwind-preset` が `pnpm -r` 系コマンドに追従する

`packages/tailwind-preset` は、ルートで `pnpm -r typecheck` および `pnpm -r test` を実行した際に、自動的に対象に含まれていなければならない（SHALL）。

#### Scenario: ルートからの一括コマンドで対象に入る

- **WHEN** リポジトリルートで `pnpm -r typecheck` を実行する
- **THEN** `@high-q/tailwind-preset` の `typecheck` script が呼び出され、エラーなく通過する

#### Scenario: ルートテストにも組み込まれる

- **WHEN** リポジトリルートで `pnpm -r test` を実行する
- **THEN** `@high-q/tailwind-preset` の vitest 実行が含まれ、エラーなく通過する

### Requirement: 孫依存のセキュリティ脆弱性はルートの依存解決オーバーライドで解消する

いずれかのアプリ／パッケージの `package.json` に直接現れない孫依存（開発ツールチェーン経由の transitive dependency）にセキュリティ脆弱性が報告され、かつアプリケーションコードの変更を伴わずに解消できる場合、ルート `package.json` の `pnpm.overrides` で当該パッケージをパッチ版へ寄せて解消しなければならない（SHALL）。親パッケージの更新のみで脆弱版が解決木から消える場合は親更新を優先し、オーバーライドは親更新で解消できないものに限定しなければならない（SHALL）。オーバーライド先は、現在インストールされているメジャー系統を跨いではならない（SHALL NOT）。同名パッケージが複数のメジャー系統で併存する場合は、脆弱範囲に該当する系統のみを対象とするようバージョン系統を限定したセレクタを用いなければならない（SHALL）。

オーバーライドの下限（range の最小許容版）は、当該脆弱性 advisory の firstPatched 以上に設定しなければならない（SHALL）。既存のオーバーライドが脆弱版を許容する下限のまま放置されている場合は、下限を最新 patched へ引き上げなければならない（SHALL）。下限を firstPatched 未満に置くこと（＝脆弱版の解決を許すこと）をしてはならない（SHALL NOT）。

バンドラまたはランタイム本体（例: vite / vue）に exact peer として版が固定された孫依存は、単独オーバーライドが本体と peer 不整合を起こすおそれがあるため依存解決オーバーライドの対象とせず、当該本体（直接依存）のバージョン更新による連動解消へ委譲しなければならない（SHALL）。この委譲はメジャー更新に限らず、脆弱版を外せる最小のバージョン更新（マイナー／パッチを含む）で行ってよい（MAY）。

適用後は `pnpm-lock.yaml` が更新され、脆弱版が `pnpm why -r` の解決木から消えていること、および全アプリのビルドと全テストが緑であることをもって解消の受け入れ条件とする（SHALL）。

#### Scenario: 孫依存の脆弱性をオーバーライドで解消する

- **WHEN** 開発ツールチェーン経由の孫依存に脆弱性が報告され、ルート `package.json` の `pnpm.overrides` に当該パッケージのパッチ版を追記して `pnpm install` を実行する
- **THEN** `pnpm-lock.yaml` の当該パッケージが指定パッチ版に解決され、該当するセキュリティアラートが解消される

#### Scenario: メジャー系統を跨ぐオーバーライドを行わない

- **WHEN** 同名パッケージが複数のメジャー系統で併存し、その一系統のみが脆弱範囲に該当する
- **THEN** バージョン系統を限定したセレクタで対象系統のみをパッチ版へ寄せ、無関係な旧メジャー系統は元のバージョンのまま保持される

#### Scenario: バンドラまたはランタイム本体に exact peer 固定された孫依存は本体更新へ委譲する

- **WHEN** 孫依存がバンドラまたはランタイム本体（vite / vue 等）に exact peer として版が固定されており、単独オーバーライドが本体との peer 不整合を起こすおそれがある
- **THEN** 当該孫依存は依存解決オーバーライドの対象とせず、本体（直接依存）のバージョン更新（メジャーに限らずマイナー／パッチを含む）で連動解消し、`pnpm why -r` で脆弱版が解決木から消えたことを確認する

#### Scenario: 下限が古い既存オーバーライドは最新 patched へ引き上げる

- **WHEN** 既にオーバーライド済みのパッケージに新たな脆弱性 advisory が報告され、現行の下限がその firstPatched を下回っている
- **THEN** range 構造（セレクタ・上限メジャー境界）は変えずに下限のみを最新 patched へ引き上げ、`pnpm why -r` で脆弱版が解決木から消えたことを確認する

### Requirement: ビルド・テストツールチェーン本体はサポート対象のメジャー版に追随する

ワークスペースが用いるバンドラ（vite）およびテストランナー（vitest）本体にセキュリティ脆弱性が報告され、その解消がパッチ更新や孫依存オーバーライドでは行えずメジャー更新を要する場合、当該ツールをサポート対象のメジャー版へ引き上げなければならない（SHALL）。更新はワークスペース内の全対象パッケージ（アプリおよびパッケージ）を同一のメジャー系統へ揃えて行わなければならず（SHALL）、旧メジャーと新メジャーを併存させたまま完了してはならない（SHALL NOT）。

メジャー更新に伴う破壊的変更への対応は、ビルド・テスト設定 API の追随に限定し、テスト・ビルドの挙動（テスト対象範囲・実行環境・カバレッジ計測方針）を等価に維持しなければならない（SHALL）。バンドラ本体のメジャー更新は、#360 でバンドラ peer に固定されていたため依存解決オーバーライドの対象外とした孫依存の脆弱性を、新しい解決版によって併せて解消しなければならない（SHALL）。

適用後は `pnpm-lock.yaml` が更新され、全アプリのビルド、`pnpm -r test` による全テスト、`pnpm -r typecheck`、Lint、CI 全ジョブが緑であることをもって受け入れ条件とする（SHALL）。

#### Scenario: ツールチェーン本体をメジャー更新して脆弱性を解消する

- **WHEN** バンドラまたはテストランナー本体に、メジャー更新でしか解消できない脆弱性が報告され、対象パッケージ全体をサポート対象のメジャー版へ揃えて更新し `pnpm install` を実行する
- **THEN** `pnpm-lock.yaml` の当該ツールが指定メジャー系統に解決され、該当するセキュリティアラートが解消される

#### Scenario: ワークスペース全体で同一メジャーに揃える

- **WHEN** ワークスペース内の複数パッケージが同一のバンドラ／テストランナーに依存している状態でメジャー更新を行う
- **THEN** 全対象パッケージが同一メジャー系統へ揃えられ、旧メジャーと新メジャーが併存したまま残らない

#### Scenario: バンドラ更新で peer 固定の孫依存アラートが連動解消する

- **WHEN** バンドラ本体をメジャー更新して `pnpm install` を実行する
- **THEN** 従前バンドラの旧メジャーに peer 固定されていた孫依存（依存解決オーバーライドの対象外としていたもの）が、新しい解決版へ更新され該当アラートが解消される

#### Scenario: 破壊的変更への対応で挙動を変えない

- **WHEN** メジャー更新に伴い削除・改名された設定オプションや既定値変更に追随して `vite.config` / `vitest.config` を修正する
- **THEN** テスト対象範囲・実行環境・カバレッジ計測方針は等価に維持され、全アプリのビルドと `pnpm -r test` が緑になる

### Requirement: ビルド・テストツールチェーン本体の脆弱性はパッチ更新で解消できる場合は宣言範囲の下限ごと引き上げる

ワークスペースが直接依存として宣言しているバンドラ（vite）またはテストランナー（vitest）本体にセキュリティ脆弱性が報告され、同一メジャー系統内のパッチ版・マイナー版で修正が提供されている場合、メジャー更新を行わず、当該修正版で解消しなければならない（SHALL）。更新は当該ツールを宣言する全対象パッケージ（アプリおよびパッケージ）の宣言範囲を揃えて行い、宣言範囲の下限を当該脆弱性 advisory の firstPatched 以上へ引き上げなければならない（SHALL）。lockfile の再解決のみで済ませ、宣言範囲の下限を脆弱版を許容するまま残してはならない（SHALL NOT）。直接依存として宣言されているツール本体を、ルートの依存解決オーバーライドで固定して解消してはならない（SHALL NOT）。

適用後は `pnpm-lock.yaml` が更新され、`pnpm why -r` の解決木で当該ツールが修正版以上の単一系統に揃っていること、全アプリのビルド、`pnpm -r test` による全テスト、`pnpm -r typecheck`、Lint、CI 全ジョブが緑であることをもって受け入れ条件とする（SHALL）。

#### Scenario: パッチ版で修正されたツールチェーン本体の脆弱性を解消する

- **WHEN** vite 本体に脆弱性が報告され、同一メジャー系統のパッチ版で修正が提供されている状態で、vite を宣言する全パッケージの宣言範囲の下限を修正版へ引き上げて `pnpm install` を実行する
- **THEN** `pnpm-lock.yaml` の vite が修正版以上の単一系統に解決され、メジャー系統は変わらず、該当するセキュリティアラートが解消される

#### Scenario: 宣言範囲の下限を脆弱版のまま残さない

- **WHEN** ツールチェーン本体の脆弱性を解消する
- **THEN** 当該ツールを宣言する全パッケージの宣言範囲の下限が firstPatched 以上に揃っており、lockfile を再生成しても脆弱版が解決されない

### Requirement: 更新で解消できない孫依存の脆弱性は到達経路を評価し理由を記録して dismiss する

孫依存のセキュリティ脆弱性について、(a) 親パッケージの同一メジャー系統内の更新、(b) 現在のメジャー系統内に修正版があるオーバーライド、のいずれでも脆弱版を解決木から除去できない場合に限り、当該 Dependabot アラートを dismiss してよい（MAY）。dismiss の前に、`pnpm why -r` で脆弱版が残るすべての経路を特定し、各経路について脆弱な機能へ外部（第三者）由来の入力が届くかを評価しなければならない（SHALL）。外部由来の入力が届く経路が 1 つでも残る場合は dismiss してはならず（SHALL NOT）、親パッケージのメジャー更新や代替パッケージへの置き換えを別途検討しなければならない（SHALL）。

dismiss する際は、Dependabot アラート上に、残っている経路・外部入力が届かないと判断した理由・見直しのきっかけ（親パッケージが修正版の系統に対応したとき等）をコメントとして記録し、同じ内容をリポジトリのドキュメントの受容中リスク一覧にも残さなければならない（SHALL）。オーバーライドで現在のメジャー系統を跨いで修正版へ寄せることで、dismiss を避けてはならない（SHALL NOT）。

#### Scenario: 親を更新しても修正版にならない孫依存を dismiss する

- **WHEN** 孫依存の修正版がメジャー違いにしか無く、親パッケージを最新版へ更新しても修正版の系統を受け入れない状態で、`pnpm why -r` で残る全経路が自分たちのソースコード・設定ファイルだけを入力とする開発ツールであることを確認する
- **THEN** 当該アラートを、経路・判断理由・見直しのきっかけのコメント付きで dismiss し、ドキュメントの受容中リスク一覧に同じ内容が記録されている

#### Scenario: 一部の経路だけ更新で直せる場合は直したうえで残りを評価する

- **WHEN** 同名の孫依存が複数の経路から引き込まれ、一部の経路は親の同一メジャー内の更新で修正版に切り替えられる
- **THEN** 直せる経路は親の更新で修正版に切り替えたうえで、残る経路のみを評価対象とし、外部由来の入力が届かない場合に限って dismiss する

#### Scenario: 外部由来の入力が届く経路が残る場合は dismiss しない

- **WHEN** 更新で直せない脆弱版が、実行時に第三者のデータ（外部サイトの HTML・利用者の入力など）を処理する経路に残っている
- **THEN** アラートは dismiss せずに残し、親パッケージのメジャー更新または代替パッケージへの置き換えを別の変更として扱う

### Requirement: 親更新で依存木から消えたパッケージのオーバーライドは削除する

親パッケージの更新によって、ルート `package.json` の `pnpm.overrides` が対象とするパッケージが解決木から完全に消えた場合、当該オーバーライドを削除しなければならない（SHALL）。削除の前に `pnpm why -r` で当該パッケージがどの経路からも解決されていないことを確認しなければならない（SHALL）。解決木に 1 経路でも残る場合は削除してはならず（SHALL NOT）、既存要件どおり下限を最新 patched 以上に保たなければならない（SHALL）。

#### Scenario: 使われなくなったオーバーライドを削除する

- **WHEN** 親パッケージの更新後、オーバーライド対象のパッケージが `pnpm why -r` でどの経路からも解決されていない
- **THEN** 当該オーバーライドをルート `package.json` から削除し、`pnpm install` 後も当該パッケージが解決木に現れない

#### Scenario: 一経路でも残るオーバーライドは削除しない

- **WHEN** 親パッケージの更新後も、オーバーライド対象のパッケージが別の経路から解決されている
- **THEN** オーバーライドは削除せず、下限が最新 advisory の firstPatched 以上であることを確認する

