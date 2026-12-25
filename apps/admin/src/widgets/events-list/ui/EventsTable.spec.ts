import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import EventsTable from "./EventsTable.vue";
import type { EventListRow } from "@/entities/event";

const REF_NOW = new Date("2026-04-30T12:00:00+09:00");

const baseRow = (overrides: Partial<EventListRow> = {}): EventListRow => ({
  id: "11111111-1111-4111-8111-111111111111" as EventListRow["id"],
  name: "ゆる練 vol.43",
  description: null,
  start_at: "2026-05-12T19:00:00+09:00",
  end_at: "2026-05-12T21:00:00+09:00",
  venue_id: "22222222-2222-4222-8222-222222222222" as EventListRow["venue_id"],
  venue_name: "亀戸スポーツセンター",
  fee: 1000,
  capacity: 24,
  visibility: "published",
  status: "scheduled",
  cancel_deadline: null,
  reserved_count: 6,
  created_at: "2026-04-01T00:00:00+09:00",
  updated_at: "2026-04-01T00:00:00+09:00",
  vol: 43,
  ...overrides,
});

async function renderTable(props: {
  rows: ReadonlyArray<EventListRow>;
  sort?: "date" | "status";
  dir?: "asc" | "desc";
  canEdit?: boolean;
}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/events", name: "events", component: { template: "<div />" } },
      {
        path: "/events/new",
        name: "events-new",
        component: { template: "<div />" },
      },
      {
        path: "/events/:id/edit",
        name: "edit",
        component: { template: "<div />" },
      },
      {
        path: "/events/:id",
        name: "events-detail",
        component: { template: "<div />" },
      },
    ],
  });
  await router.push("/events");
  await router.isReady();
  return mount(EventsTable, {
    props: {
      rows: props.rows,
      sort: props.sort ?? "date",
      dir: props.dir ?? "asc",
      now: REF_NOW,
      canEdit: props.canEdit ?? true,
    },
    global: { plugins: [router] },
  });
}

