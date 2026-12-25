<script setup lang="ts">
import { computed } from "vue";
import { Badge } from "@high-q/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  DataCardList,
} from "@/shared/ui";
import type { ExperienceLevel, MemberId } from "@high-q/shared";
import type { ParticipantRow } from "@/entities/reservation";
import {
  CheckinToggle,
  useReservationCheckin,
} from "@/features/reservation-checkin";
import { ReservationCancelDialog } from "@/features/reservation-cancel-by-admin";
import {
  GuestCountStepper,
  useReservationGuestEdit,
} from "@/features/reservation-guest-edit";
import type { ParticipantAbilities } from "../model/participantAbilities";

/**
 * 参加者一覧の DataTable 本体（Success 状態専用）。
 *
 * 列: アバター + 名前 + 初回バッジ / 経験 Badge / 同伴 / 予約日時 / メール /
 *      Switch チェックイン / キャンセル代行
 *
 * 権限による出し分け（#418）は `abilities` で受け取る。権限が無い項目は描画しない
 * （メール列・キャンセル代行・氏名ボタン）か読み取り表示にする（チェックイン・同伴）。
 *
 * 関連:
 *   openspec/changes/admin-event-detail-screen/specs/admin-event-detail/spec.md
 *   openspec/changes/admin-staff-role/specs/admin-event-detail/spec.md
 */

const props = defineProps<{
  rows: ReadonlyArray<ParticipantRow>;
  abilities: ParticipantAbilities;
}>();

const emit = defineEmits<{
  /** Optimistic flip 用: caller の rawData を更新する */
  "checkin-flip": [reservationId: string, nextChecked: boolean];
  /** 同伴者数編集 (caller の rawData / StatCard 更新用) */
  "guest-changed": [reservationId: string, prev: number, next: number];
  /** キャンセル代行成功時 */
  cancelled: [reservationId: string];
  /**
   * 任意の mutation (チェックイン / 同伴編集 / キャンセル) が DB 反映まで
   * 完了 (成功 / 失敗 / 重複ガードによる no-op どれも含む) した時点で発火。
   * caller は最新値を取り直すために refetch を呼ぶ用途。複数 admin 環境での
   * 整合性確保のため。
   */
  "mutation-settled": [];
  /** 氏名ボタン押下で発火。会員詳細シートを開くため caller (Page) に通知 */
  "member-clicked": [memberId: MemberId];
}>();

const checkin = useReservationCheckin();
const guest = useReservationGuestEdit();

const EXP_TONE: Record<ExperienceLevel, "success" | "accent" | "neutral"> = {
  experienced: "success",
  intermediate: "accent",
  beginner: "neutral",
};

const EXP_LABEL: Record<ExperienceLevel, string> = {
  experienced: "経験者",
  intermediate: "中級",
  beginner: "初回",
};

interface DisplayedRow extends ParticipantRow {
  __initial: string;
  __whenLabel: string;
  __isChecked: boolean;
  /** 退会済み会員 (`display_name === '退会済み会員'`) はクリックで開ける会員詳細が無いため、氏名をボタン化しない */
  __isWithdrawn: boolean;
}

const WITHDRAWN_DISPLAY_NAME = "退会済み会員";

