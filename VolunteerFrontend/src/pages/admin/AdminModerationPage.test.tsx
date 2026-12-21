import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpError, phpUser, type PhpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";
import { AdminRoute } from "../../components/ProtectedRoute";
import { ADMIN_COUNTERS_CHANGED } from "../../utils/adminCountersEvent";
import { AdminLayout } from "./AdminLayout";
import { AdminModerationPage } from "./AdminModerationPage";

/**
 * PR #2 «Модерация: счётчики на вкладках». Страница рендерится как в App.tsx: AdminRoute → AdminLayout → страница.
 * API-модули и контекст не подменяются: только сеть (FakeServer + PhpWorld), ответы — по контракту PHP:
 * - GET /api/admin/nav-counters — AdminNavCountersService::counters (moderation: avatars/covers/reports, раздел
 *   только при доступе к Moderation);
 * - GET /api/admin/moderation/{avatars|covers}/pending — AvatarModerationService::pending ({ items, totalCount, skip, take });
 * - POST …/approve — 204 (повторное одобрение тоже 204, UserAvatar::approve идемпотентен); …/reject — Reason обязателен;
 * - жалобы — маршруты PhpWorld (DbalAdminReadModel::reports, ModerationService::resolveReport).
 * Счётчики PHP считает так же, как списки: COUNT(*) … WHERE status = 'Pending' / 'Open' (DbalStatisticsReadModel::attentionCounts).
 */

type Pic = { userId: string; displayName: string; status: "Pending" | "Approved" };

let server: FakeServer;
let world: PhpWorld;
let avatars: Pic[];
let covers: Pic[];
/** Подмена ответа nav-counters: сбой или «как есть» (неверные типы от сервера). */
let countersOverride: RouteResult | null;
/** Если задано — следующий ответ nav-counters считается в момент прихода запроса и задерживается до release(). */
let holdNextCounters: { release?: () => void } | null;
const approvePosts: string[] = [];

const admin = phpUser(100, { role: "Admin", firstName: "Анна", lastName: "Админова" });
const target = phpUser(7, { firstName: "Игорь", lastName: "Нарушитель" });

const pic = (n: number, name = `Волонтёр ${n}`): Pic => ({
  userId: `0a${n.toString(16).padStart(6, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`, displayName: name, status: "Pending",
});

function moderationCounts() {
  return {
    avatars: avatars.filter(a => a.status === "Pending").length,
    covers: covers.filter(c => c.status === "Pending").length,
    reports: world.reports.filter(r => r.status === "Open").length,
  };
}

function installModerationApi(s: FakeServer) {
  const who = (auth: string | undefined): PhpUser | RouteResult => {
    if (auth !== `Bearer ${s.validAccess}`) return phpError(401, "Требуется вход в систему. Войдите и повторите действие.", "Unauthorized");
    if (admin.adminSections !== null && !admin.adminSections.includes("moderation")) return php403;
    return admin;
  };
  const ok = (u: PhpUser | RouteResult): u is PhpUser => typeof u === "object" && "id" in u;

  s.routes.set("GET /api/admin/nav-counters", async ({ authorization }) => {
    if (authorization !== `Bearer ${s.validAccess}`) return phpError(401, "Требуется вход в систему.", "Unauthorized");
    if (countersOverride) return countersOverride;
    // Ответ считается в момент прихода запроса, как SELECT на сервере.
    const out: Record<string, unknown> = {};
    if (admin.adminSections === null || admin.adminSections.includes("moderation")) out.moderation = moderationCounts();
    if (holdNextCounters) {
      const h = holdNextCounters;
      holdNextCounters = null;
      await new Promise<void>(r => { h.release = r; });
    }
    return { status: 200, data: out };
  });

  for (const [kind, list] of [["avatars", () => avatars], ["covers", () => covers]] as const) {
    s.routes.set(`GET /api/admin/moderation/${kind}/pending`, ({ authorization, params }) => {
      const u = who(authorization);
      if (!ok(u)) return u;
      const skip = Math.max(0, Number(params.skip ?? 0));
      const take = Math.min(100, Number(params.take ?? 20) || 20);
      const rows = list().filter(a => a.status === "Pending");
      return {
        status: 200,
        data: {
          items: rows.slice(skip, skip + take).map(a => ({
            userId: a.userId, displayName: a.displayName, uploadedAt: "2026-12-20T10:00:00Z", status: "Pending",
            previewUrl: `/api/admin/moderation/${kind}/${a.userId}/image`,
          })),
          totalCount: rows.length, skip, take,
        },
      };
    });
    // Картинку не отдаём: в jsdom нет URL.createObjectURL, для счётчиков она не важна.
    s.routes.set(`GET /api/admin/moderation/${kind}/:userId/image`, () => phpError(404, "Изображение не найдено.", "NotFound"));
    s.routes.set(`POST /api/admin/moderation/${kind}/:userId/approve`, ({ authorization, path }) => {
      const u = who(authorization);
      if (!ok(u)) return u;
      approvePosts.push(`${kind}:${path.userId}`);
      const a = list().find(x => x.userId === path.userId);
      if (!a) return phpError(404, "У пользователя нет аватара.", "NotFound");
      a.status = "Approved";
      return { status: 204 };
    });
    s.routes.set(`POST /api/admin/moderation/${kind}/:userId/reject`, ({ authorization, path, body }) => {
      const u = who(authorization);
      if (!ok(u)) return u;
      const reason = (body as { reason?: unknown } | undefined)?.reason;
      if (typeof reason !== "string" || reason.trim() === "") return { status: 400, data: { error: "Проверьте введённые данные.", code: "ValidationFailed", traceId: "0123456789abcdef", errors: { Reason: ["Поле обязательно для заполнения."] } } };
      const i = list().findIndex(x => x.userId === path.userId);
      if (i < 0) return phpError(404, "У пользователя нет аватара.", "NotFound");
      list().splice(i, 1); // AvatarEraser::releaseAvatar — запись удаляется
      return { status: 204 };
    });
  }
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  installModerationApi(server);
  admin.adminSections = null;
  avatars = []; covers = [];
  countersOverride = null; holdNextCounters = null;
  approvePosts.length = 0;
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: true, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
});
afterEach(() => { holdNextCounters?.release?.(); cleanup(); });

