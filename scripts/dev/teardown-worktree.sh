#!/usr/bin/env bash
#
# teardown-worktree.sh — slot (A / B) そのものとローカルブランチを安全に削除する
#
# 使い方:
#   scripts/dev/teardown-worktree.sh <a|b> [--force]
#
# 例:
#   scripts/dev/teardown-worktree.sh a
#   scripts/dev/teardown-worktree.sh b --force
#
# 普段の Issue 切り替えでは使わない (setup-worktree.sh が slot 内でブランチを切り替える)。
# slot を丸ごと片付けたい時だけ使う。
#
# 詳細は docs/03-アーキテクチャ/07-並列開発ガイド.md 参照。

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
REPO_PARENT="$(dirname "$REPO_ROOT")"
REPO_NAME="$(basename "$REPO_ROOT")"

usage() {
  cat <<EOF
Usage: $(basename "$0") <a|b> [--force]

Arguments:
  <a|b>           削除する slot 名 (大文字可)

Options:
  --force         未マージ / 未コミット変更ありでも強制削除する

Example:
  $(basename "$0") a
  $(basename "$0") b --force
EOF
}

# ---- 引数パース --------------------------------------------------------------
FORCE=0
POSITIONAL=()

for arg in "$@"; do
  case "$arg" in
    --force)
      FORCE=1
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

if [ "${#POSITIONAL[@]}" -lt 1 ]; then
  echo "ERROR: slot 名 (a|b) が必要" >&2
  usage >&2
  exit 1
fi

SLOT="$(printf '%s' "${POSITIONAL[0]}" | tr '[:upper:]' '[:lower:]')"

case "$SLOT" in
  a|b) ;;
  *)
    echo "ERROR: slot は a|b のいずれか (受領: ${POSITIONAL[0]})" >&2
    exit 1
    ;;
esac
SLOT_LABEL="slot $(printf '%s' "$SLOT" | tr '[:lower:]' '[:upper:]')"

# ---- 対象 slot 特定 ----------------------------------------------------------
cd "$REPO_ROOT"

SLOT_PATH="${REPO_PARENT}/${REPO_NAME}-slot-${SLOT}"

if ! git worktree list --porcelain | grep -qxF "worktree ${SLOT_PATH}"; then
  echo "ERROR: ${SLOT_LABEL} は存在しません: ${SLOT_PATH}" >&2
  exit 1
fi

# 対象ブランチ名を取得
BRANCH_NAME="$(git -C "$SLOT_PATH" rev-parse --abbrev-ref HEAD)"

if [ -z "$BRANCH_NAME" ] || [ "$BRANCH_NAME" = "HEAD" ]; then
  echo "ERROR: ${SLOT_LABEL} のブランチを特定できません: ${SLOT_PATH}" >&2
  exit 1
fi

# ---- マージ済み検証 ----------------------------------------------------------
# origin/master の祖先かで判定する (git branch --merged の出力照合は、別の作業場所で
# checkout 中のブランチに付く "+" 接頭辞で誤判定するため使わない)
git fetch origin --quiet

MERGED=0
if git merge-base --is-ancestor "refs/heads/${BRANCH_NAME}" origin/master; then
  MERGED=1
fi

if [ "$MERGED" -eq 0 ]; then
  if [ "$FORCE" -ne 1 ]; then
    cat <<EOF >&2
ERROR: ブランチ '${BRANCH_NAME}' は origin/master にマージされていません。

未マージのまま削除すると作業を失う可能性があります。
本当に削除する場合は --force を付けて再実行してください。

  scripts/dev/teardown-worktree.sh ${SLOT} --force
EOF
    exit 1
  else
    echo "WARN: --force 指定により未マージブランチを削除します: ${BRANCH_NAME}" >&2
  fi
fi

# ---- slot 削除 ---------------------------------------------------------------
echo "==> git worktree remove ${SLOT_PATH}"
if [ "$FORCE" -eq 1 ]; then
  git worktree remove --force "$SLOT_PATH"
else
  git worktree remove "$SLOT_PATH"
fi

# ---- ローカルブランチ削除 ----------------------------------------------------
# 祖先判定済み / --force 指定済みなので -D で消す (-d はメインの HEAD 基準で判定してしまうため)
echo "==> git branch -D ${BRANCH_NAME}"
git branch -D "$BRANCH_NAME"

# ---- 完了サマリ --------------------------------------------------------------
cat <<EOF

============================================================
✅ ${SLOT_LABEL} teardown 完了

slot:         ${SLOT_PATH} (削除済み)
branch:       ${BRANCH_NAME} (削除済み)
merged:       $([ "$MERGED" -eq 1 ] && echo "yes" || echo "no (--force)")
============================================================
EOF