function formatWhen(iso: string): string {
  const d = new Date(iso);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}/${dd} ${hh}:${mi}`;
}

const displayedRows = computed<DisplayedRow[]>(() =>
  props.rows.map((r) => ({
    ...r,
    __initial: r.display_name.charAt(0),
    __whenLabel: formatWhen(r.created_at),
    __isChecked: r.checked_in_at !== null,
    __isWithdrawn: r.display_name === WITHDRAWN_DISPLAY_NAME,
  })),
);

function formatGuest(count: number): string {
  return count > 0 ? `+${count}` : "–";
}

function onMemberClick(row: DisplayedRow): void {
  emit("member-clicked", row.member_id);
}

async function onToggle(row: DisplayedRow): Promise<void> {
  const nextChecked = !row.__isChecked;
  // Optimistic 反映: caller (Widget / parent) に伝える
  emit("checkin-flip", row.reservation_id as unknown as string, nextChecked);
  await checkin.toggle({
    reservationId: row.reservation_id,
    currentCheckedIn: row.__isChecked,
    onRollback: () => {
      // 失敗時は元に戻す
      emit(
        "checkin-flip",
        row.reservation_id as unknown as string,
        row.__isChecked,
      );
    },
  });
  // DB 反映が完了 (成功 / 失敗 / 重複 no-op) → caller に refetch を促す
  emit("mutation-settled");
}

function onCancelled(reservationId: string): void {
  emit("cancelled", reservationId);
  // キャンセル代行の DB UPDATE は ReservationCancelDialog 内で完了済
  emit("mutation-settled");
}

async function onGuestChange(
  row: DisplayedRow,
  nextCount: number,
): Promise<void> {
  const prev = row.guest_count;
  // Optimistic 反映: caller (Widget) に通知 → caller が rawData を更新
  emit("guest-changed", row.reservation_id as unknown as string, prev, nextCount);
  await guest.setGuestCount({
    reservationId: row.reservation_id,
    prevCount: prev,
    nextCount,
    onRollback: () => {
      // 失敗時は元に戻す
      emit(
        "guest-changed",
        row.reservation_id as unknown as string,
        nextCount,
        prev,
      );
    },
  });
  emit("mutation-settled");
}
</script>

<template>
  <!--
    列整列のベストプラクティス:
      - テキスト (名前 / メール) → 左寄せ
      - Badge / Status (経験) → 中央寄せ (列幅の中で浮いて見える誤認回避)
      - 数値・mono (予約日時) → 右寄せ (時系列比較しやすく)
      - コントロール (Stepper / Switch) → 中央寄せ
      - Action (キャンセルボタン) → 右寄せ (慣習)
  -->
  <!-- デスクトップ: DataTable (#155 モバイルはカード縦積みに切替) -->
  <Table class="hidden md:block">
    <TableHeader>
      <TableRow>
        <TableHead>名前</TableHead>
        <TableHead class="w-24 text-center">経験</TableHead>
        <TableHead class="w-24 text-center">同伴</TableHead>
        <TableHead class="w-32 text-right">予約日時</TableHead>
        <TableHead v-if="abilities.contact" class="w-56">メール</TableHead>
        <TableHead class="w-32 text-center">チェックイン</TableHead>
        <TableHead v-if="abilities.cancel" class="w-28 text-right">操作</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      <TableRow v-for="row in displayedRows" :key="row.reservation_id">
        <TableCell class="whitespace-nowrap">
          <span class="inline-flex items-center gap-hq-2">
            <span
              class="inline-flex h-6 w-6 items-center justify-center rounded-full border border-hairline bg-paper-warm font-jp text-[10px] text-ink-soft"
              aria-hidden="true"
            >
              {{ row.__initial }}
            </span>
            <button
              v-if="abilities.memberDetail && !row.__isWithdrawn"
              type="button"
              :aria-label="`${row.display_name} の詳細を開く`"
              class="rounded-hq-sm font-jp text-sm font-medium text-ink hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
              @click="onMemberClick(row)"
              >{{ row.display_name
              }}<template v-if="row.nickname">（{{ row.nickname }}）</template></button
            >
            <span
              v-else
              class="font-jp text-sm font-medium text-ink"
              >{{ row.display_name
              }}<template v-if="row.nickname">（{{ row.nickname }}）</template></span
            >
            <Badge v-if="row.is_first_time" tone="accent">初回</Badge>
          </span>
        </TableCell>
        <TableCell class="whitespace-nowrap text-center">
          <Badge :tone="EXP_TONE[row.experience_level]">
            {{ EXP_LABEL[row.experience_level] }}
          </Badge>
        </TableCell>
        <TableCell class="whitespace-nowrap text-center">
          <GuestCountStepper
            v-if="abilities.guestCount"
            :count="row.guest_count"
            :member-name="row.display_name"
            :in-flight="guest.isInFlight(row.reservation_id)"
            @change="(next) => onGuestChange(row, next)"
          />
          <span v-else class="font-mono text-sm text-ink" data-testid="guest-readonly">{{
            formatGuest(row.guest_count)
          }}</span>
        </TableCell>
        <TableCell class="whitespace-nowrap text-right font-mono text-xs text-muted">
          {{ row.__whenLabel }}
        </TableCell>
        <TableCell
          v-if="abilities.contact"
          class="whitespace-nowrap font-mono text-xs text-muted"
        >
          {{ row.email }}
        </TableCell>
        <TableCell class="whitespace-nowrap text-center">
          <CheckinToggle
            v-if="abilities.checkin"
            :checked="row.__isChecked"
            :member-name="row.display_name"
            :in-flight="checkin.isInFlight(row.reservation_id)"
            @toggle="onToggle(row)"
          />
          <span
            v-else
            class="font-jp text-sm"
            :class="row.__isChecked ? 'text-success' : 'text-muted'"
            data-testid="checkin-readonly"
            >{{ row.__isChecked ? "済" : "未" }}</span
          >
        </TableCell>
        <TableCell v-if="abilities.cancel" class="whitespace-nowrap text-right">
          <ReservationCancelDialog
            :reservation-id="row.reservation_id"
            :member-name="row.display_name"
            @cancelled="onCancelled(row.reservation_id as unknown as string)"
          />
        </TableCell>
      </TableRow>
    </TableBody>
  </Table>

  <!--
    モバイル: カード縦積み (#155)。チェックイン済は success-soft 背景でハイライト。
    操作要素 (チェックイン / キャンセル) は 44px 以上のタップ領域を確保。全項目を保持。
  -->
  <DataCardList class="p-hq-4">
    <li
      v-for="row in displayedRows"
      :key="row.reservation_id"
      class="rounded-hq-md border p-hq-4"
      :class="
        row.__isChecked
          ? 'border-success bg-success-soft'
          : 'border-hairline bg-surface'
      "
    >
      <div class="flex items-start justify-between gap-hq-2">
        <span class="inline-flex flex-wrap items-center gap-hq-2">
          <span
            class="inline-flex h-7 w-7 items-center justify-center rounded-full border border-hairline bg-paper-warm font-jp text-xs text-ink-soft"
            aria-hidden="true"
            >{{ row.__initial }}</span
          >
          <button
            v-if="abilities.memberDetail && !row.__isWithdrawn"
            type="button"
            :aria-label="`${row.display_name} の詳細を開く`"
            class="rounded-hq-sm font-jp text-base font-medium text-ink hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            @click="onMemberClick(row)"
            >{{ row.display_name
            }}<template v-if="row.nickname">（{{ row.nickname }}）</template></button
          >
          <span v-else class="font-jp text-base font-medium text-ink"
            >{{ row.display_name
            }}<template v-if="row.nickname">（{{ row.nickname }}）</template></span
          >
          <Badge v-if="row.is_first_time" tone="accent">初回</Badge>
        </span>
        <Badge :tone="EXP_TONE[row.experience_level]">{{
          EXP_LABEL[row.experience_level]
        }}</Badge>
      </div>

      <dl
        class="mt-hq-3 grid grid-cols-[5rem_1fr] items-center gap-x-hq-3 gap-y-hq-2 font-jp text-sm"
      >
        <dt class="text-muted">同伴</dt>
        <dd>
          <GuestCountStepper
            v-if="abilities.guestCount"
            :count="row.guest_count"
            :member-name="row.display_name"
            :in-flight="guest.isInFlight(row.reservation_id)"
            @change="(next) => onGuestChange(row, next)"
          />
          <span v-else class="font-mono text-sm text-ink">{{
            formatGuest(row.guest_count)
          }}</span>
        </dd>
        <dt class="text-muted">予約日時</dt>
        <dd class="font-mono text-xs text-muted">{{ row.__whenLabel }}</dd>
        <template v-if="abilities.contact">
          <dt class="text-muted">メール</dt>
          <dd class="min-w-0 truncate font-mono text-xs text-muted">
            {{ row.email }}
          </dd>
        </template>
      </dl>

      <div
        class="mt-hq-3 flex min-h-[44px] items-center justify-between gap-hq-3 border-t border-hairline-soft pt-hq-3"
      >
        <CheckinToggle
          v-if="abilities.checkin"
          :checked="row.__isChecked"
          :member-name="row.display_name"
          :in-flight="checkin.isInFlight(row.reservation_id)"
          @toggle="onToggle(row)"
        />
        <span
          v-else
          class="font-jp text-sm"
          :class="row.__isChecked ? 'text-success' : 'text-muted'"
          >チェックイン: {{ row.__isChecked ? "済" : "未" }}</span
        >
        <ReservationCancelDialog
          v-if="abilities.cancel"
          :reservation-id="row.reservation_id"
          :member-name="row.display_name"
          @cancelled="onCancelled(row.reservation_id as unknown as string)"
        />
      </div>
    </li>
  </DataCardList>
</template>