const renderPage = async (search = "") => {
  world.signIn(admin);
  renderRoutes([
    { path: "/profile", element: <div>PROFILE</div> },
    { element: <AdminRoute />, children: [{ path: "/admin/moderation", element: <AdminLayout><AdminModerationPage /></AdminLayout> }] },
  ], [`/admin/moderation${search}`]);
  await screen.findByRole("group", { name: "Раздел модерации" }, { timeout: 3000 });
};

const tab = (name: string) => within(screen.getByRole("group", { name: "Раздел модерации" })).getByRole("button", { name: new RegExp(name) });
/** Число, которое видит администратор на вкладке (null — кружка нет). */
const tabCount = (name: string) => tab(name).querySelector("span > span[aria-hidden]")?.textContent ?? null;
const menuLink = () => within(screen.getByLabelText("Навигация администратора")).getAllByRole("link", { hidden: true }).find(a => a.getAttribute("href")?.endsWith("/admin/moderation"))!;
/** Число у «Модерации» в меню (развёрнутое меню: кружки с aria-hidden). */
const menuCount = () => {
  const nums = Array.from(menuLink().querySelectorAll("span[aria-hidden]")).map(s => s.textContent).filter(t => t && /\d/.test(t));
  return nums[0] ?? null;
};
const countersAsked = () => server.requestLog.filter(r => r === "GET /api/admin/nav-counters").length;

