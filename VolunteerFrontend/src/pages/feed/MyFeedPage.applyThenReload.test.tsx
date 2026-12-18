import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpEvent, phpUser } from "../../test/phpBackend";
import { installPhpFeed } from "../../test/phpFeed";
import { renderRoutes } from "../../test/render";
import { MyFeedPage } from "./MyFeedPage";

/**
 * Реестр FE-7: в MyFeedPage подача заявки и перечитывание ленты стоят в одном try.
 * Заявка сохранена (POST /apply → 201), а перечитывание GET /api/feed упало — сейчас человек видит «ошибку при подаче»
 * и подаёт ещё раз (повтор → 409). Ожидание: после успешной подачи ошибки нет, заявка видна как поданная, дубля нет.
 * Только сетевой слой (FakeServer + PhpWorld + модель GET /api/feed).
 */

let server: FakeServer;
let world: PhpWorld;
const me = phpUser(1, { firstName: "Вера", lastName: "Волонтёр" });
const event = phpEvent(1, { title: "Уборка набережной", maxParticipants: 10 });

const RAW_OR_FAILURE = /Ошибка при подаче|Request failed|HTTP \d{3}|timeout of \d+ms|Не удалось подать/i;

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.events = [structuredClone(event)];
  world.participations = [];
  world.signIn(me);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
});

async function applyFromFeed() {
  renderRoutes([{ path: "/feed", element: <MyFeedPage /> }], ["/feed"]);
  const card = (await screen.findByText("Уборка набережной", {}, { timeout: 3000 })).closest("article") as HTMLElement;
  fireEvent.click(within(card).getByRole("button", { name: /Записаться/ }));
  await waitFor(() => expect(world.participations.length).toBe(1));
  await act(async () => { await new Promise(r => setTimeout(r, 200)); });
  return card;
}

describe("FE-7: перечитывание ленты упало после успешной подачи", () => {
  it("контроль: всё отвечает — успех, заявка подана, ошибок нет", async () => {
    installPhpFeed(server, world, me);
    await applyFromFeed();

    expect(screen.getByText(/Заявка успешно отправлена/)).toBeTruthy();
    expect(screen.queryAllByText(RAW_OR_FAILURE)).toEqual([]);
  });

  const FAULTS: [string, RouteResult][] = [["500", php500], ["403", php403], ["таймаут", "timeout"]];
  for (const [name, fault] of FAULTS) {
    it(`сбой ${name} при перечитывании: ошибки о подаче нет, заявка видна как поданная, повторно подать нельзя`, async () => {
      installPhpFeed(server, world, me, call => (call >= 2 ? fault : undefined));
      const card = await applyFromFeed();

      expect(world.participations.map(p => p.status)).toEqual(["Pending"]);
      expect(screen.queryAllByText(RAW_OR_FAILURE), "человеку сказали, что подача не удалась").toEqual([]);
      expect(within(card).queryByRole("button", { name: /Записаться/ }), "кнопка снова зовёт подать заявку").toBeNull();
    });
  }
});
