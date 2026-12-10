#!/usr/bin/env bash
#
# setup-worktree.sh — 並列開発用の固定 slot (A / B) を用意・切り替えする
#
# 使い方:
#   scripts/dev/setup-worktree.sh <a|b> <issue番号> <slug> [--type=feature|fix|chore] [--force-main] [--open-vscode]
#
# 例:
#   scripts/dev/setup-worktree.sh a 329 add-foo
#   scripts/dev/setup-worktree.sh b 330 fix-bar --type=fix
#   scripts/dev/setup-worktree.sh a 331 add-baz --open-vscode
#
# - slot が無ければ作成し、あれば slot の中でブランチを切り替える (Issue をまたいで使い回す)
# - slot が既に指定ブランチ上なら、切り替えずに設定 (リンク / ウィンドウ名 / pnpm install) だけやり直す
#
# 詳細は docs/03-アーキテクチャ/07-並列開発ガイド.md 参照。

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
REPO_PARENT="$(dirname "$REPO_ROOT")"
REPO_NAME="$(basename "$REPO_ROOT")"

# メインにしかない gitignore 済みのローカル専用ファイル。slot にはメインの実体へのリンクを置く
LOCAL_ONLY_FILES=(".env.local" ".claude/settings.local.json" "supabase/.temp")

usage() {
  cat <<EOF
Usage: $(basename "$0") <a|b> <issue番号> <slug> [--type=feature|fix|chore] [--force-main] [--open-vscode]

Arguments:
  <a|b>           slot 名 (大文字可)
  <issue番号>     GitHub Issue 番号 (数値のみ)
  <slug>          ブランチ名 suffix (kebab-case, [a-z0-9-]+)

Options:
  --type=TYPE     ブランチ prefix (feature|fix|chore, default: feature)
  --force-main    メインリポジトリが master + dirty でも続行する
  --open-vscode   セットアップ完了後に slot を新規 VS Code ウィンドウで開く

Example:
  $(basename "$0") a 329 add-foo
EOF
}

# ---- 引数パース --------------------------------------------------------------
TYPE="feature"
FORCE_MAIN=0
OPEN_VSCODE=0
POSITIONAL=()

for arg in "$@"; do
  case "$arg" in
    --type=*)
      TYPE="${arg#--type=}"
      ;;
    --force-main)
      FORCE_MAIN=1
      ;;
    --open-vscode|--code)
      OPEN_VSCODE=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --*)
      echo "ERROR: 未知のオプション: $arg" >&2
      usage >&2
      exit 1
      ;;
    *)
      POSITIONAL+=("$arg")
      ;;
  esac
done

if [ "${#POSITIONAL[@]}" -lt 3 ]; then
  echo "ERROR: 引数不足 (<a|b> <issue番号> <slug> が必要)" >&2
  usage >&2
  exit 1
fi

SLOT="$(printf '%s' "${POSITIONAL[0]}" | tr '[:upper:]' '[:lower:]')"
ISSUE_NUMBER="${POSITIONAL[1]}"
SLUG="${POSITIONAL[2]}"

# ---- 引数検証 ----------------------------------------------------------------
# slot ごとの固定ポート (メインは admin 5173 / reservation 5174 / lp 5175)
case "$SLOT" in
  a)
    ADMIN_PORT=5273; RESERVATION_PORT=5274; LP_PORT=5275
    ;;
  b)
    ADMIN_PORT=5373; RESERVATION_PORT=5374; LP_PORT=5375
    ;;
  *)
    echo "ERROR: slot は a|b のいずれか (受領: ${POSITIONAL[0]})" >&2
    exit 1
    ;;
esac
SLOT_LABEL="slot $(printf '%s' "$SLOT" | tr '[:lower:]' '[:upper:]')"

if ! [[ "$ISSUE_NUMBER" =~ ^[0-9]+$ ]]; then
  echo "ERROR: Issue 番号は数値のみ (受領: $ISSUE_NUMBER)" >&2
  exit 1
