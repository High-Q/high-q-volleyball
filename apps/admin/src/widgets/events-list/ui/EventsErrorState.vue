<script setup lang="ts">
import { computed } from "vue";
import { Button } from "@high-q/ui";
import type { FetchErrorCode } from "@/entities/event";

/**
 * Events 一覧の Error 状態。エラーコード別に文言を出し分け、role="alert" を付与。
 *
 * 関連: openspec/changes/admin-events-list-screen/specs/admin-events-list/spec.md
 *       openspec/changes/admin-events-list-screen/design.md (§3 異常系一覧)
 */

const props = defineProps<{
  errorCode: FetchErrorCode;
}>();

const emit = defineEmits<{ retry: [] }>();

const message = computed<{ title: string; body: string }>(() => {
  switch (props.errorCode) {
    case "NETWORK_ERROR":
      return {
        title: "通信に失敗しました",
        body: "ネットワーク状態を確認して、少し待ってから再試行してください。",
      };
    case "PERMISSION_DENIED":
      return {
        title: "閲覧する権限がありません。",
        body: "権限が変更された可能性があります。管理者に確認してください。",
      };
    case "SERVER_ERROR":
    default:
      return {
        title: "イベントを読み込めませんでした",
        body: "サーバ側で問題が発生しています。少し待ってから再試行してください。",
      };
  }
});

const errCode = computed(() => `ERR · supabase / events.list · ${props.errorCode}`);
</script>

<template>
  <div
    role="alert"
    class="mx-auto my-hq-14 max-w-md rounded-hq-md border border-danger bg-danger-soft px-hq-6 py-hq-8 text-center"
  >
    <h3 class="font-jp-display text-lg text-ink">{{ message.title }}</h3>
    <p class="mt-hq-2 font-jp text-sm text-muted">{{ message.body }}</p>
    <p class="mt-hq-3 font-mono text-xs uppercase tracking-widest text-muted">
      {{ errCode }}
    </p>
    <div class="mt-hq-6">
      <Button variant="primary" size="sm" @click="emit('retry')">
        再試行
      </Button>
    </div>
  </div>
</template>
