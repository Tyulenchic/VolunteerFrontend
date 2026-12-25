import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { settle, uxWorld, type UxWorld } from "./uxHarness";
import { php500 } from "./phpBackend";
import { OrganizationDetailPage } from "../pages/organizations/OrganizationDetailPage";

/**
 * UX-18 (UX-аудит 22.12.2026): ошибка действия показана только всплывающим сообщением, которое исчезает само.
 * Проверено на настоящем действии: волонтёр подаёт заявку в организацию, сервер отвечает 500.
 * Известный баг: тесты красные до исправления приложения. Контроль зелёный.
 */
let ux: UxWorld;
const ORG_ID = "0e000001-0000-4000-8000-000000000000";
const ERROR = /Не удалось отправить заявку|Внутренняя ошибка сервера|Сервер временно недоступен/;

const org = {
  id: ORG_ID, name: "Добрые руки", shortName: null, level: "Other", categories: [], customCategories: [], contactPhone: null, movements: [], description: "Помогаем",
  city: null, contactEmail: null, website: null, address: null, facebookUrl: null, telegramUrl: null, instagramUrl: null, vkUrl: null, joinFormUrl: null,
  logoUrl: null, logoThumbnailUrl: null, logoCrop: null, coverUrl: null, coverCrop: null, volunteerCount: 0, organizerCount: 1, publishedEventsCount: 0,
  isActive: true, createdAt: "2026-01-01T10:00:00Z", myRole: null, hasPendingApplication: false, canManage: false, canApply: true, cannotApplyReason: null,
};

beforeEach(() => {
  ux = uxWorld();
  const empty = { status: 200, data: { items: [], totalCount: 0, skip: 0, take: 20 } };
  ux.route("GET /api/organizations/:id/events", empty);
  ux.route("GET /api/organizations/:id/posts", empty);
  ux.route("GET /api/organizations/:id", { status: 200, data: org });
});

async function failedApply() {
  ux.route("POST /api/organizations/:id/apply", php500);
  ux.showAs("Volunteer", <OrganizationDetailPage />, "/organizations/:id", `/organizations/${ORG_ID}`);
  fireEvent.click((await screen.findAllByRole("button", { name: /Подать заявку|Вступить|Стать волонт/ }, { timeout: 3000 }))[0]);
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: /Отправить|Подать/ }));
  await waitFor(() => expect(screen.queryAllByText(ERROR).length).toBeGreaterThan(0), { timeout: 3000 });
}

describe("UX-18 / Всплывающая ошибка", () => {
  it("контроль: ошибка появляется сразу после сбоя", async () => {
    await failedApply();
    expect(screen.getAllByText(ERROR).length).toBeGreaterThan(0);
  });

  it("через 5 секунд ошибка ещё на экране", async () => {
    await failedApply();
    await settle(5000);
    expect(screen.queryAllByText(ERROR).length).toBeGreaterThan(0);
  }, 12_000);

  it("ошибка сразу объявляется программе чтения с экрана (role=alert)", async () => {
    await failedApply();
    expect(screen.queryAllByRole("alert").filter(a => ERROR.test(a.textContent ?? "")).length).toBeGreaterThan(0);
  });

  it("сообщение можно закрыть кнопкой", async () => {
    await failedApply();
    const toast = screen.getAllByText(ERROR)[0].parentElement!;
    expect(within(toast).queryByRole("button", { name: /Закрыть|Скрыть/ })).not.toBeNull();
  });
});
