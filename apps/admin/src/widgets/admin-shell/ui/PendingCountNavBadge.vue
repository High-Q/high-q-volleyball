<script setup lang="ts">
import {
  PendingCountBadge,
  usePendingCount,
} from "@/features/identity-document-pending-badge";

/**
 * 本人確認書類ナビ項目の pending 件数 Badge。
 *
 * 件数取得（usePendingCount）はこのコンポーネントがマウントされた時だけ走る。
 * 本人確認書類の項目を出さない利用者（副幹事）の画面から本人確認書類を
 * 問い合わせないよう、ナビ本体からここへ切り出している（#418）。
 */
const { count } = usePendingCount();
</script>

<template>
  <PendingCountBadge :count="count" />
</template>
