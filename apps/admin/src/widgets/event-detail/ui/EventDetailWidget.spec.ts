import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import type { EventId } from "@high-q/shared";

const { getEventDetailMock, getEventParticipantsMock } = vi.hoisted(() => ({
  getEventDetailMock: vi.fn(),
  getEventParticipantsMock: vi.fn(),
}));

const authState = vi.hoisted(() => ({
  isAdmin: true,
  permissions: new Set<string>(),
}));
vi.mock("@/features/auth", () => ({
  useAuthSession: () => ({
    can: (p: string) => authState.isAdmin || authState.permissions.has(p),
    session: { value: { user: { id: "u1" } } },
  }),
}));

vi.mock("@/entities/event-detail", () => ({
  getEventDetail: getEventDetailMock,
}));

const { fetchAnnouncementTemplateMock } = vi.hoisted(() => ({
  fetchAnnouncementTemplateMock: vi.fn(),
}));

vi.mock("@/entities/announcement-template", async () => {
  const actual = await vi.importActual<
    typeof import("@/entities/announcement-template")
  >("@/entities/announcement-template");
  return { ...actual, fetchAnnouncementTemplate: fetchAnnouncementTemplateMock };
});

vi.mock("@/entities/reservation", async () => {
  const actual = await vi.importActual<
    typeof import("@/entities/reservation")
  >("@/entities/reservation");
  return {
    ...actual,
    getEventParticipants: getEventParticipantsMock,
  };
});

import EventDetailWidget from "./EventDetailWidget.vue";

const EVENT_ID = "00000000-0000-0000-0000-000000000001" as unknown as EventId;

function buildRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/events", name: "events", component: { template: "<div />" } },
      {
        path: "/events/:id/edit",
        name: "events-edit",
        component: { template: "<div />" },
      },
      {
        path: "/events/:id",
        name: "events-detail",
        component: EventDetailWidget,
      },
    ],
  });
}

let wrapper: VueWrapper | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  authState.isAdmin = true;
  authState.permissions = new Set();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("EventDetailWidget — Loading", () => {
  it("初期マウント時は Skeleton を表示", () => {
    // resolve しない promise → 永遠に pending
    getEventDetailMock.mockReturnValue(new Promise(() => {}));
    getEventParticipantsMock.mockReturnValue(new Promise(() => {}));
    const router = buildRouter();
    wrapper = mount(EventDetailWidget, {
      props: { eventId: EVENT_ID },
      global: { plugins: [router] },
    });
    expect(
      wrapper.find("[data-testid='event-detail-skeleton']").exists(),
    ).toBe(true);
  });
});

describe("EventDetailWidget — Error", () => {
  it("EVENT_NOT_FOUND で「一覧へ戻る」CTA が表示される", async () => {
    getEventDetailMock.mockResolvedValue({
      ok: false,
      error: { code: "EVENT_NOT_FOUND", message: "" },
    });
    getEventParticipantsMock.mockResolvedValue({ ok: true, value: [] });
    const router = buildRouter();
    await router.push("/events/test");
    wrapper = mount(EventDetailWidget, {
      props: { eventId: EVENT_ID },
      global: { plugins: [router] },
    });
    await flushPromises();

    const errorEl = wrapper.find("[data-testid='event-detail-error']");
    expect(errorEl.exists()).toBe(true);
    expect(errorEl.text()).toContain("削除済み");
    expect(errorEl.text()).toContain("一覧へ戻る");
  });

  it("NETWORK_ERROR で「再試行」CTA が表示される", async () => {
    getEventDetailMock.mockResolvedValue({
      ok: false,
      error: { code: "NETWORK_ERROR", message: "" },
    });
    getEventParticipantsMock.mockResolvedValue({ ok: true, value: [] });
    const router = buildRouter();
    await router.push("/events/test");
    wrapper = mount(EventDetailWidget, {
      props: { eventId: EVENT_ID },
      global: { plugins: [router] },
    });
    await flushPromises();

    const errorEl = wrapper.find("[data-testid='event-detail-error']");
    expect(errorEl.text()).toContain("再試行");
  });
});

