import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";
import { AdminVideoLinksPage } from "./AdminVideoLinksPage";

/**
 * Реестр FE-13: AdminVideoLinksPage выводит на экран (e as Error).message — у axios это «Request failed with status code 500»
 * или «timeout of 20000ms exceeded». Ожидание: человеческий текст (mapApiError / adminErrorMessage), как в остальной админке.
 * В FakeServer техническое сообщение axios выглядит как «HTTP 500» / «timeout of …ms exceeded».
 * Ответ GET /api/video-links снят с настоящего PHP API (VideoLinkPresenter).
 */

let server: FakeServer;
let world: PhpWorld;
const RAW = /Request failed|HTTP \d{3}|timeout of \d+ms|status code|Network Error/i;
const HUMAN = /Сервер временно недоступен|нет прав|Недостаточно прав|не отвечает|Не удалось/i;

const video = {
  id: "b2192eff-166b-40f4-ba1c-b1ee534c3df7", title: "Субботник на набережной", description: null, url: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
  thumbnailUrl: "https://img.youtube.com/vi/aaaaaaaaaaa/hqdefault.jpg", hasCustomCover: false, coverCrop: null, organizationId: null, organizationName: null,
  sortOrder: 0, createdByUserId: "e2e00000-0000-4000-8000-000000000001", createdByUserFullName: "Админ Тестовый", createdAt: "2026-12-18T07:23:13Z", updatedAt: null,
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.signIn(phpUser(100, { role: "Admin", adminSections: null }));
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
});

async function open(answer: RouteResult) {
  server.routes.set("GET /api/video-links", () => answer);
  renderRoutes([{ path: "/", element: <AdminVideoLinksPage /> }]);
  await waitFor(() => expect(server.requestLog).toContain("GET /api/video-links"));
  await act(async () => { await new Promise(r => setTimeout(r, 150)); });
}

describe("FE-13: ошибка загрузки видео — понятным текстом", () => {
  it("контроль: список загрузился, технических строк нет", async () => {
    await open({ status: 200, data: { items: [video], totalCount: 1, skip: 0, take: 20 } });
    expect(await screen.findByText("Субботник на набережной")).toBeTruthy();
    expect(screen.queryAllByText(RAW)).toEqual([]);
  });

  for (const [name, fault] of [["500", php500], ["403", php403], ["таймаут", "timeout"]] as [string, RouteResult][]) {
    it(`сбой ${name}: понятный текст, без «Request failed…»`, async () => {
      await open(fault);

      expect(screen.queryAllByText(RAW), "техническое сообщение на экране").toEqual([]);
      expect(screen.queryAllByText(HUMAN).length).toBeGreaterThan(0);
    });
  }
});