fi

if ! [[ "$SLUG" =~ ^[a-z0-9-]+$ ]]; then
  echo "ERROR: slug は [a-z0-9-]+ のみ (受領: $SLUG)" >&2
  exit 1
fi

case "$TYPE" in
  feature|fix|chore) ;;
  *)
    echo "ERROR: --type は feature|fix|chore のいずれか (受領: $TYPE)" >&2
    exit 1
    ;;
esac

# ---- 前提ツールの確認 (何かを作る前に止める) --------------------------------
MISSING=""
for cmd in git pnpm; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    MISSING="${MISSING} ${cmd}"
  fi
done

if [ -n "$MISSING" ]; then
  cat <<EOF >&2
ERROR: 必要なコマンドが見つかりません:${MISSING}

PATH を確認してください (例: nodebrew 利用時は export PATH="\$HOME/.nodebrew/current/bin:\$PATH")。
slot やブランチは作成・変更していません。
EOF
  exit 1
fi

# ---- メインリポジトリの状態検証 ---------------------------------------------
cd "$REPO_ROOT"

CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [ "$CURRENT_BRANCH" = "master" ]; then
  if ! git diff --quiet || ! git diff --cached --quiet; then
    if [ "$FORCE_MAIN" -ne 1 ]; then
      cat <<EOF >&2
ERROR: メインリポジトリが master かつ未コミット変更ありです。

並列開発では「メインも slot も常に feature ブランチに居る」運用が前提です。
メイン側も先に feature ブランチへ移動するか、変更をコミット/stash してください。

それでも続行する場合は --force-main を付けて再実行してください。
EOF
      exit 1
    else
      echo "WARN: --force-main 指定により master + dirty 状態で続行します" >&2
    fi
  fi
fi

# ---- origin/master 最新化 ----------------------------------------------------
echo "==> git fetch origin"
git fetch origin --quiet

SLOT_PATH="${REPO_PARENT}/${REPO_NAME}-slot-${SLOT}"
BRANCH_NAME="${TYPE}/${ISSUE_NUMBER}-${SLUG}"

# 指定ブランチを checkout している作業場所のパス (無ければ空)
checked_out_at() {
  git worktree list --porcelain \
    | awk -v ref="branch refs/heads/$1" '/^worktree /{path=substr($0, 10)} $0 == ref {print path}'
}

branch_exists() {
  git show-ref --verify --quiet "refs/heads/$1"
}

# ---- 別の作業場所との重複防止 ------------------------------------------------
USED_AT="$(checked_out_at "$BRANCH_NAME")"
if [ -n "$USED_AT" ] && [ "$USED_AT" != "$SLOT_PATH" ]; then
  echo "ERROR: ブランチ '${BRANCH_NAME}' は別の作業場所で使用中です: ${USED_AT}" >&2
  echo "slot やブランチは変更していません。" >&2
  exit 1
fi

# ---- slot の作成 / 切り替え / やり直し ---------------------------------------
ACTION=""
PREV_BRANCH=""
PREV_RESULT=""

if ! git worktree list --porcelain | grep -qxF "worktree ${SLOT_PATH}"; then
  if [ -e "$SLOT_PATH" ]; then
    echo "ERROR: ${SLOT_PATH} は存在しますが worktree ではありません。中身を確認してから移動/削除してください" >&2
    exit 1
  fi

  if branch_exists "$BRANCH_NAME"; then
    echo "==> git worktree add ${SLOT_PATH} ${BRANCH_NAME}"
    git worktree add "$SLOT_PATH" "$BRANCH_NAME"
    ACTION="作成 (既存ブランチを再開)"
  else
    echo "==> git worktree add --no-track -b ${BRANCH_NAME} ${SLOT_PATH} origin/master"
    git worktree add --no-track -b "$BRANCH_NAME" "$SLOT_PATH" origin/master
    ACTION="作成"
  fi