describe("EventsTable", () => {
  it("8 列のヘッダーを描画する", async () => {
    const wrapper = await renderTable({ rows: [baseRow()] });
    const headers = wrapper.findAll("th");
    const labels = headers.map((h) => h.text().trim());
    // 「定員」列は MVP1 で UI から削除（capacity フィールドそのものをフォーム
    // からも外したため、表示の必要性が無い）
    expect(labels).toEqual([
      "日付",
      "タイトル",
      "会場",
      "時間",
      "予約",
      "ステータス",
      "操作",
    ]);
  });

  it("aria-sort='ascending' がデフォルトの date 列に付く", async () => {
    const wrapper = await renderTable({
      rows: [baseRow()],
      sort: "date",
      dir: "asc",
    });
    const dateHeader = wrapper.findAll("th").at(0);
    expect(dateHeader?.attributes("aria-sort")).toBe("ascending");
  });

  it("status='descending' で ステータス列が aria-sort='descending'", async () => {
    const wrapper = await renderTable({
      rows: [baseRow()],
      sort: "status",
      dir: "desc",
    });
    // 「定員」列削除後の順: 0=日付 1=タイトル 2=会場 3=時間 4=予約 5=ステータス 6=操作
    const statusHeader = wrapper.findAll("th").at(5);
    expect(statusHeader?.attributes("aria-sort")).toBe("descending");
    const dateHeader = wrapper.findAll("th").at(0);
    expect(dateHeader?.attributes("aria-sort")).toBe("none");
  });

  it("date 列クリックで update:sort emit", async () => {
    const wrapper = await renderTable({
      rows: [baseRow()],
      sort: "status",
      dir: "asc",
    });
    await wrapper.findAll("th").at(0)!.trigger("click");
    const events = wrapper.emitted("update:sort");
    expect(events?.[0]).toEqual(["date", "asc"]);
  });

  it("同じ date 列を再クリックすると asc → desc にトグル", async () => {
    const wrapper = await renderTable({
      rows: [baseRow()],
      sort: "date",
      dir: "asc",
    });
    await wrapper.findAll("th").at(0)!.trigger("click");
    expect(wrapper.emitted("update:sort")?.[0]).toEqual(["date", "desc"]);
  });

  it("capacity が null の行は RemainBar の代わりに「N 名」を表示（『予約』プレフィックスは冗長なので省略）", async () => {
    const row = baseRow({ capacity: null, reserved_count: 12 });
    const wrapper = await renderTable({ rows: [row] });
    expect(wrapper.text()).toContain("12 名");
    expect(wrapper.text()).not.toContain("予約 12 名");
  });

  it("会場名は施設種別末尾を削った主要部のみ表示する（モバイル改行抑止）", async () => {
    const row = baseRow({ venue_name: "亀戸スポーツセンター" });
    const wrapper = await renderTable({ rows: [row] });
    // 短縮表示
    expect(wrapper.text()).toContain("亀戸");
    expect(wrapper.text()).not.toContain("亀戸スポーツセンター");
    // 元の名前は title 属性でホバー時に確認可能
    const venueCell = wrapper
      .findAll("td")
      .find((c) => c.text().includes("亀戸"));
    expect(venueCell?.attributes("title")).toBe("亀戸スポーツセンター");
  });

  it("会場名が NULL の行は '—' を表示", async () => {
    const row = baseRow({ venue_name: null });
    const wrapper = await renderTable({ rows: [row] });
    expect(wrapper.text()).toContain("—");
  });

  it("テーブルセルに whitespace-nowrap が付与されている（モバイル改行抑止）", async () => {
    const row = baseRow();
    const wrapper = await renderTable({ rows: [row] });
    const cells = wrapper.findAll("td");
    // 全セルが nowrap
    cells.forEach((c) => {
      expect(c.classes()).toContain("whitespace-nowrap");
    });
  });

  it("end_at が past の行は ステータス列に「終了」を表示", async () => {
    const row = baseRow({
      end_at: "2026-04-01T10:00:00+09:00",
      visibility: "published",
    });
    const wrapper = await renderTable({ rows: [row] });
    expect(wrapper.text()).toContain("終了");
    expect(wrapper.text()).not.toContain("公開中");
  });

  it("status='cancelled' の行は ステータス列に「中止」を表示", async () => {
    const row = baseRow({ status: "cancelled" });
    const wrapper = await renderTable({ rows: [row] });
    expect(wrapper.text()).toContain("中止");
  });

  it("操作列のリンクが /events/:id/edit を指す", async () => {
    const row = baseRow();
    const wrapper = await renderTable({ rows: [row] });
    const links = wrapper.findAll("a");
    const editLink = links.find((a) =>
      a.attributes("href")?.endsWith("/edit"),
    );
    expect(editLink?.attributes("href")).toContain(
      `/events/${row.id}/edit`,
    );
  });

  it("詳細遷移リンクがタイトルセルに存在し /events/:id を指す（::before 疑似要素で行全体に拡張）", async () => {
    const row = baseRow();
    const wrapper = await renderTable({ rows: [row] });
    const links = wrapper.findAll("a");
    const detailLink = links.find(
      (a) => a.attributes("href") === `/events/${row.id}`,
    );
    expect(detailLink).toBeDefined();
    // a11y: aria-label でイベント名を含むラベルが付与されている
    expect(detailLink?.attributes("aria-label")).toContain(row.name);
    // card-link パターン: ::before 疑似要素で行全体をクリック可能化
    expect(detailLink?.classes()).toContain("before:absolute");
    expect(detailLink?.classes()).toContain("before:inset-0");
    expect(detailLink?.classes()).toContain("before:content-['']");
    // リンクテキストはイベント名そのもの（タイトル列）
    expect(detailLink?.text()).toBe(row.name);
  });

  it("詳細遷移リンクは a11y のため行ごとに 1 つに抑制する（詳細 + 編集 + 複製で行内 3 リンク）", async () => {
    const row = baseRow();
    const wrapper = await renderTable({ rows: [row] });
    const rowEl = wrapper.findAll("tbody tr").at(0);
    expect(rowEl?.findAll("a").length).toBe(3);
  });

  it("操作列に複製リンクがあり /events/new?from=:id を指す", async () => {
    const row = baseRow();
    const wrapper = await renderTable({ rows: [row] });
    const dupLink = wrapper
      .findAll("a")
      .find((a) => a.attributes("href")?.includes(`/events/new?from=${row.id}`));
    expect(dupLink).toBeDefined();
    expect(dupLink?.text()).toBe("複製");
  });

  it("複製リンクは対象イベント名を含む aria-label を持つ", async () => {
    const row = baseRow();
    const wrapper = await renderTable({ rows: [row] });
    const dupLink = wrapper
      .findAll("a")
      .find((a) => a.attributes("href")?.includes(`/events/new?from=${row.id}`));
    expect(dupLink?.attributes("aria-label")).toBe(
      `${row.name} を複製して新規作成`,
    );
  });

  it("複製リンクは relative z-10 で詳細リンクの ::before より上層にある", async () => {
    const row = baseRow();
    const wrapper = await renderTable({ rows: [row] });
    const dupLink = wrapper
      .findAll("a")
      .find((a) => a.attributes("href")?.includes(`/events/new?from=${row.id}`));
    expect(dupLink?.classes()).toContain("relative");
    expect(dupLink?.classes()).toContain("z-10");
  });

  it("行全体クリック可能化のための positioning context が <tr> に設定されている", async () => {
    const row = baseRow();
    const wrapper = await renderTable({ rows: [row] });
    // 行全体クリック化は <tr position: relative> + <a ::before absolute inset-0> で実現。
    // <tr> が positioning context として relative になっていることが契約。
    const rowEl = wrapper.findAll("tbody tr").at(0);
    expect(rowEl?.classes()).toContain("relative");
  });

  it("編集リンクは relative z-10 で詳細リンクの ::before より上層にあり、行クリック遷移を奪う", async () => {
    const row = baseRow();
    const wrapper = await renderTable({ rows: [row] });
    const links = wrapper.findAll("a");
    const editLink = links.find((a) =>
      a.attributes("href")?.endsWith("/edit"),
    );
    expect(editLink?.classes()).toContain("relative");
    expect(editLink?.classes()).toContain("z-10");
  });

  it("タイトル truncate 時に title 属性でフルテキストを確認できる", async () => {
    const row = baseRow({ name: "とても長いイベント名で truncate される可能性が高いケース" });
    const wrapper = await renderTable({ rows: [row] });
    // タイトル列セルに title 属性でフルテキストが保持されている
    const titleCell = wrapper
      .findAll("td")
      .find((c) => c.text().includes(row.name));
    expect(titleCell?.attributes("title")).toBe(row.name);
    // セル内の <router-link> が truncate utility を持つ
    expect(titleCell?.find("a").classes()).toContain("truncate");
  });

  it("回号 vol が採番済みなら vol.NN を表示する", async () => {
    const wrapper = await renderTable({ rows: [baseRow({ vol: 74 })] });
    const vols = wrapper.findAll('[data-testid="event-row-vol"]');
    expect(vols.length).toBeGreaterThan(0);
    expect(vols.every((v) => v.text() === "vol.74")).toBe(true);
  });

  it("回号 vol が NULL（未採番）なら vol 表示を出さない", async () => {
    const wrapper = await renderTable({ rows: [baseRow({ vol: null })] });
    expect(wrapper.find('[data-testid="event-row-vol"]').exists()).toBe(false);
  });

  it("Enter キーで sort トグルが発火", async () => {
    const wrapper = await renderTable({
      rows: [baseRow()],
      sort: "date",
      dir: "asc",
    });
    await wrapper.findAll("th").at(0)!.trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("update:sort")?.[0]).toEqual(["date", "desc"]);
  });

  // #155 モバイル: テーブル→カード縦積み切替
  describe("モバイルカード (#155)", () => {
    it("デスクトップ Table は hidden md:block、カードリストは md:hidden で出し分ける", async () => {
      const wrapper = await renderTable({ rows: [baseRow()] });
      const tableWrapper = wrapper.find(".hq-table-wrapper");
      expect(tableWrapper.classes()).toContain("hidden");
      expect(tableWrapper.classes()).toContain("md:block");
      const cardList = wrapper.find("ul[role='list']");
      expect(cardList.exists()).toBe(true);
      expect(cardList.classes()).toContain("md:hidden");
    });

    it("カードに全項目 (日付/タイトル/会場/時間/予約/ステータス/操作) を保持する", async () => {
      const wrapper = await renderTable({ rows: [baseRow()] });
      const card = wrapper.find("ul[role='list'] > li");
      expect(card.exists()).toBe(true);
      const text = card.text();
      expect(text).toContain("ゆる練 vol.43"); // タイトル
      expect(text).toContain("亀戸"); // 会場 (短縮)
      expect(text).toContain("公開中"); // ステータス
      // 詳細 / 編集 / 複製 の 3 リンク
      const links = card.findAll("a");
      expect(links.length).toBe(3);
      expect(
        links.some((a) => a.attributes("href")?.endsWith("/edit")),
      ).toBe(true);
      expect(
        links.some((a) =>
          a.attributes("href")?.includes("/events/new?from="),
        ),
      ).toBe(true);
    });

    it("capacity null のカードは「N 名」を表示する", async () => {
      const wrapper = await renderTable({
        rows: [baseRow({ capacity: null, reserved_count: 9 })],
      });
      const card = wrapper.find("ul[role='list'] > li");
      expect(card.text()).toContain("9 名");
    });
  });

  it("canEdit=false（副幹事）では操作列・編集・複製を描画せず、詳細への導線は残る (#418)", async () => {
    const wrapper = await renderTable({ rows: [baseRow()], canEdit: false });
    expect(wrapper.text()).not.toContain("操作");
    expect(wrapper.text()).not.toContain("編集");
    expect(wrapper.text()).not.toContain("複製");
    expect(
      wrapper.find('a[aria-label$="の詳細を見る"]').exists(),
    ).toBe(true);
  });
});
