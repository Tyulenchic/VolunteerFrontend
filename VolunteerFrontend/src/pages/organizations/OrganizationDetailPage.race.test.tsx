import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { FakeServer } from "../../test/fakeServer";
import { renderRoutes } from "../../test/render";
import { OrganizationDetailPage } from "./OrganizationDetailPage";

/**
 * Реестр FE-12: запросы без защиты от гонок (нет AbortController / «последний запрос побеждает»).
 * Страница организации: человек открыл организацию А (сервер отвечает медленно) и сразу перешёл на организацию Б.
 * Б ответила быстро, А — позже. Ожидание: на адресе Б показана Б; поздний ответ А ничего не перезаписывает.
 * Ответ GET /api/organizations/{id} — форма снята с настоящего PHP API (OrganizationPresenter::details).
 * VolunteerBasePage из реестра в GitHub main нет (только в локальной копии, PROC-6).
 */

const A = "0a000000-0000-4000-8000-00000000000a";
const B = "0a000000-0000-4000-8000-00000000000b";
let server: FakeServer;
let releaseA: () => void;

const details = (id: string, name: string) => ({
  id, name, shortName: null, level: "Other", categories: [], customCategories: [], contactPhone: null, movements: [], description: `Описание: ${name}`,
  city: "Тирасполь", contactEmail: null, website: null, address: null, facebookUrl: null, telegramUrl: null, instagramUrl: null, vkUrl: null,
  joinFormUrl: null, logoUrl: null, logoThumbnailUrl: null, logoCrop: null, coverUrl: null, coverCrop: null, volunteerCount: 0, organizerCount: 1,
  publishedEventsCount: 0, isActive: true, createdAt: "2026-12-17T17:03:46Z", myRole: null, hasPendingApplication: false, canManage: false,
  canApply: false, cannotApplyReason: "Войдите, чтобы подать заявку.",
});

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  const slowA = new Promise<void>(r => { releaseA = r; });
  server.routes.set("GET /api/organizations/:id", async ({ path }) => {
    if (path.id === A) { await slowA; return { status: 200, data: details(A, "Экодобро") }; }
    return { status: 200, data: details(B, "Добрые руки") };
  });
  for (const sub of ["events", "posts", "members", "organizers", "videos", "gallery"]) {
    server.routes.set(`GET /api/organizations/:id/${sub}`, () => ({ status: 200, data: { items: [], totalCount: 0, skip: 0, take: 20 } }));
  }
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  window.scrollTo = window.scrollTo ?? (() => {});
});

const heading = () => screen.queryAllByRole("heading", { level: 1 }).map(h => h.textContent ?? "").join(" | ");

describe("FE-12: быстрый переход между организациями", () => {
  it("контроль: без гонки страница Б показывает Б", async () => {
    renderRoutes([{ path: "/organizations/:id", element: <OrganizationDetailPage /> }], [`/organizations/${B}`]);
    await waitFor(() => expect(heading()).toContain("Добрые руки"));
  });

  it("поздний ответ организации А не заменяет открытую организацию Б", async () => {
    const { router } = renderRoutes([{ path: "/organizations/:id", element: <OrganizationDetailPage /> }], [`/organizations/${A}`]);
    await waitFor(() => expect(server.requestLog).toContain(`GET /api/organizations/${A}`));

    await act(async () => { await router.navigate(`/organizations/${B}`); });
    await waitFor(() => expect(heading()).toContain("Добрые руки"));
    await act(async () => { releaseA(); await new Promise(r => setTimeout(r, 100)); });

    expect(router.state.location.pathname).toBe(`/organizations/${B}`);
    expect(heading(), "на адресе Б показана чужая организация").toContain("Добрые руки");
    expect(screen.queryByText("Описание: Экодобро")).toBeNull();
  });
});