else
  SLOT_BRANCH="$(git -C "$SLOT_PATH" rev-parse --abbrev-ref HEAD)"

  if [ "$SLOT_BRANCH" = "$BRANCH_NAME" ]; then
    ACTION="やり直し (ブランチはそのまま)"
  else
    DIRTY="$(git -C "$SLOT_PATH" status --porcelain)"
    if [ -n "$DIRTY" ]; then
      cat <<EOF >&2
ERROR: ${SLOT_LABEL} に未コミットの変更 / 未追跡のファイルがあります (現在: ${SLOT_BRANCH})

${DIRTY}

commit / 移動 / 削除してから再実行してください。slot やブランチは変更していません。
EOF
      exit 1
    fi

    if branch_exists "$BRANCH_NAME"; then
      echo "==> git switch ${BRANCH_NAME} (${SLOT_LABEL})"
      git -C "$SLOT_PATH" switch "$BRANCH_NAME"
      ACTION="切り替え (既存ブランチを再開)"
    else
      echo "==> git switch --no-track -c ${BRANCH_NAME} origin/master (${SLOT_LABEL})"
      git -C "$SLOT_PATH" switch --no-track -c "$BRANCH_NAME" origin/master
      ACTION="切り替え"
    fi

    # 切り替える前のブランチは、master に取り込み済みなら片付ける
    # (コミットの無いブランチも祖先判定に当たるが、失うものが無いので同じく片付ける)
    if [ "$SLOT_BRANCH" != "HEAD" ]; then
      PREV_BRANCH="$SLOT_BRANCH"
      if git merge-base --is-ancestor "refs/heads/${PREV_BRANCH}" origin/master; then
        # 作成時点 (reflog の最古) から先端が動いていなければ、自前のコミットは無い
        PREV_CREATED_AT="$(git reflog show --format=%H "refs/heads/${PREV_BRANCH}" 2>/dev/null | tail -n 1)"
        if [ -n "$PREV_CREATED_AT" ] && [ "$PREV_CREATED_AT" = "$(git rev-parse "refs/heads/${PREV_BRANCH}")" ]; then
          PREV_RESULT="削除しました (コミットなし)"
        else
          PREV_RESULT="削除しました (マージ済み)"
        fi
        # 祖先判定済みなので -D で消す (-d はメインの HEAD 基準で判定してしまうため)
        git branch -D "$PREV_BRANCH" >/dev/null
      else
        PREV_RESULT="残しています (未マージ)"
      fi
    fi
  fi
fi

# ---- ローカル専用ファイルのリンク (中身は読まない) ---------------------------
LINK_REPORT=""
for rel in "${LOCAL_ONLY_FILES[@]}"; do
  src="${REPO_ROOT}/${rel}"
  dst="${SLOT_PATH}/${rel}"

  if [ ! -e "$src" ]; then
    LINK_REPORT="${LINK_REPORT}  skip  ${rel} (メインに実体なし)"$'\n'
  elif [ -L "$dst" ]; then
    if [ "$(readlink "$dst")" = "$src" ]; then
      LINK_REPORT="${LINK_REPORT}  ok    ${rel}"$'\n'
    else
      LINK_REPORT="${LINK_REPORT}  WARN  ${rel} (別の場所を指すリンクのため触っていません: $(readlink "$dst"))"$'\n'
    fi
  elif [ -e "$dst" ]; then
    LINK_REPORT="${LINK_REPORT}  WARN  ${rel} (slot 側に実ファイルがあるため上書きしていません)"$'\n'
  else
    mkdir -p "$(dirname "$dst")"
    ln -s "$src" "$dst"
    LINK_REPORT="${LINK_REPORT}  link  ${rel} -> ${src}"$'\n'
  fi
done