describe("Модерация: счётчики на вкладках — что ждёт решения", () => {
  it("показывает числа на вкладках Аватары/Обложки/Жалобы, их сумма равна числу у «Модерации» в меню", async () => {
    avatars = [pic(1), pic(2)]; covers = [pic(3)];
    world.report(1, target); world.report(2, target); world.report(3, target);

    await renderPage();

    await waitFor(() => expect(tabCount("Аватары")).toBe("2"));
    expect(tabCount("Обложки")).toBe("1");
    // Жалобы видны сразу, без открытия вкладки «Жалобы» (раньше число появлялось только после её открытия).
    expect(tabCount("Жалобы")).toBe("3");
    expect(tabCount("Запрещённые выражения")).toBeNull();
    await waitFor(() => expect(menuCount()).toBe("6"));
    // Для экранного диктора — фраза, а не голая цифра.
    expect(tab("Аватары").textContent).toContain("Аватаров на проверке: 2");
    expect(tab("Жалобы").textContent).toContain("Открытых жалоб: 3");
  });

  it("после одобрения аватара число на вкладке и в меню уменьшается, аватар одобрен на сервере", async () => {
    avatars = [pic(1, "Мария"), pic(2, "Олег")]; covers = [pic(3)];
    await renderPage();
    await waitFor(() => expect(tabCount("Аватары")).toBe("2"));

    const card = (await screen.findByText("Мария")).closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: /Одобрить/ }));

    await waitFor(() => expect(tabCount("Аватары")).toBe("1"));
    await waitFor(() => expect(menuCount()).toBe("2"));
    expect(avatars.find(a => a.displayName === "Мария")!.status).toBe("Approved");
    expect(screen.queryByText("Мария")).toBeNull();
  });

  it("двойной клик по «Одобрить» — один запрос, число уменьшается ровно на 1", async () => {
    avatars = [pic(1, "Мария"), pic(2, "Олег"), pic(3, "Ира")];
    await renderPage();
    await waitFor(() => expect(tabCount("Аватары")).toBe("3"));

    const card = (await screen.findByText("Мария")).closest("li") as HTMLElement;
    const btn = within(card).getByRole("button", { name: /Одобрить/ });
    fireEvent.click(btn);
    fireEvent.click(btn);

    await waitFor(() => expect(tabCount("Аватары")).toBe("2"));
    await new Promise(r => setTimeout(r, 400));
    expect(approvePosts).toEqual([`avatars:${pic(1).userId}`]);
    expect(tabCount("Аватары")).toBe("2");
  });

  it("отклонение последней обложки убирает кружок; без причины отклонить нельзя", async () => {
    covers = [pic(5, "Пётр")];
    await renderPage("?tab=covers");
    await waitFor(() => expect(tabCount("Обложки")).toBe("1"));

    const card = (await screen.findByText("Пётр")).closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: /Отклонить/ }));
    const dialog = await screen.findByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: /Отклонить и удалить/ });
    expect((submit as HTMLButtonElement).disabled).toBe(true); // пустая причина
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "   " } });
    expect((submit as HTMLButtonElement).disabled).toBe(true); // одни пробелы
    expect(covers).toHaveLength(1);

    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Чужое фото" } });
    fireEvent.click(submit);

    await waitFor(() => expect(tabCount("Обложки")).toBeNull());
    expect(covers).toHaveLength(0);
    expect(await screen.findByText("Очередь пуста")).toBeTruthy();
  });

  it("закрытая жалоба уменьшает число на вкладке «Жалобы» и в меню", async () => {
    world.report(1, target); world.report(2, target);
    await renderPage("?tab=reports");
    await waitFor(() => expect(tabCount("Жалобы")).toBe("2"));

    fireEvent.click((await screen.findAllByRole("button", { name: /Рассмотреть/ }))[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Закрыть без мер" }));

    await waitFor(() => expect(tabCount("Жалобы")).toBe("1"));
    await waitFor(() => expect(menuCount()).toBe("1"));
    expect(world.reports.filter(r => r.status === "Open")).toHaveLength(1);
  });
});

describe("Счётчики: пустые, граничные и неверные данные", () => {
  it("всё по нулям — ни на вкладках, ни в меню кружков нет, очередь показывает «Очередь пуста»", async () => {
    await renderPage();
    await waitFor(() => expect(countersAsked()).toBeGreaterThan(0));
    expect(await screen.findByText("Очередь пуста")).toBeTruthy();
    for (const t of ["Аватары", "Обложки", "Жалобы"]) expect(tabCount(t)).toBeNull();
    expect(menuCount()).toBeNull();
  });

  it("сервер без очереди обложек (нет covers) и без раздела moderation — без мусора и падений", async () => {
    countersOverride = { status: 200, data: { moderation: { avatars: 4, reports: 1 } } };
    await renderPage();
    await waitFor(() => expect(tabCount("Аватары")).toBe("4"));
    expect(tabCount("Обложки")).toBeNull();
    expect(tab("Обложки").textContent).not.toMatch(/undefined|NaN/);
    await waitFor(() => expect(menuCount()).toBe("5"));

    cleanup();
    countersOverride = { status: 200, data: {} };
    await renderPage();
    await waitFor(() => expect(countersAsked()).toBeGreaterThan(1));
    for (const t of ["Аватары", "Обложки", "Жалобы"]) expect(tabCount(t)).toBeNull();
  });

  it("null, строки и отрицательные числа от сервера не превращаются в «null», «NaN» или «-1»", async () => {
    countersOverride = { status: 200, data: { moderation: { avatars: null, covers: -1, reports: "abc" } } };
    await renderPage();
    await waitFor(() => expect(countersAsked()).toBeGreaterThan(0));
    await new Promise(r => setTimeout(r, 50));
    const group = screen.getByRole("group", { name: "Раздел модерации" });
    expect(group.textContent).not.toMatch(/null|NaN|-1|abc|undefined/);
    expect(menuLink().textContent).not.toMatch(/null|NaN|-1|abc|undefined/);
  });

  it("границы: 1 → «1», 99 → «99», 100 → «99+», 1000 → «99+» и полная цифра для диктора", async () => {
    avatars = Array.from({ length: 1000 }, (_, i) => pic(i + 1));
    covers = Array.from({ length: 99 }, (_, i) => pic(2000 + i));
    world.report(1, target);
    await renderPage();

    await waitFor(() => expect(tabCount("Аватары")).toBe("99+"));
    expect(tab("Аватары").textContent).toContain("Аватаров на проверке: 1000");
    expect(tabCount("Обложки")).toBe("99");
    expect(tabCount("Жалобы")).toBe("1");
    await waitFor(() => expect(menuCount()).toBe("99+"));

    covers.push(pic(3000));
    act(() => { window.dispatchEvent(new Event(ADMIN_COUNTERS_CHANGED)); });
    await waitFor(() => expect(tabCount("Обложки")).toBe("99+"));
  });
});

