import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpEvent, phpUser } from "../../test/phpBackend";
import { installPhpFeed } from "../../test/phpFeed";
import { renderRoutes } from "../../test/render";
import { MyFeedPage } from "./MyFeedPage";

/**
 * Реестр FE-8: MyFeedPage выводит на экран e.message (axios: «Request failed with status code 500»,
 * «timeout of 20000ms exceeded»). Ожидание: человеческий текст, как в остальном сайте (mapApiError), без технических строк.
 * В FakeServer техническое сообщение axios выглядит как «HTTP 500» / «timeout of …ms exceeded» — оно и ловится.
 */

let server: FakeServer;
let world: PhpWorld;
const me = phpUser(1, { firstName: "Вера", lastName: "Волонтёр" });

const RAW = /Request failed|HTTP \d{3}|timeout of \d+ms|status code|Network Error|AxiosError/i;
const HUMAN = /Сервер временно недоступен|нет прав|Недостаточно прав|не отвечает|Не удалось|Проверьте подключение|повторите/i;
const FAULTS: [string, RouteResult][] = [["500", php500], ["403", php403], ["таймаут", "timeout"]];

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.events = [phpEvent(1, { title: "Уборка набережной" })];
  world.participations = [];
  world.signIn(me);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
});

const settle = () => act(async () => { await new Promise(r => setTimeout(r, 200)); });

describe("FE-8: технический текст ошибки не попадает на экран ленты", () => {
  for (const [name, fault] of FAULTS) {
    it(`лента не загрузилась (${name}): понятный текст, без «Request failed…»`, async () => {
      installPhpFeed(server, world, me, () => fault);
      renderRoutes([{ path: "/feed", element: <MyFeedPage /> }], ["/feed"]);
      await waitFor(() => expect(server.requestLog).toContain("GET /api/feed"));
      await settle();

      expect(screen.queryAllByText(RAW), "техническое сообщение на экране").toEqual([]);
      expect(screen.queryAllByText(HUMAN).length).toBeGreaterThan(0);
    });

    it(`подача заявки не удалась (${name}): понятный текст, без «Request failed…»`, async () => {
      installPhpFeed(server, world, me);
      server.routes = new Map([["POST /api/events/:eventId/apply", () => fault], ...server.routes]);
      renderRoutes([{ path: "/feed", element: <MyFeedPage /> }], ["/feed"]);
      const card = (await screen.findByText("Уборка набережной", {}, { timeout: 3000 })).closest("article") as HTMLElement;
      fireEvent.click(within(card).getByRole("button", { name: /Записаться/ }));
      await waitFor(() => expect(server.requestLog.some(r => r.startsWith("POST /api/events/"))).toBe(true));
      await settle();

      expect(screen.queryAllByText(RAW), "техническое сообщение на экране").toEqual([]);
      expect(screen.queryAllByText(HUMAN).length).toBeGreaterThan(0);
    });
  }

  it("409 «Мероприятие заполнено»: показан текст сервера, а не технический", async () => {
    installPhpFeed(server, world, me);
    world.events[0].maxParticipants = 1;
    world.events[0].approvedCount = 0;
    server.routes = new Map([["POST /api/events/:eventId/apply", () => ({ status: 409, data: { error: "Мероприятие заполнено — все места заняты.", code: "EventFull", traceId: "t" } })], ...server.routes]);
    renderRoutes([{ path: "/feed", element: <MyFeedPage /> }], ["/feed"]);
    const card = (await screen.findByText("Уборка набережной", {}, { timeout: 3000 })).closest("article") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: /Записаться/ }));
    await settle();

    expect(screen.getByText(/Мероприятие заполнено — все места заняты/)).toBeTruthy();
  });

  it("контроль: лента загрузилась и заявка подана — технических строк нет", async () => {
    installPhpFeed(server, world, me);
    renderRoutes([{ path: "/feed", element: <MyFeedPage /> }], ["/feed"]);
    const card = (await screen.findByText("Уборка набережной", {}, { timeout: 3000 })).closest("article") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: /Записаться/ }));
    await waitFor(() => expect(world.participations.length).toBe(1));
    await settle();

    expect(screen.getByText(/Заявка успешно отправлена/)).toBeTruthy();
    expect(screen.queryAllByText(RAW)).toEqual([]);
  });
});