describe("EventDetailWidget — Success", () => {
  const fullDetail = {
    id: EVENT_ID,
    name: "ゆる練 vol.42",
    description: null,
    start_at: "2026-04-28T10:30:00Z",
    end_at: "2026-04-28T12:30:00Z",
    venue_id: "v" as unknown,
    venue_name: "亀戸スポーツセンター",
    fee: 1000,
    capacity: null,
    visibility: "published" as const,
    status: "scheduled" as const,
    cancel_deadline: null,
    reserved_count: 16,
    checked_in_count: 4,
    first_time_count: 2,
    waitlist_count: 0,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  };

  it("event_detail 取得成功で TopBar・StatCards・Tabs が描画される", async () => {
    getEventDetailMock.mockResolvedValue({ ok: true, value: fullDetail });
    getEventParticipantsMock.mockResolvedValue({ ok: true, value: [] });
    const router = buildRouter();
    await router.push("/events/test");
    wrapper = mount(EventDetailWidget, {
      props: { eventId: EVENT_ID },
      global: { plugins: [router] },
    });
    await flushPromises();

    // TopBar: event 名
    expect(wrapper.text()).toContain("ゆる練 vol.42");
    // StatCard 1 番目: capacity NULL なので「予約数」
    expect(wrapper.text()).toContain("予約数");
    // Tabs
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(3);
  });

  it("capacity ありなら RemainBar が描画される", async () => {
    getEventDetailMock.mockResolvedValue({
      ok: true,
      value: { ...fullDetail, capacity: 18 },
    });
    getEventParticipantsMock.mockResolvedValue({ ok: true, value: [] });
    const router = buildRouter();
    await router.push("/events/test");
    wrapper = mount(EventDetailWidget, {
      props: { eventId: EVENT_ID },
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain("残席");
    // RemainBar は @high-q/ui からマウント。具体 selector が無くても StatCards に「残席」が出ていれば視覚的に証明
  });

  it("capacity NULL では RemainBar が描画されない", async () => {
    getEventDetailMock.mockResolvedValue({ ok: true, value: fullDetail });
    getEventParticipantsMock.mockResolvedValue({ ok: true, value: [] });
    const router = buildRouter();
    await router.push("/events/test");
    wrapper = mount(EventDetailWidget, {
      props: { eventId: EVENT_ID },
      global: { plugins: [router] },
    });
    await flushPromises();

    // 「残席」文字列がない（StatCard 1 番目は「予約数」表示）
    expect(wrapper.text()).not.toContain("残席");
  });
});

describe("EventDetailWidget — 編集 CTA", () => {
  it("編集ボタンクリックで /events/:id/edit に遷移", async () => {
    getEventDetailMock.mockResolvedValue({
      ok: true,
      value: {
        id: EVENT_ID,
        name: "test",
        start_at: "2026-04-28T10:30:00Z",
        end_at: "2026-04-28T12:30:00Z",
        venue_name: "x",
        capacity: null,
        reserved_count: 0,
        checked_in_count: 0,
        first_time_count: 0,
        waitlist_count: 0,
        description: null,
        venue_id: "v",
        fee: null,
        visibility: "published",
        status: "scheduled",
        cancel_deadline: null,
        created_at: "x",
        updated_at: "x",
      },
    });
    getEventParticipantsMock.mockResolvedValue({ ok: true, value: [] });
    const router = buildRouter();
    await router.push("/events/test");
    wrapper = mount(EventDetailWidget, {
      props: { eventId: EVENT_ID },
      global: { plugins: [router] },
    });
    await flushPromises();

    const editBtn = Array.from(
      (wrapper.element as HTMLElement).querySelectorAll("button"),
    ).find((b) => b.textContent?.trim() === "編集");
    expect(editBtn).toBeDefined();

    const pushSpy = vi.spyOn(router, "push");
    editBtn!.click();
    expect(pushSpy).toHaveBeenCalledWith({
      name: "events-edit",
      params: { id: EVENT_ID },
    });
  });
});

describe("EventDetailWidget — 告知文をコピー CTA (#386)", () => {
  it("TopBar に「告知文をコピー」が表示され、押下で告知文ダイアログが開く", async () => {
    getEventDetailMock.mockResolvedValue({
      ok: true,
      value: {
        id: EVENT_ID,
        name: "ゆる練",
        start_at: "2026-11-14T09:00:00Z",
        end_at: "2026-11-14T11:00:00Z",
        venue_name: "有明会場",
        capacity: null,
        reserved_count: 0,
        checked_in_count: 0,
        first_time_count: 0,
        waitlist_count: 0,
        description: null,
        venue_id: "v",
        fee: 1000,
        visibility: "published",
        status: "scheduled",
        cancel_deadline: null,
        vol: 42,
        created_at: "x",
        updated_at: "x",
      },
    });
    getEventParticipantsMock.mockResolvedValue({ ok: true, value: [] });
    fetchAnnouncementTemplateMock.mockResolvedValue({
      ok: true,
      value: {
        channel: "line",
        body: "{イベント名} {回号}",
        updatedAt: "x",
        updatedBy: null,
      },
    });
    const router = buildRouter();
    await router.push("/events/test");
    wrapper = mount(EventDetailWidget, {
      props: { eventId: EVENT_ID },
      global: { plugins: [router] },
      attachTo: document.body,
    });
    await flushPromises();

    const openBtn = wrapper.find('[data-testid="open-announcement-dialog"]');
    expect(openBtn.exists()).toBe(true);
    expect(openBtn.text()).toBe("告知文をコピー");
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    await openBtn.trigger("click");
    await flushPromises();
    await new Promise((r) => setTimeout(r, 0));

    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(
      document.querySelector('[data-testid="announcement-preview"]')?.textContent,
    ).toBe("ゆる練 vol.42");
  });
});

describe("EventDetailWidget — 副幹事の TopBar (#418)", () => {
  it("events.write / announcements.copy を持たないと「編集」「告知文をコピー」を描画しない", async () => {
    authState.isAdmin = false;
    authState.permissions = new Set(["events.read", "participants.read"]);
    getEventDetailMock.mockResolvedValue({
      ok: true,
      value: {
        id: EVENT_ID,
        name: "ゆる練",
        start_at: "2026-11-14T09:00:00Z",
        end_at: "2026-11-14T11:00:00Z",
        venue_name: "有明会場",
        capacity: null,
        reserved_count: 0,
        checked_in_count: 0,
        first_time_count: 0,
        waitlist_count: 0,
        description: null,
        venue_id: "v",
        fee: 1000,
        visibility: "published",
        status: "scheduled",
        cancel_deadline: null,
        vol: 42,
        created_at: "x",
        updated_at: "x",
      },
    });
    getEventParticipantsMock.mockResolvedValue({ ok: true, value: [] });
    const router = buildRouter();
    await router.push("/events/test");
    wrapper = mount(EventDetailWidget, {
      props: { eventId: EVENT_ID },
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain("ゆる練");
    expect(wrapper.find('[data-testid="open-announcement-dialog"]').exists()).toBe(false);
    expect(wrapper.findAll("button").some((b) => b.text() === "編集")).toBe(false);
  });
});
