<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { MemberId } from "@high-q/shared";
import { Badge, Button } from "@high-q/ui";
import Skeleton from "@/shared/ui/Skeleton.vue";
import AlertDialog from "@/shared/ui/AlertDialog.vue";
import AlertDialogContent from "@/shared/ui/AlertDialogContent.vue";
import AlertDialogHeader from "@/shared/ui/AlertDialogHeader.vue";
import AlertDialogFooter from "@/shared/ui/AlertDialogFooter.vue";
import AlertDialogTitle from "@/shared/ui/AlertDialogTitle.vue";
import AlertDialogDescription from "@/shared/ui/AlertDialogDescription.vue";
import { useMemberRoleAssign } from "../composables/useMemberRoleAssign";

/**
 * 会員詳細シートの「運営ロール」セクション（#418）。
 *
 * 4 状態: Loading（Skeleton）/ Error（再読込）/ 割り当てなし（任命）/ 副幹事（解除）。
 * 任命・解除は AlertDialog の確認を経て確定する。対象が管理者の場合は
 * 何も描画しない（管理者は全権限を持つため割り当て対象にしない）。
 * 表示条件（roles.assign を持つか）は呼び出し側（MemberDetailSheet）が判定する。
 *
 * spec: openspec/changes/admin-staff-role/specs/admin-members-list/spec.md
 */

const props = defineProps<{
  memberId: MemberId;
  memberName: string;
  adminMemberId: MemberId | null;
}>();

const emit = defineEmits<{
  /** 任命・解除で状態が変わった時。一覧のロールバッジ更新用 */
  roleChanged: [];
}>();

const memberIdRef = computed<MemberId | null>(() => props.memberId);
const adminMemberIdRef = computed<MemberId | null>(() => props.adminMemberId);
const { status, targetIsAdmin, isStaff, saving, load, assignStaff, revokeStaff } =
  useMemberRoleAssign(memberIdRef, adminMemberIdRef);

const confirmOpen = ref(false);
/** true = 任命 / false = 解除 */
const pendingAssign = ref(true);

function requestChange(assign: boolean): void {
  pendingAssign.value = assign;
  confirmOpen.value = true;
}

function cancelConfirm(): void {
  confirmOpen.value = false;
}

async function confirmChange(): Promise<void> {
  const changed = pendingAssign.value ? await assignStaff() : await revokeStaff();
  confirmOpen.value = false;
  if (changed) {
    emit("roleChanged");
  }
}

onMounted(load);
</script>

<template>
  <section
    v-if="!(status === 'ready' && targetIsAdmin)"
    class="space-y-hq-2"
    aria-labelledby="member-role-heading"
    data-testid="member-role-section"
  >
    <h3
      id="member-role-heading"
      class="font-mono text-[10px] uppercase tracking-widest text-muted"
    >
      運営ロール
    </h3>

    <!-- Loading -->
    <div v-if="status === 'loading'" class="space-y-hq-2" data-testid="member-role-loading">
      <Skeleton class="h-5 w-32" />
      <Skeleton class="h-10 w-40" />
    </div>

    <!-- Error -->
    <div
      v-else-if="status === 'error'"
      role="alert"
      class="rounded-hq-sm border border-danger/40 bg-danger-soft px-hq-3 py-hq-2 font-jp text-sm text-danger"
      data-testid="member-role-error"
    >
      <p>運営ロールを読み込めませんでした。</p>
      <Button variant="ghost" size="sm" class="mt-hq-2" @click="load">
        再読み込み
      </Button>
    </div>

    <!-- 副幹事 -->
    <div
      v-else-if="isStaff"
      class="flex flex-wrap items-center justify-between gap-hq-3"
      data-testid="member-role-staff"
    >
      <Badge tone="accent">副幹事</Badge>
      <Button
        variant="outline"
        :disabled="saving"
        :aria-label="`${memberName} の副幹事を解除`"
        data-testid="member-role-revoke"
        @click="requestChange(false)"
      >
        副幹事を解除
      </Button>
    </div>

    <!-- 割り当てなし -->
    <div
      v-else
      class="flex flex-wrap items-center justify-between gap-hq-3"
      data-testid="member-role-none"
    >
      <p class="font-jp text-sm text-muted">運営ロールはありません</p>
      <Button
        variant="outline"
        :disabled="saving"
        :aria-label="`${memberName} を副幹事に任命`"
        data-testid="member-role-assign"
        @click="requestChange(true)"
      >
        副幹事に任命
      </Button>
    </div>

    <!-- 確認ダイアログ -->
    <AlertDialog
      :open="confirmOpen"
      @update:open="
        (next) => {
          if (!next) cancelConfirm();
        }
      "
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {{ pendingAssign ? "副幹事に任命しますか？" : "副幹事を解除しますか？" }}
          </AlertDialogTitle>
          <AlertDialogDescription>
            <template v-if="pendingAssign">
              {{ memberName }} さんを副幹事にします。管理画面でイベントの閲覧・参加者の確認・チェックイン・同伴数の変更ができるようになります。
            </template>
            <template v-else>
              {{ memberName }} さんの副幹事を解除します。
            </template>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <button
            type="button"
            :disabled="saving"
            class="inline-flex h-9 items-center justify-center rounded-hq-sm border border-hairline bg-paper px-hq-4 py-hq-2 text-sm font-jp font-medium text-ink shadow-hq-sm transition-colors hover:bg-paper-warm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50 mt-hq-2 sm:mt-0"
            @click="cancelConfirm"
          >
            キャンセル
          </button>
          <button
            type="button"
            :disabled="saving"
            :class="[
              'inline-flex h-9 items-center justify-center rounded-hq-sm px-hq-4 py-hq-2 text-sm font-jp font-medium text-paper shadow-hq-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50',
              pendingAssign ? 'bg-accent hover:bg-accent/90' : 'bg-danger hover:bg-danger/90',
            ]"
            data-testid="member-role-confirm"
            @click="confirmChange"
          >
            {{ saving ? "変更中…" : pendingAssign ? "任命する" : "解除する" }}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
</template>
