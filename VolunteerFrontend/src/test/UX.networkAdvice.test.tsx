import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { FakeServer, type RouteResult } from "./fakeServer";
import { PhpWorld, php403, php500, php503, phpEvent, phpNews } from "./phpBackend";
import { renderRoutes } from "./render";
import { NewsPage } from "../pages/news/NewsPage";
import { NewsDetailPage } from "../pages/news/NewsDetailPage";
import { News } from "../pages/home/sections/News";
import { UserProfilePage } from "../pages/profile/UserProfilePage";
import { EventsPage } from "../pages/events/EventsPage";
import { EventDetailPage } from "../pages/events/EventDetailPage";
import { OrganizationsPage } from "../pages/organizations/OrganizationsPage";
import { OrganizationDetailPage } from "../pages/organizations/OrganizationDetailPage";

/**
 * UX-38 (UX-аудит 22.12.2026): «Проверьте соединение» уместно, только когда ответа от сервера нет.
 * Если сервер ответил 500, 503 или 403, интернет у человека работает и совет уводит его не туда.
 * Известный баг: тесты с кодом ответа красные до исправления приложения. Контроль «нет сети» зелёный.
 */

let server: FakeServer;
const ID = "0a000000-0000-4000-8000-000000000002";
const EVENT_ID = phpEvent(1).id;
const NEWS_ID = phpNews(1).id;
const ADVICE = /проверьте (соединение|подключение|интернет)/i;

const SCREENS: { name: string; key: string; url: string; path: string; at: string; node: ReactNode }[] = [
  { name: "Новости", key: "GET /api/news/actual", url: "/api/news/actual", path: "/", at: "/", node: <NewsPage /> },
  { name: "Страница новости", key: "GET /api/news/:id", url: `/api/news/${NEWS_ID}`, path: "/news/:id", at: `/news/${NEWS_ID}`, node: <NewsDetailPage /> },
  { name: "Новости на главной", key: "GET /api/news/actual", url: "/api/news/actual", path: "/", at: "/", node: <News /> },
  { name: "Чужой профиль", key: "GET /api/users/:id", url: `/api/users/${ID}`, path: "/users/:id", at: `/users/${ID}`, node: <UserProfilePage /> },
  { name: "Мероприятия", key: "GET /api/events/actual", url: "/api/events/actual", path: "/", at: "/", node: <EventsPage /> },
  { name: "Страница мероприятия", key: "GET /api/events/:id", url: `/api/events/${EVENT_ID}`, path: "/events/:id", at: `/events/${EVENT_ID}`, node: <EventDetailPage /> },
  { name: "Организации", key: "GET /api/organizations", url: "/api/organizations", path: "/", at: "/", node: <OrganizationsPage /> },
  { name: "Страница организации", key: "GET /api/organizations/:id", url: `/api/organizations/${ID}`, path: "/organizations/:id", at: `/organizations/${ID}`, node: <OrganizationDetailPage /> },
];
const ANSWERED: [string, RouteResult][] = [["500", php500], ["503", php503], ["403", php403]];

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  new PhpWorld(server);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  Element.prototype.scrollIntoView = () => {}; // в jsdom метода нет
});

async function open(s: (typeof SCREENS)[number], result: RouteResult) {
  server.routes = new Map([[s.key, () => result], ...[...server.routes].filter(([k]) => k !== s.key)]);
  renderRoutes([{ path: s.path, element: s.node }], [s.at]);
  await waitFor(() => expect(server.requestLog.some(r => r.endsWith(s.url))).toBe(true), { timeout: 3000 });
  await act(async () => { await new Promise(r => setTimeout(r, 150)); });
  // Сбой виден, повтор есть: иначе тест прошёл бы на пустой странице.
  expect(screen.queryAllByText(/Не удалось/).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: "Повторить" })).not.toBeNull();
}

for (const s of SCREENS) {
  describe(`UX-38 / ${s.name}: совет проверить интернет`, () => {
    it("контроль: ответа нет (нет сети) — просим проверить соединение", async () => {
      await open(s, "network");
      expect(screen.queryAllByText(ADVICE).length).toBeGreaterThan(0);
    });
    for (const [code, result] of ANSWERED) {
      it(`сервер ответил ${code} — про интернет не пишем`, async () => {
        await open(s, result);
        expect(screen.queryAllByText(ADVICE)).toHaveLength(0);
      });
    }
  });
}
