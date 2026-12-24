import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MY_ID, ok, settle, signedInPage } from "./signedInPage";
import { php403, php500, phpError, phpEvent } from "./phpBackend";
import { renderRoutes } from "./render";
import { AdminRoute } from "../components/ProtectedRoute";
import { AdminBookletsPage } from "../pages/admin/AdminBookletsPage";
import { CoordinationPage } from "../pages/coordination/CoordinationPage";
import { EventsPage } from "../pages/events/EventsPage";
import { Gallery } from "../pages/home/sections/Gallery";
import { OrganizationsPage } from "../pages/organizations/OrganizationsPage";
import { OrganizerOrganizationPage } from "../pages/organizer/OrganizerOrganizationPage";
import { OrganizerPostsPage } from "../pages/organizer/OrganizerPostsPage";
import { ProfilePage } from "../pages/profile/ProfilePage";
import { VideosPage } from "../pages/videos/VideosPage";

/** Простые недочёты UX-аудита 22.12.2026: сбой не выглядит пустотой, набранное не пропадает, действие не повторяется. */
const ORG_ID = "0e000001-0000-4000-8000-000000000000";
const LONG = { timeout: 3000 };
const paged = (items: unknown[] = []) => ok({ items, totalCount: items.length, skip: 0, take: 100 });
const summary = { id: ORG_ID, name: "Добрые руки", logoUrl: null, logoThumbnailUrl: null, logoCrop: null };
let app: ReturnType<typeof signedInPage>;

beforeEach(() => {
  app = signedInPage();
  for (const url of ["/api/users/cities", "/api/organizations/mine/memberships", "/api/organizations/mine/applications", "/api/organizations/categories"]) app.route(`GET ${url}`, ok([]));
  app.route("GET /api/booklet", ok({ booklet: null, request: null, canRequest: true }));
});

