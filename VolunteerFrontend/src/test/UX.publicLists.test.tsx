import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { FAULTS, ok, RETRY, settle, uxWorld, type UxWorld } from "./uxHarness";
import { php500, phpEvent, phpNews, phpPaging, phpUser } from "./phpBackend";
import { installPhpFeed } from "./phpFeed";
import type { RouteResult } from "./fakeServer";
import { VolunteersPage } from "../pages/volunteers/VolunteersPage";
import { NewsPage } from "../pages/news/NewsPage";
import { OrganizationsPage } from "../pages/organizations/OrganizationsPage";
import { EventsPage } from "../pages/events/EventsPage";
import { MyFeedPage } from "../pages/feed/MyFeedPage";

/**
 * UX-25, UX-26, UX-28 (UX-аудит 22.12.2026): публичные списки не дают следующего шага или называют неверное число.
 * Известные баги: тесты красные до исправления приложения. Контрольные тесты («контроль: …») зелёные.
 */
declare const process: { listeners(e: string): ((r: unknown) => void)[]; on(e: string, l: (r: unknown) => void): void; removeAllListeners(e: string): void };

let ux: UxWorld;
beforeEach(() => { ux = uxWorld(); });

describe("UX-25 / Волонтёры: сбой загрузки", () => {
  const person = (n: number) => ({ ...phpUser(n), firstName: "Иван", lastName: `Иванов${n}`, createdAt: "2026-01-01T10:00:00Z", middleName: null, birthYear: null, city: null, bookNumber: null, bio: null, socialLinks: [], avatarUrl: null, events: null, phoneNumber: null });
  const all = Array.from({ length: 60 }, (_, i) => person(i + 1));
  const serve = (more?: RouteResult) => ux.route("GET /api/users/volunteers", ({ params }) => {
    const [skip, take] = phpPaging(params.skip, params.take, 20);
    return skip > 0 && more ? more : ok({ items: all.slice(skip, skip + take), totalCount: all.length, skip, take });
  });
  const cards = () => screen.queryAllByText(/Иванов\d+/).length;

  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: есть кнопка «Повторить»`, async () => {
      ux.route("GET /api/users/volunteers", result);
      ux.show(<VolunteersPage />);
      await screen.findByText(/Не удалось загрузить/, {}, { timeout: 3000 });

      expect(screen.queryByRole("button", { name: RETRY })).not.toBeNull();
    });
  }

  it("контроль: «Показать ещё» догружает остальных", async () => {
    serve();
    ux.show(<VolunteersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Показать ещё/ }, { timeout: 3000 }));
    await waitFor(() => expect(cards()).toBe(60));
  });

  it("сбой догрузки: прежние карточки на месте, ошибка видна", async () => {
    serve("network");
    // Приложение не ловит этот отказ (PeopleDirectory: у more() нет catch). Здесь он учтён, чтобы сбой был виден только в проверке ниже.
    const previous = process.listeners("unhandledRejection");
    process.removeAllListeners("unhandledRejection");
    process.on("unhandledRejection", () => {});
    try {
      ux.show(<VolunteersPage />);
      fireEvent.click(await screen.findByRole("button", { name: /Показать ещё/ }, { timeout: 3000 }));
      await waitFor(() => expect(ux.calls("GET /api/users/volunteers")).toBe(2));
      await settle();
    } finally {
      process.removeAllListeners("unhandledRejection");
      previous.forEach(l => process.on("unhandledRejection", l));
    }

    expect(cards()).toBe(48);
    expect(screen.queryAllByText(/Не удалось/).length).toBeGreaterThan(0);
  });
});

describe("UX-26 / Ничего не найдено: сброс поиска и фильтров", () => {
  const RESET = /Сбросить|Очистить фильтр|Показать все/;

  it("новости: после пустого поиска есть кнопка сброса, она возвращает список", async () => {
    ux.world.news = [phpNews(1), phpNews(2)];
    ux.show(<NewsPage />);
    await screen.findByText("Новость №001", {}, { timeout: 3000 });
    fireEvent.change(screen.getByPlaceholderText("Поиск новостей..."), { target: { value: "нет такого" } });
    await screen.findByText("Ничего не найдено", {}, { timeout: 3000 });

    const reset = screen.queryByRole("button", { name: RESET });
    expect(reset).not.toBeNull();
    fireEvent.click(reset!);
    expect(await screen.findByText("Новость №001")).toBeTruthy();
  });

  it("организации: после пустого поиска есть кнопка сброса", async () => {
    ux.show(<OrganizationsPage />);
    fireEvent.change(await screen.findByLabelText("Поиск организации"), { target: { value: "нет такой" } });
    await screen.findByText("Ничего не найдено", {}, { timeout: 3000 });
    await settle(400);

    expect(screen.queryByRole("button", { name: RESET })).not.toBeNull();
  });
});

describe("UX-28 / Мероприятия: число, пока список неизвестен", () => {
  const ZERO = /^0\s+мероприятий$/;

  it("контроль: мероприятий действительно нет — число 0 честное", async () => {
    ux.show(<EventsPage />);
    await settle(300);
    expect(screen.queryByText(ZERO)).not.toBeNull();
  });

  it("пока список грузится, не написано «0 мероприятий»", async () => {
    let release = () => {};
    ux.route("GET /api/events/actual", () => new Promise<RouteResult>(r => { release = () => r(ok({ items: [phpEvent(1)], totalCount: 1, skip: 0, take: 100 })); }));
    ux.show(<EventsPage />);
    await screen.findByRole("status", { name: "Загрузка мероприятий" }, { timeout: 3000 });
    const claimed = screen.queryByText(ZERO);
    release();
    await settle();

    expect(claimed).toBeNull();
  });

  it("сбой 500: над ошибкой не написано «0 мероприятий»", async () => {
    ux.route("GET /api/events/actual", php500);
    ux.show(<EventsPage />);
    await screen.findByText("Не удалось загрузить мероприятия", {}, { timeout: 3000 });

    expect(screen.queryByText(ZERO)).toBeNull();
  });
});

describe("UX-28 / Лента: мероприятий нет совсем", () => {
  const APPLIED = /Вы уже подали заявки на все/;
  const open = async () => {
    ux.showAs("Volunteer", <MyFeedPage />);
    await screen.findByText("Ближайшие мероприятия", {}, { timeout: 3000 });
  };
  const me = () => ux.world.users.find(u => u.id === ux.world.sessionUserId)!;

  it("человек без заявок не читает «Вы уже подали заявки на все»", async () => {
    ux.signIn("Volunteer");
    installPhpFeed(ux.server, ux.world, me());
    await open();

    expect(screen.queryByText("Нет актуальных мероприятий")).not.toBeNull();
    expect(screen.queryByText(APPLIED)).toBeNull();
  });
});
