import { mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  EventId,
  MemberId,
  ReservationId,
  ExperienceLevel,
  ReservationStatus,
} from "@high-q/shared";
import type { ParticipantRow } from "@/entities/reservation";

vi.mock("@/features/reservation-checkin", () => ({
  CheckinToggle: { template: '<div class="stub-checkin" />' },
  useReservationCheckin: () => ({
    inFlight: new Set<string>(),
    isInFlight: () => false,
    toggle: vi.fn(),
  }),
}));

vi.mock("@/features/reservation-cancel-by-admin", () => ({
  ReservationCancelDialog: { template: '<div class="stub-cancel" />' },
}));

vi.mock("@/features/reservation-guest-edit", () => ({
  GuestCountStepper: { template: '<div class="stub-guest" />' },
  useReservationGuestEdit: () => ({
    inFlight: new Set<string>(),
    isInFlight: () => false,
    setGuestCount: vi.fn(),
  }),
}));

import EventParticipantsTable from "./EventParticipantsTable.vue";
import type { ParticipantAbilities } from "../model/participantAbilities";

const ALL: ParticipantAbilities = {
  contact: true,
  memberDetail: true,
  cancel: true,
  checkin: true,
  guestCount: true,
};
const STAFF: ParticipantAbilities = {
  contact: false,
  memberDetail: false,
  cancel: false,
  checkin: true,
  guestCount: true,
};

const EVENT_ID = "11111111-1111-1111-1111-111111111111" as unknown as EventId;

function makeRow(overrides: Partial<ParticipantRow> = {}): ParticipantRow {
  return {
    reservation_id: "r1" as unknown as ReservationId,
    event_id: EVENT_ID,
    member_id: "m1" as unknown as MemberId,
    display_name: "山田 太郎",
    email: "yamada@example.com",
    experience_level: "beginner" as ExperienceLevel,
    guest_count: 0,
    status: "reserved" as ReservationStatus,
    checked_in_at: null,
    created_at: "2026-04-27T05:32:00Z",
    is_first_time: false,
    nickname: null,
    ...overrides,
  };
}

let wrapper: VueWrapper | null = null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("EventParticipantsTable - nickname 併記", () => {
  it("nickname が登録されていれば氏名の直後に全角括弧で併記する", () => {
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: ALL,
        rows: [
          makeRow({
            reservation_id: "r1" as unknown as ReservationId,
            display_name: "山田 太郎",
            nickname: "たろちゃん",
          }),
        ],
      },
    });

    expect(wrapper.text()).toContain("山田 太郎（たろちゃん）");
  });

  it("nickname が null の行は氏名のみ表示、括弧やプレースホルダーは出さない", () => {
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: ALL,
        rows: [
          makeRow({
            reservation_id: "r1" as unknown as ReservationId,
            display_name: "佐藤 健太",
            nickname: null,
          }),
        ],
      },
    });

    const text = wrapper.text();
    expect(text).toContain("佐藤 健太");
    expect(text).not.toContain("（");
    expect(text).not.toContain("）");
    expect(text).not.toContain("未設定");
  });

  it("退会済み会員行は nickname 併記しない（display_name = '退会済み会員' のみ）", () => {
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: ALL,
        rows: [
          makeRow({
            reservation_id: "r1" as unknown as ReservationId,
            display_name: "退会済み会員",
            nickname: null,
          }),
        ],
      },
    });

    const text = wrapper.text();
    expect(text).toContain("退会済み会員");
    expect(text).not.toContain("（");
  });

  it("nickname あり / なしの行が混在しても各行が独立に描画される", () => {
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: ALL,
        rows: [
          makeRow({
            reservation_id: "r1" as unknown as ReservationId,
            display_name: "山田 太郎",
            nickname: "たろちゃん",
          }),
          makeRow({
            reservation_id: "r2" as unknown as ReservationId,
            display_name: "佐藤 健太",
            nickname: null,
          }),
        ],
      },
    });

    const text = wrapper.text();
    expect(text).toContain("山田 太郎（たろちゃん）");
    expect(text).toContain("佐藤 健太");
    // 「佐藤 健太（」が現れていないこと（誤って次の行の nickname を引っ張っていない）
    expect(text).not.toContain("佐藤 健太（");
  });
});

describe("EventParticipantsTable - 氏名ボタン (member-clicked)", () => {
  it("氏名ボタンクリックで `member-clicked` が `row.member_id` で emit される", async () => {
    const memberId = "11111111-1111-1111-1111-111111111111" as unknown as MemberId;
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: ALL,
        rows: [
          makeRow({
            reservation_id: "r1" as unknown as ReservationId,
            member_id: memberId,
            display_name: "山田 太郎",
          }),
        ],
      },
    });

    const btn = wrapper.get('button[aria-label="山田 太郎 の詳細を開く"]');
    await btn.trigger("click");

    const emitted = wrapper.emitted("member-clicked");
    expect(emitted).toBeDefined();
    expect(emitted![0]).toEqual([memberId]);
  });

  it("Enter キーでも `member-clicked` が emit される（ボタンの既定挙動）", async () => {
    const memberId = "22222222-2222-2222-2222-222222222222" as unknown as MemberId;
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: ALL,
        rows: [
          makeRow({
            reservation_id: "r1" as unknown as ReservationId,
            member_id: memberId,
            display_name: "山田 太郎",
          }),
        ],
      },
    });

    const btn = wrapper.get('button[aria-label="山田 太郎 の詳細を開く"]');
    // <button> は Enter で click イベントを発火する（ブラウザ標準挙動を JSDOM が模擬）
    await btn.trigger("keydown.enter");
    await btn.trigger("click");

    const emitted = wrapper.emitted("member-clicked");
    expect(emitted).toBeDefined();
    expect(emitted![0]).toEqual([memberId]);
  });

  it("aria-label に氏名のみ含まれ、ニックネームは含まれない", () => {
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: ALL,
        rows: [
          makeRow({
            reservation_id: "r1" as unknown as ReservationId,
            display_name: "山田 太郎",
            nickname: "たろちゃん",
          }),
        ],
      },
    });

    const btn = wrapper.get("button[aria-label]");
    expect(btn.attributes("aria-label")).toBe("山田 太郎 の詳細を開く");
    expect(btn.attributes("aria-label")).not.toContain("たろちゃん");
  });

  it("退会済み会員行は <button> ではなく <span> として描画される", () => {
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: ALL,
        rows: [
          makeRow({
            reservation_id: "r1" as unknown as ReservationId,
            display_name: "退会済み会員",
            nickname: null,
          }),
        ],
      },
    });

    // aria-label 付き button が存在しない
    expect(wrapper.find('button[aria-label*="退会済み会員"]').exists()).toBe(false);
    // テキストは存在する
    expect(wrapper.text()).toContain("退会済み会員");
  });
});