describe("сбой загрузки не выдаётся за пустоту", () => {
  it("UX-28: над ошибкой не написано «0 мероприятий»", async () => {
    app.route("GET /api/events/actual", php500);
    renderRoutes([{ path: "/", element: <EventsPage /> }]);
    await screen.findByText("Не удалось загрузить мероприятия", {}, LONG);
    expect(screen.queryByText(/^0\s/)).toBeNull();
  });

  it("UX-11: галерея на главной", async () => {
    app.route("GET /api/video-links", php500);
    renderRoutes([{ path: "/", element: <Gallery /> }]);
    await screen.findByText(/^Не удалось загрузить видео\./, {}, LONG);
    app.route("GET /api/video-links", paged());
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await screen.findByText(/Материалы пока не добавлены/);
  });

  it("UX-09: участники организации", async () => {
    app.route("GET /api/organizations/:id/members", php403);
    app.route("GET /api/organizations/:id", ok({
      ...summary, shortName: null, level: "Other", categories: [], customCategories: [], contactPhone: null, movements: [], description: "Помогаем", city: null,
      contactEmail: null, website: null, address: null, facebookUrl: null, telegramUrl: null, instagramUrl: null, vkUrl: null, joinFormUrl: null, coverUrl: null,
      coverCrop: null, volunteerCount: 1, organizerCount: 1, publishedEventsCount: 0, isActive: true, createdAt: "2026-01-01T10:00:00Z", myRole: "Organizer",
      hasPendingApplication: false, canManage: true, canApply: false, cannotApplyReason: null,
    }));
    app.show("Organizer", <OrganizerOrganizationPage organizationId={ORG_ID} />);
    await screen.findByText(/^Не удалось загрузить участников\./, {}, LONG);
    expect(screen.queryByText("Пока никого")).toBeNull();
  });

  it("UX-12: «Как видят другие» показывает ошибку с «Повторить», а не вечную загрузку", async () => {
    const me = app.server.routes.get("GET /api/users/me")!;
    app.route("GET /api/users/:id", php500);
    app.route("GET /api/users/me", me);
    app.show("Volunteer", <ProfilePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Настройки профиля" }, LONG));
    fireEvent.click(await screen.findByText("Как видят другие"));
    await screen.findByText(/^Не удалось загрузить публичный вид\./);
    expect(screen.getByRole("button", { name: "Повторить" })).toBeTruthy();
  });
});

describe("«Показать ещё»", () => {
  const video = (n: number) => ({
    id: `v${n}`, title: `Видео №${n}`, description: null, url: `https://vk.com/video${n}`, thumbnailUrl: null, hasCustomCover: false, coverCrop: null,
    organizationId: null, organizationName: null, sortOrder: n, createdByUserId: MY_ID, createdByUserFullName: null, createdAt: "2026-12-01T10:00:00Z", updatedAt: null,
  });
  const cards = () => screen.queryAllByRole("button", { name: /^Смотреть видео/ }).length;

  it("UX-14: двойной клик не добавляет повторов, сбой не убирает показанное", async () => {
    let fail = true;
    app.route("GET /api/video-links", ({ params }) => {
      const skip = Number(params.skip ?? 0);
      if (skip > 0 && fail) return php500;
      return ok({ items: [1, 2, 3, 4].slice(skip, skip + 2).map(video), totalCount: 4, skip, take: 2 });
    });
    renderRoutes([{ path: "/", element: <VideosPage /> }]);
    fireEvent.click(await screen.findByRole("button", { name: "Показать ещё" }, LONG));
    await screen.findByText("Не удалось загрузить остальные видео.");
    expect(cards()).toBe(2);

    fail = false;
    const more = screen.getByRole("button", { name: "Показать ещё" });
    fireEvent.click(more);
    fireEvent.click(more);
    await waitFor(() => expect(cards()).toBeGreaterThan(2));
    await settle();
    expect(cards()).toBe(4);
  });

  it("UX-15: сбой догрузки оставляет показанные организации", async () => {
    app.route("GET /api/organizations", ({ params }) => Number(params.skip ?? 0) > 0 ? php500 : ok({
      items: [{ ...summary, shortName: null, level: "Other", categories: [], movementsCount: 0, shortDescription: "", city: null, coverThumbnailUrl: null, coverCrop: null, volunteerCount: 0, publishedEventsCount: 0, isActive: true }],
      totalCount: 2, skip: 0, take: 1,
    }));
    renderRoutes([{ path: "/", element: <OrganizationsPage /> }]);
    fireEvent.click(await screen.findByRole("button", { name: /Показать ещё/ }, LONG));
    await screen.findByText(/^Не удалось загрузить организации\./);
    expect(screen.getByText("Добрые руки")).toBeTruthy();
  });
});

it("UX-13: старая ошибка сервера исчезает при новой смене пароля", async () => {
  app.route("GET /api/auth/sessions", ok([]));
  app.route("PUT /api/users/me/password", phpError(400, "Неверный текущий пароль.", "Domain"));
  app.show("Volunteer", <ProfilePage />);
  fireEvent.click(await screen.findByRole("button", { name: /Редактировать профиль/ }, LONG));
  fireEvent.click(await screen.findByRole("tab", { name: /Безопасность/ }));
  const submit = (repeat: string) => {
    fireEvent.change(screen.getByLabelText("Текущий пароль"), { target: { value: "old-password" } });
    fireEvent.change(screen.getByLabelText(/^Новый пароль/), { target: { value: "new-password-1" } });
    fireEvent.change(screen.getByLabelText("Повторите новый пароль"), { target: { value: repeat } });
    fireEvent.submit(screen.getByLabelText("Текущий пароль").closest("form")!);
  };
  submit("new-password-1");
  await screen.findByText("Неверный текущий пароль.");
  submit("new-password-2");
  await screen.findByText("Пароли не совпадают");
  expect(screen.queryByText("Неверный текущий пароль.")).toBeNull();
});

it("UX-24: без прав в раздел не пускают и объясняют почему", async () => {
  app.show("Volunteer", null).unmount();
  renderRoutes([
    { element: <AdminRoute />, children: [{ path: "/admin", element: <p>Панель</p> }] },
    { path: "/profile", element: <p>Профиль</p> },
  ], ["/admin"]);
  await screen.findByText("Профиль", {}, LONG);
  expect(screen.getByRole("alert").textContent).toBe("У вас нет доступа к этому разделу.");
  expect(screen.queryByText("Панель")).toBeNull();
});

it("UX-17: книжка передаётся только после подтверждения и один раз", async () => {
  let puts = 0;
  app.route("GET /api/admin/booklets/requests", ok({ items: [], total: 0, pending: 0, skip: 0, take: 20 }));
  app.route("GET /api/admin/booklets/duplicates", ok({ accounts: [], orphans: [{
    id: "b1", label: "V-00414", number: 414, lastName: "Иванов", firstName: "Пётр", middleName: null, birthYear: 1990, issuedAt: null, userId: null,
    accountEmail: null, accountDeleted: true, version: 1, candidates: [{ id: MY_ID, email: "new@example.test", name: "Пётр Иванов" }],
  }] }));
  app.route("PUT /api/admin/booklets/:id/account", () => { puts++; return ok({ id: "b1" }); });
  app.show("Admin", <AdminBookletsPage />);
  fireEvent.click(await screen.findByRole("button", { name: /Дубли/ }, LONG));
  const give = await screen.findByRole("button", { name: "Передать new@example.test" });
  fireEvent.click(give);
  const dialog = await screen.findByRole("dialog");
  expect(dialog.textContent).toMatch(/V-00414.*new@example\.test/);
  expect(puts).toBe(0);
  fireEvent.click(within(dialog).getByRole("button", { name: "Передать" }));
  await waitFor(() => expect(puts).toBe(1));
});

it("UX-30: окно публикации не закрывается молча вместе с набранным текстом", async () => {
  app.route("GET /api/organizer/summary", ok({ organizations: [summary], pendingMembershipApplications: 0, pendingParticipations: 0, unreadNotifications: 0 }));
  app.route("GET /api/organizations/:id/posts", paged([{ id: "p1", organizationId: ORG_ID, text: "Старый текст", eventId: null, eventTitle: null, images: [], files: [], isHidden: false, createdAt: "2026-12-01T10:00:00Z", updatedAt: null }]));
  app.route("GET /api/organizations/:id/events", paged());
  app.show("Organizer", <OrganizerPostsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Изменить публикацию" }, LONG));
  fireEvent.change(within(await screen.findByRole("dialog")).getByLabelText("Текст публикации"), { target: { value: "Новый рассказ" } });

  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(await screen.findByRole("button", { name: "Отмена" }));
  expect(screen.getByDisplayValue("Новый рассказ")).toBeTruthy();

  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(await screen.findByRole("button", { name: "Закрыть без сохранения" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

describe("Задачи и команды: набранное не пропадает", () => {
  const event = { ...phpEvent(1), organizationId: ORG_ID, organizationName: "Добрые руки" };
  const board = { event: { ...event, editable: true }, participants: [], people: [], teams: [], tasks: [], needs: [], bringItems: [] };
  let down = false;
  beforeEach(async () => {
    down = false;
    app.route("GET /api/coordination/events", paged([{ ...event, participants: 0, teams: 0, tasks: 0, pendingReviews: 0, openNeeds: 0 }]));
    app.route("GET /api/coordination/events/:id", () => (down ? php500 : ok(board)));
    app.route("POST /api/coordination/events/:id/tasks", () => { down = true; return php500; });
    app.show("Organizer", <CoordinationPage />);
    await screen.findByRole("button", { name: /Новая задача/ }, LONG);
  });

  it("UX-32: сбой сохранения и перечитывания оставляет окно с задачей", async () => {
    fireEvent.click(screen.getByRole("button", { name: /Новая задача/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Название задачи"), { target: { value: "Раздать воду" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    await screen.findByText(/На экране прежние данные/, {}, LONG);
    expect(screen.getByDisplayValue("Раздать воду")).toBeTruthy();
  });

  it("UX-34: несохранённая строка «Взять с собой» остаётся после перехода на другую вкладку", async () => {
    const tab = (name: RegExp) => fireEvent.click(within(screen.getByRole("group", { name: "Раздел" })).getByRole("button", { name }));
    tab(/Взять с собой/);
    fireEvent.click(screen.getByRole("button", { name: /Добавить строку/ }));
    fireEvent.change(screen.getByLabelText("Что взять, строка 1"), { target: { value: "Перчатки" } });
    tab(/Задачи/);
    expect(screen.queryByRole("button", { name: /Добавить строку/ })).toBeNull();
    tab(/Взять с собой/);
    expect(screen.getByDisplayValue("Перчатки")).toBeTruthy();
  });

  it("«Взять с собой»: строка с количеством без названия не удаляется молча", async () => {
    fireEvent.click(within(screen.getByRole("group", { name: "Раздел" })).getByRole("button", { name: /Взять с собой/ }));
    fireEvent.click(screen.getByRole("button", { name: /Добавить строку/ }));
    fireEvent.change(screen.getByLabelText("Сколько, строка 1"), { target: { value: "2 пары" } });
    expect(screen.getByRole("alert").textContent).toMatch(/Строка 1: напишите, что взять/);
    fireEvent.change(screen.getByLabelText("Что взять, строка 1"), { target: { value: "Перчатки" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByRole("button", { name: "Сохранить список" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
