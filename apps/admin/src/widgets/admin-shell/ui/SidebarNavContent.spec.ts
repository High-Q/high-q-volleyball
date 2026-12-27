import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

// ref を vi.hoisted 内で使うと import 前初期化で落ちるため、mock state は
// プレーンな mutable オブジェクトで保持し、factory 内で computed にラップする。
const { signOutMock, pendingCountMock, state } = vi.hoisted(() => ({
  signOutMock: vi.fn().mockResolvedValue(undefined),
  pendingCountMock: vi.fn(),
  state: {
    email: "owner@high-q.club",
    pending: 0,
    isAdmin: true as boolean | null,
    permissions: new Set<string>() as ReadonlySet<string> | null,
  },
}));

vi.mock("@/features/auth", async (importOriginal) => {
  const { computed } = await import("vue");
  return {
    ...(await importOriginal<typeof import("@/features/auth")>()),
    useAuthSession: () => ({
      session: computed(() => ({ user: { email: state.email } })),
      isAdmin: computed(() => state.isAdmin),
      permissions: computed(() => state.permissions),
      signOut: signOutMock,
    }),
  };
});

vi.mock("@/features/identity-document-pending-badge", async () => {
  const { computed } = await import("vue");
  return {
    usePendingCount: () => {
      pendingCountMock();
      return { count: computed(() => state.pending) };
    },
    PendingCountBadge: {
      props: ["count"],
      template:
        "<span v-if='count > 0' data-test='pending-badge'>{{ count }}</span>",
    },
  };
});

import SidebarNavContent from "./SidebarNavContent.vue";

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: "/", name: "dashboard", component: { template: "<div />" } },
    { path: "/events", name: "events", component: { template: "<div />" } },
    {
      path: "/events/:id",
      name: "events-detail",
      component: { template: "<div />" },
    },
    { path: "/members", name: "members", component: { template: "<div />" } },
    { path: "/venues", name: "venues", component: { template: "<div />" } },
    {
      path: "/identity-documents",
      name: "identity-documents",
      component: { template: "<div />" },
    },
    {
      path: "/announcement-template",
      name: "announcement-template",
      component: { template: "<div />" },
    },
    {
      path: "/announcements",
      name: "announcements",
      component: { template: "<div />" },
    },
    { path: "/settings", name: "settings", component: { template: "<div />" } },
    { path: "/login", name: "login", component: { template: "<div />" } },
  ],
});

async function mountNav() {
  await router.isReady();
  const w = mount(SidebarNavContent, { global: { plugins: [router] } });
  await flushPromises();
  return w;
}

beforeEach(() => {
  signOutMock.mockClear();
  pendingCountMock.mockClear();
  state.email = "owner@high-q.club";
  state.pending = 0;
  state.isAdmin = true;
  state.permissions = new Set();
});

describe("SidebarNavContent", () => {
  it("実在ルートの 8 ナビ項目を表示する（お知らせ・運営設定を含む）", async () => {
    router.push("/");
    const w = await mountNav();
    const text = w.text();
    for (const label of [
      "ダッシュボード",
      "イベント",
      "会員",
      "会場",
      "本人確認書類",
      "告知テンプレート",
      "お知らせ",
      "運営設定",
    ]) {
      expect(text).toContain(label);
    }
  });

  it("現在ルートに対応する項目を aria-current=page で点灯 (子ルートでも前方一致)", async () => {
    router.push("/events/abc");
    const w = await mountNav();
    const active = w
      .findAll("a")
      .find((a) => a.attributes("aria-current") === "page");
    expect(active?.text()).toContain("イベント");
  });

  it("告知テンプレート画面では告知テンプレート項目を点灯 (#386)", async () => {
    router.push("/announcement-template");
    const w = await mountNav();
    const active = w
      .findAll("a")
      .find((a) => a.attributes("aria-current") === "page");
    expect(active?.text()).toContain("告知テンプレート");
  });

  it("pending > 0 のとき本人確認書類に Badge を表示", async () => {
    state.pending = 3;
    router.push("/");
    const w = await mountNav();
    expect(w.find("[data-test='pending-badge']").exists()).toBe(true);
  });

  it("pending = 0 のとき Badge は出ない", async () => {
    state.pending = 0;
    router.push("/");
    const w = await mountNav();
    expect(w.find("[data-test='pending-badge']").exists()).toBe(false);
  });

  it("ユーザー email を表示する", async () => {
    router.push("/");
    const w = await mountNav();
    expect(w.text()).toContain("owner@high-q.club");
  });

  it("ログアウト押下で signOut が呼ばれ navigate を emit する", async () => {
    router.push("/");
    const w = await mountNav();
    const logout = w
      .findAll("button")
      .find((b) => b.text().includes("ログアウト"));
    await logout!.trigger("click");
    await flushPromises();
    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(w.emitted("navigate")).toBeTruthy();
  });

  it("ナビ項目押下で navigate を emit する (ドロワー閉じ用)", async () => {
    router.push("/");
    const w = await mountNav();
    await w.findAll("a")[1]!.trigger("click");
    expect(w.emitted("navigate")).toBeTruthy();
  });

  it("管理者は本人確認書類の pending 件数を取得する (#418)", async () => {
    router.push("/");
    await mountNav();
    expect(pendingCountMock).toHaveBeenCalled();
  });

  it("副幹事はイベントだけが表示され、ログアウトは常に表示される (#418)", async () => {
    state.isAdmin = false;
    state.permissions = new Set(["events.read", "participants.read"]);
    router.push("/events");
    const w = await mountNav();
    const labels = w
      .findAll("nav[aria-label='メインナビゲーション'] a")
      .map((a) => a.text());
    expect(labels).toEqual(["イベント"]);
    expect(w.text()).toContain("ログアウト");
  });

  it("副幹事は本人確認書類の pending 件数を問い合わせない (#418)", async () => {
    state.isAdmin = false;
    state.permissions = new Set(["events.read"]);
    router.push("/events");
    await mountNav();
    expect(pendingCountMock).not.toHaveBeenCalled();
  });
});
