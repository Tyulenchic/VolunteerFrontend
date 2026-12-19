import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../../context/AuthContext";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";
import { NotificationsPage } from "./NotificationsPage";

/**
 * Реестр FE-31 [P4]: ошибка «Показать ещё» заменяет весь список.
 * Первые 20 уведомлений уже на экране; вторая страница не загрузилась (500/403/таймаут).
 * Ожидание: уже показанные 20 остаются, рядом — сообщение и «Повторить». Сейчас: failed=true рисует вместо списка
 * «Не удалось загрузить уведомления», а «Повторить» грузит с нуля.
 * Контроль: вторая страница пришла — на экране все 25, кнопки «Показать ещё» нет.
 * Только сетевой слой; тело ответа снято с настоящего PHP API (GET /api/notifications, e2e-база, 18.12.2026).
 */

let server: FakeServer;
let world: PhpWorld;

const TOTAL = 25;
const note = (i: number) => ({
  id: `eb0c0235-8d0f-4d52-b93f-${String(i).padStart(12, "0")}`, type: "ParticipationApproved", title: `Заявка принята №${i}`,
  message: `Вас ждут на мероприятии «Уборка ${i}».`, isRead: true, createdAt: "2026-12-17T17:10:04Z", readAt: "2026-12-17T18:00:00Z",
  data: JSON.stringify({ eventId: "230e0122-3e66-4033-bd84-f21f172bfd09" }),
});
const all = Array.from({ length: TOTAL }, (_, i) => note(i + 1));

function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user ? <>{children}</> : null;
}

function notifications(secondPage: RouteResult | null) {
  server.routes = new Map([["GET /api/notifications", ({ params }) => {
    const skip = Number(params.skip ?? 0), take = Number(params.take ?? 20);
    if (skip > 0 && secondPage) return secondPage;
    return { status: 200, data: { items: all.slice(skip, skip + take), totalCount: TOTAL, skip, take, unreadCount: 0 } };
  }], ...server.routes]);
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  window.scrollTo = window.scrollTo ?? (() => {});
  world.signIn(phpUser(1, { role: "Volunteer" }));
});

async function openAndLoadMore() {
  renderRoutes([{ path: "/", element: <SignedIn><NotificationsPage /></SignedIn> }]);
  expect(await screen.findByText("Заявка принята №20", {}, { timeout: 3000 })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Показать ещё" }));
}

describe("FE-31 / NotificationsPage: «Показать ещё»", () => {
  it("контроль: вторая страница пришла — видны все 25", async () => {
    notifications(null);
    await openAndLoadMore();

    expect(await screen.findByText("Заявка принята №25", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText("Заявка принята №1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Показать ещё" })).toBeNull();
  });

  for (const [fault, result] of [["500", php500], ["403", php403], ["таймаут", "timeout"]] as [string, RouteResult][]) {
    it(`сбой ${fault} на второй странице: первые 20 остаются, есть «Повторить»`, async () => {
      notifications(result);
      await openAndLoadMore();

      await waitFor(() => expect(screen.queryByRole("button", { name: /Загрузка…/ })).toBeNull(), { timeout: 5000 });
      expect(screen.queryByRole("button", { name: "Повторить" }), "пользователь может повторить").toBeTruthy();
      expect(screen.queryByText("Заявка принята №1"), "уже показанные уведомления не пропали").toBeTruthy();
      expect(screen.queryByText("Заявка принята №20")).toBeTruthy();
    });
  }
});
