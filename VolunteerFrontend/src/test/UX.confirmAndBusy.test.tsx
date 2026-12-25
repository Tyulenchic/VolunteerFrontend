import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ok, paged, settle, uxWorld, type UxWorld } from "./uxHarness";
import type { RouteResult } from "./fakeServer";
import { MyOrganizationsPanel } from "../components/profile/MyOrganizationsPanel";
import { OrganizationDetailPage } from "../pages/organizations/OrganizationDetailPage";
import { AdminBookletsPage } from "../pages/admin/AdminBookletsPage";
import { AdminOrganizationsPage } from "../pages/admin/AdminOrganizationsPage";
import { OrganizerPostsPage } from "../pages/organizer/OrganizerPostsPage";

/**
 * UX-27, UX-29, UX-30, UX-31 (UX-аудит 22.12.2026): системное окно вместо окна сайта, кнопка без занятого состояния,
 * потеря набранного текста, техническая подсказка.
 * Известные баги: тесты красные до исправления приложения. Контрольные тесты («контроль: …») зелёные.
 */
let ux: UxWorld;
const ORG_ID = "0e000001-0000-4000-8000-000000000000";
const summary = { id: ORG_ID, name: "Добрые руки", logoUrl: null, logoThumbnailUrl: null, logoCrop: null };

beforeEach(() => { ux = uxWorld(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("UX-27 / Выход из организации: подтверждение", () => {
  const details = {
    ...summary, shortName: null, level: "Other", categories: [], customCategories: [], contactPhone: null, movements: [], description: "Помогаем", city: null, contactEmail: null,
    website: null, address: null, facebookUrl: null, telegramUrl: null, instagramUrl: null, vkUrl: null, joinFormUrl: null, coverUrl: null, coverCrop: null, volunteerCount: 1,
    organizerCount: 1, publishedEventsCount: 0, isActive: true, createdAt: "2026-01-01T10:00:00Z", myRole: "Volunteer", hasPendingApplication: false, canManage: false, canApply: false, cannotApplyReason: null,
  };
  let left = 0;
  let systemDialogs = 0;
  beforeEach(() => {
    left = 0; systemDialogs = 0;
    // window.confirm — окно браузера, в jsdom его нет; здесь человек нажимает в нём «Отмена».
    window.confirm = () => { systemDialogs++; return false; };
    ux.route("GET /api/organizations/:id/events", paged());
    ux.route("GET /api/organizations/:id/posts", paged());
    ux.route("GET /api/organizations/:id", ok(details));
    ux.route("GET /api/organizations/mine/memberships", ok([{ organization: summary, role: "Volunteer", joinedAt: "2026-02-01T10:00:00Z" }]));
    ux.route("GET /api/organizations/mine/applications", ok([]));
    ux.route("POST /api/organizations/:id/leave", () => { left++; return { status: 204 }; });
  });

  const places: [string, () => void][] = [
    ["профиль", () => { ux.showAs("Volunteer", <MyOrganizationsPanel />); }],
    ["страница организации", () => { ux.showAs("Volunteer", <OrganizationDetailPage />, "/organizations/:id", `/organizations/${ORG_ID}`); }],
  ];
  for (const [place, open] of places) {
    it(`${place}: спрашивает окно сайта, а не браузера, и без согласия выхода нет`, async () => {
      open();
      fireEvent.click(await screen.findByRole("button", { name: /^Выйти/ }, { timeout: 3000 }));
      await settle();

      expect(left).toBe(0);
      expect(systemDialogs, "системное окно браузера").toBe(0);
      expect(screen.queryByRole("dialog")?.textContent ?? "").toMatch(/Выйти/);
    });
  }
});

describe("UX-29 / Книжки: выгрузка CSV", () => {
  let release: () => void = () => {};
  beforeEach(async () => {
    URL.createObjectURL = () => "blob:csv"; // в jsdom метода нет
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = () => {}; // jsdom не умеет скачивать файлы
    ux.route("GET /api/admin/booklets/requests", ok({ items: [], total: 0, pending: 0, skip: 0, take: 20 }));
    ux.route("GET /api/admin/booklets/export", () => new Promise<RouteResult>(r => { const prev = release; release = () => { prev(); r(ok("номер;ФИО")); }; }));
    ux.showAs("Admin", <AdminBookletsPage />);
  });
  afterEach(() => { release(); release = () => {}; });
  const exportButton = () => screen.findByRole<HTMLButtonElement>("button", { name: /Выгрузить CSV|Выгружаем|Выгрузка/ }, { timeout: 3000 });

  it("пока файл готовится, кнопка занята", async () => {
    fireEvent.click(await exportButton());
    await waitFor(() => expect(ux.calls("GET /api/admin/booklets/export")).toBe(1));

    expect((await exportButton()).disabled).toBe(true);
  });

  it("три нажатия подряд отправляют один запрос", async () => {
    const button = await exportButton();
    fireEvent.click(button); fireEvent.click(button); fireEvent.click(button);
    await settle();

    expect(ux.calls("GET /api/admin/booklets/export")).toBe(1);
  });
});

describe("UX-30 / Публикации: закрытие окна с несохранённым текстом", () => {
  const post = { id: "0c000001-0000-4000-8000-000000000000", organizationId: ORG_ID, text: "Старый текст", eventId: null, eventTitle: null, images: [], files: [], isHidden: false, createdAt: "2026-12-01T10:00:00Z", updatedAt: null };
  const open = async () => {
    ux.route("GET /api/organizer/summary", ok({ organizations: [summary], pendingMembershipApplications: 0, pendingParticipations: 0, unreadNotifications: 0 }));
    ux.route("GET /api/organizations/:id/posts", paged([post]));
    ux.route("GET /api/organizations/:id/events", paged());
    ux.showAs("Organizer", <OrganizerPostsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Изменить публикацию" }, { timeout: 3000 }));
    return screen.findByRole("dialog");
  };
  const type = (dialog: HTMLElement) => fireEvent.change(within(dialog).getByLabelText("Текст публикации"), { target: { value: "Новый длинный рассказ" } });

  it("контроль: без правок окно закрывается сразу", async () => {
    const dialog = await open();
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Закрыть" }).at(-1)!);
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  const ways: [string, (d: HTMLElement) => void][] = [
    ["кнопка «Закрыть»", d => { fireEvent.click(within(d).getAllByRole("button", { name: "Закрыть" }).at(-1)!); }],
    ["Esc", () => { fireEvent.keyDown(document, { key: "Escape" }); }],
    ["нажатие мимо окна", d => { fireEvent.click(d.parentElement!); }],
  ];
  for (const [way, close] of ways) {
    it(`${way}: набранный текст не пропадает без предупреждения`, async () => {
      const dialog = await open();
      type(dialog);
      close(dialog);
      await settle();

      expect(screen.queryByDisplayValue("Новый длинный рассказ")).not.toBeNull();
    });
  }
});

describe("UX-31 / Админка: организаций нет", () => {
  it("подсказка понятна администратору: без пути к скрипту", async () => {
    ux.route("GET /api/organizations/unassigned-organizers", paged());
    ux.showAs("Admin", <AdminOrganizationsPage />);
    const title = await screen.findByText("Организаций нет", {}, { timeout: 3000 });

    expect(title.parentElement!.textContent).not.toMatch(/scripts\/|\.mjs/);
  });
});