# ---- VS Code のウィンドウ名 (.vscode は gitignore 済み) ----------------------
VSCODE_SETTINGS="${SLOT_PATH}/.vscode/settings.json"
if [ ! -e "$VSCODE_SETTINGS" ]; then
  mkdir -p "$(dirname "$VSCODE_SETTINGS")"
  printf '{\n  "window.title": "%s"\n}\n' "$SLOT_LABEL" > "$VSCODE_SETTINGS"
  TITLE_REPORT="設定しました (${SLOT_LABEL})"
elif grep -q '"window.title"' "$VSCODE_SETTINGS"; then
  TITLE_REPORT="設定済み (既存の値を維持)"
else
  TITLE_REPORT="WARN: .vscode/settings.json に \"window.title\": \"${SLOT_LABEL}\" を手で追加してください"
fi

# ---- pnpm install ------------------------------------------------------------
echo "==> pnpm install in ${SLOT_PATH}"
(
  cd "$SLOT_PATH"
  pnpm install
)

# ---- VS Code 起動 (任意) -----------------------------------------------------
VSCODE_OPENED=0
if [ "$OPEN_VSCODE" -eq 1 ]; then
  CODE_BIN=""
  if command -v code >/dev/null 2>&1; then
    CODE_BIN="code"
  elif [ -x "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" ]; then
    CODE_BIN="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
  fi

  if [ -n "$CODE_BIN" ]; then
    echo "==> VS Code を新規ウィンドウで起動: ${SLOT_PATH}"
    "$CODE_BIN" -n "$SLOT_PATH"
    VSCODE_OPENED=1
  elif [ -d "/Applications/Visual Studio Code.app" ]; then
    echo "==> VS Code を新規ウィンドウで起動: ${SLOT_PATH}"
    open -na "Visual Studio Code" --args "$SLOT_PATH"
    VSCODE_OPENED=1
  else
    echo "WARN: VS Code が見つからないため --open-vscode をスキップしました" >&2
  fi
fi

# ---- 完了サマリ --------------------------------------------------------------
cat <<EOF

============================================================
✅ ${SLOT_LABEL} セットアップ完了 (${ACTION})

slot:         ${SLOT_PATH}
branch:       ${BRANCH_NAME}
issue:        #${ISSUE_NUMBER}
$([ -n "$PREV_BRANCH" ] && echo "前のブランチ: ${PREV_BRANCH} → ${PREV_RESULT}")

▼ ローカル専用ファイル (メインの実体へのリンク)
${LINK_REPORT}
▼ ウィンドウ名
  ${TITLE_REPORT}

▼ 起動コマンド (cd ${SLOT_PATH} 後 / lp も必ず --port を付ける)
  pnpm --filter @high-q/admin dev --port ${ADMIN_PORT}
  pnpm --filter @high-q/reservation dev --port ${RESERVATION_PORT}
  pnpm --filter @high-q/lp dev --port ${LP_PORT}

▼ アクセス先
  admin:        http://localhost:${ADMIN_PORT}
  reservation:  http://localhost:${RESERVATION_PORT}
  lp:           http://localhost:${LP_PORT}
  (admin/reservation は dev ログインの登録ポート。lp は認証なしで登録不要)

▼ 次のステップ
  1. cd ${SLOT_PATH}
  2. このディレクトリで別の Claude セッションを起動 (同じ slot なら既存セッションを使い回せる)
  3. 最新を取り込みたい時: git fetch origin && git merge origin/master
  4. 次の Issue へ移る時: $(basename "$0") ${SLOT} <issue番号> <slug>

▼ VS Code を別ウィンドウで開きたい時
  $([ "$VSCODE_OPENED" -eq 1 ] && echo "(--open-vscode 指定により起動済み)" || echo "code -n ${SLOT_PATH}")

▼ 注意
  - master を直接 checkout しないこと (メインも slot も feature ブランチ常駐)
  - migration を含む change を 2 並列で走らせないこと (dev Supabase は 1 個)
  - 同一 OpenSpec capability の spec を 2 並列で編集しないこと
  - メインに未追跡の change があれば、コピーではなく slot へ移動すること
============================================================
EOF