describe("Счётчики: сбои сервера", () => {
  for (const [name, fault] of [["500", php500], ["403", php403], ["timeout", "timeout"]] as const) {
    it(`nav-counters ответил ${name} — очередь всё равно работает, «0» не выдумывается`, async () => {
      avatars = [pic(1, "Мария")];
      countersOverride = fault as RouteResult;
      await renderPage();

      expect(await screen.findByText("Мария")).toBeTruthy();
      expect(tabCount("Аватары")).toBeNull();
      expect(tab("Аватары").textContent).not.toContain("на проверке: 0");
    });
  }

  it("после сбоя обновления остаются прежние числа, а не пропадают", async () => {
    avatars = [pic(1), pic(2)];
    await renderPage();
    await waitFor(() => expect(tabCount("Аватары")).toBe("2"));

    countersOverride = php500;
    const before = countersAsked();
    act(() => { window.dispatchEvent(new Event(ADMIN_COUNTERS_CHANGED)); });
    await waitFor(() => expect(countersAsked()).toBe(before + 1));
    await new Promise(r => setTimeout(r, 20));
    expect(tabCount("Аватары")).toBe("2");
  });
});

/**
 * Найденные баги (тесты красные на текущем коде PR #2, прод-код не трогаем).
 */
describe("Счётчики: баги", () => {
  it("[BUG PR2-1] число на открытой вкладке «Жалобы» не противоречит списку: «Открытых жалоб нет», а кружок «3»", async () => {
    // Админ открыл модерацию на вкладке «Аватары», меню получило reports = 3.
    world.report(1, target); world.report(2, target); world.report(3, target);
    await renderPage();
    await waitFor(() => expect(tabCount("Жалобы")).toBe("3"));

    // Другой администратор закрыл все жалобы. Этот открывает вкладку «Жалобы».
    for (const r of world.reports) r.status = "Dismissed";
    fireEvent.click(tab("Жалобы"));
    expect(await screen.findByText("Открытых жалоб нет")).toBeTruthy();

    // До PR число бралось из totalCount этого списка (0 → кружка нет). Теперь — из nav-counters, который
    // обновится только через минуту: список пуст, а кружок показывает 3.
    await waitFor(() => expect(tabCount("Жалобы")).toBeNull(), { timeout: 2000 });
  });

  it("[BUG PR2-2] устаревший ответ nav-counters не затирает свежий (гонка опроса и обновления после одобрения)", async () => {
    avatars = [pic(1, "Мария"), pic(2, "Олег")];
    await renderPage();
    await waitFor(() => expect(tabCount("Аватары")).toBe("2"));

    // Минутный опрос ушёл на сервер (avatars = 2) и застрял в сети.
    const slow: { release?: () => void } = {};
    holdNextCounters = slow;
    act(() => { window.dispatchEvent(new Event(ADMIN_COUNTERS_CHANGED)); });
    await waitFor(() => expect(slow.release).toBeDefined());

    // Администратор одобряет аватар: свежий запрос отвечает 1.
    const card = (await screen.findByText("Мария")).closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: /Одобрить/ }));
    await waitFor(() => expect(tabCount("Аватары")).toBe("1"));

    // Доходит старый ответ — число не должно вернуться к 2: в очереди один аватар.
    act(() => slow.release!());
    await new Promise(r => setTimeout(r, 50));
    expect(screen.getAllByRole("button", { name: /Одобрить/ })).toHaveLength(1);
    expect(tabCount("Аватары")).toBe("1");
  });
});