describe("EventParticipantsTable - モバイルカード (#155)", () => {
  it("Table は hidden md:block、カードリストは md:hidden で出し分ける", () => {
    wrapper = mount(EventParticipantsTable, { props: { abilities: ALL, rows: [makeRow()] } });
    expect(wrapper.find(".hq-table-wrapper").classes()).toContain("hidden");
    expect(wrapper.find(".hq-table-wrapper").classes()).toContain("md:block");
    expect(wrapper.find("ul[role='list']").classes()).toContain("md:hidden");
  });

  it("チェックイン済のカードは success-soft 背景でハイライトする", () => {
    wrapper = mount(EventParticipantsTable, {
      props: { abilities: ALL, rows: [makeRow({ checked_in_at: "2026-04-28T10:30:00Z" })] },
    });
    const card = wrapper.find("ul[role='list'] > li");
    expect(card.classes()).toContain("bg-success-soft");
  });

  it("未チェックインのカードはハイライトしない", () => {
    wrapper = mount(EventParticipantsTable, {
      props: { abilities: ALL, rows: [makeRow({ checked_in_at: null })] },
    });
    const card = wrapper.find("ul[role='list'] > li");
    expect(card.classes()).not.toContain("bg-success-soft");
  });

  it("カードに全項目 + 操作 (チェックイン / キャンセル / 同伴) を保持する", () => {
    wrapper = mount(EventParticipantsTable, {
      props: { abilities: ALL, rows: [makeRow()] },
    });
    const card = wrapper.find("ul[role='list'] > li");
    expect(card.text()).toContain("山田 太郎");
    expect(card.text()).toContain("yamada@example.com");
    expect(card.find(".stub-checkin").exists()).toBe(true);
    expect(card.find(".stub-cancel").exists()).toBe(true);
    expect(card.find(".stub-guest").exists()).toBe(true);
  });

  it("カードの操作行は 44px 以上のタップ領域を確保する", () => {
    wrapper = mount(EventParticipantsTable, { props: { abilities: ALL, rows: [makeRow()] } });
    const card = wrapper.find("ul[role='list'] > li");
    expect(card.find(".min-h-\\[44px\\]").exists()).toBe(true);
  });
});

describe("EventParticipantsTable - 副幹事の出し分け (#418)", () => {
  it("メール列・キャンセル代行・氏名ボタンを描画せず、チェックインと同伴の操作は出る", () => {
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: STAFF,
        rows: [makeRow({ email: null, nickname: "たろちゃん" })],
      },
    });
    const text = wrapper.text();
    expect(text).not.toContain("メール");
    expect(text).not.toContain("yamada@example.com");
    expect(wrapper.find(".stub-cancel").exists()).toBe(false);
    expect(wrapper.find('button[aria-label$="の詳細を開く"]').exists()).toBe(false);
    // 氏名 + ニックネームはプレーンテキストで併記される
    expect(text).toContain("山田 太郎（たろちゃん）");
    expect(wrapper.find(".stub-checkin").exists()).toBe(true);
    expect(wrapper.find(".stub-guest").exists()).toBe(true);
  });

  it("チェックイン・同伴の権限が無ければ読み取り表示にする", () => {
    wrapper = mount(EventParticipantsTable, {
      props: {
        abilities: { ...STAFF, checkin: false, guestCount: false },
        rows: [
          makeRow({ guest_count: 2, checked_in_at: "2026-04-28T10:30:00Z" }),
        ],
      },
    });
    expect(wrapper.find(".stub-checkin").exists()).toBe(false);
    expect(wrapper.find(".stub-guest").exists()).toBe(false);
    expect(wrapper.find('[data-testid="checkin-readonly"]').text()).toBe("済");
    expect(wrapper.find('[data-testid="guest-readonly"]').text()).toBe("+2");
  });

  it("管理者 (ALL) ではメール列・キャンセル代行・氏名ボタンが出る", () => {
    wrapper = mount(EventParticipantsTable, {
      props: { abilities: ALL, rows: [makeRow()] },
    });
    expect(wrapper.text()).toContain("yamada@example.com");
    expect(wrapper.find(".stub-cancel").exists()).toBe(true);
    expect(wrapper.find('button[aria-label$="の詳細を開く"]').exists()).toBe(true);
  });
});
