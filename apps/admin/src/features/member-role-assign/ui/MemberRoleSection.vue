<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { MemberId } from "@high-q/shared";
import { Button } from "@high-q/ui";
import type { AssignableRole } from "@/entities/member";
import Checkbox from "@/shared/ui/Checkbox.vue";
import Skeleton from "@/shared/ui/Skeleton.vue";
import AlertDialog from "@/shared/ui/AlertDialog.vue";
import AlertDialogContent from "@/shared/ui/AlertDialogContent.vue";
import AlertDialogHeader from "@/shared/ui/AlertDialogHeader.vue";
import AlertDialogFooter from "@/shared/ui/AlertDialogFooter.vue";
import AlertDialogTitle from "@/shared/ui/AlertDialogTitle.vue";
import AlertDialogDescription from "@/shared/ui/AlertDialogDescription.vue";
import { useMemberRoles } from "../composables/useMemberRoles";

/**
 * 会員詳細シートの「運営ロール」セクション（#418）。
 *
 * roles 表から読んだロールをチェックボックスの一覧で出し、1 人に複数ロールを
 * 割り当てられる（ロールが増えても画面のコードは変えない）。チェックの付け外しは
 * AlertDialog の確認を経て確定する。
 *
 * 4 状態: Loading（Skeleton）/ Error（再読込）/ ロール 0 件（案内）/ 一覧。
 * 対象が管理者の場合は何も描画しない（管理者は全権限を持つため割り当て対象にしない）。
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
  /** 割り当てが変わった時。一覧のロールバッジ更新用 */
  roleChanged: [];
}>();

const memberIdRef = computed<MemberId | null>(() => props.memberId);
const adminMemberIdRef = computed<MemberId | null>(() => props.adminMemberId);
const { status, roles, targetIsAdmin, savingRoleId, isAssigned, load, setRole } =
  useMemberRoles(memberIdRef, adminMemberIdRef);

const confirmOpen = ref(false);
const pending = ref<{ role: AssignableRole; assign: boolean } | null>(null);
const confirming = ref(false);

function checkboxId(role: AssignableRole): string {
  return `member-role-${role.id}`;
}

/** Checkbox は割り当て状態を表示するだけ。付け外しは確認ダイアログで確定する */
function requestChange(role: AssignableRole): void {
  pending.value = { role, assign: !isAssigned(role.id) };
  confirmOpen.value = true;
}

function cancelConfirm(): void {
  confirmOpen.value = false;
}

async function confirmChange(): Promise<void> {
  if (pending.value === null) return;
  confirming.value = true;
  const changed = await setRole(pending.value.role, pending.value.assign);
  confirming.value = false;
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
      <Skeleton class="h-10 w-full" />
      <Skeleton class="h-10 w-full" />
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

    <!-- ロール 0 件 -->
    <p
      v-else-if="roles.length === 0"
      class="font-jp text-sm text-muted"
      data-testid="member-role-empty"
    >
      設定できる運営ロールがありません。
    </p>

    <!-- 一覧 -->
    <ul v-else class="space-y-hq-1" data-testid="member-role-list">
      <li v-for="role in roles" :key="role.id">
        <div
          class="flex min-h-[44px] cursor-pointer items-start gap-hq-3 rounded-hq-sm px-hq-2 py-hq-2 transition-colors hover:bg-paper-warm"
          @click="savingRoleId === null && requestChange(role)"
        >
          <Checkbox
            :id="checkboxId(role)"
            class="mt-hq-1"
            :checked="isAssigned(role.id)"
            :disabled="savingRoleId !== null"
            :aria-describedby="`${checkboxId(role)}-desc`"
            :data-testid="`member-role-checkbox-${role.key}`"
            @click.stop.prevent="savingRoleId === null && requestChange(role)"
          />
          <div class="min-w-0">
            <label
              :for="checkboxId(role)"
              class="cursor-pointer font-jp text-sm font-medium text-ink"
              @click.prevent
              >{{ role.name }}</label
            >
            <p
              v-if="role.description"
              :id="`${checkboxId(role)}-desc`"
              class="font-jp text-xs text-muted"
            >
              {{ role.description }}
            </p>
          </div>
        </div>
      </li>
    </ul>

    <!-- 確認ダイアログ -->
    <AlertDialog
      :open="confirmOpen"
      @update:open="
        (next) => {
          if (!next) cancelConfirm();
        }
      "
    >
      <AlertDialogContent v-if="pending">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {{
              pending.assign
                ? `${pending.role.name}に任命しますか？`
                : `${pending.role.name}を解除しますか？`
            }}
          </AlertDialogTitle>
          <AlertDialogDescription>
            <template v-if="pending.assign">
              {{ memberName }} さんを{{ pending.role.name }}にします。<template
                v-if="pending.role.description"
                >管理画面で「{{ pending.role.description }}」ができるようになります。</template
              >
            </template>
            <template v-else>
              {{ memberName }} さんの{{ pending.role.name }}を解除します。
            </template>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <button
            type="button"
            :disabled="confirming"
            class="inline-flex h-9 items-center justify-center rounded-hq-sm border border-hairline bg-paper px-hq-4 py-hq-2 text-sm font-jp font-medium text-ink shadow-hq-sm transition-colors hover:bg-paper-warm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50 mt-hq-2 sm:mt-0"
            @click="cancelConfirm"
          >
            キャンセル
          </button>
          <button
            type="button"
            :disabled="confirming"
            :class="[
              'inline-flex h-9 items-center justify-center rounded-hq-sm px-hq-4 py-hq-2 text-sm font-jp font-medium text-paper shadow-hq-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50',
              pending.assign ? 'bg-accent hover:bg-accent/90' : 'bg-danger hover:bg-danger/90',
            ]"
            data-testid="member-role-confirm"
            @click="confirmChange"
          >
            {{ confirming ? "変更中…" : pending.assign ? "任命する" : "解除する" }}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
</template>
