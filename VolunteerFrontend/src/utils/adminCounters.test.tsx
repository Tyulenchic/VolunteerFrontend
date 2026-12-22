import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { FakeServer, type RouteResult } from "../test/fakeServer";
import { PhpWorld, php403, php500, phpUser } from "../test/phpBackend";
import { announceFeedbackRead, navBadges, useAdminNavCounters } from "./adminCounters";

/**
 * Счётчики в меню админки. Сервер — модель PHP AdminController::navCounters + AdminNavCountersService:
 * отдаёт только разделы, доступные администратору; feedback.unread — непрочитанное этим администратором.
 */

let server: FakeServer;
let world: PhpWorld;
let db: { draftEvents: number; completedEvents: number; pending: number; draftNews: number; avatars: number; covers: number; reports: number; booklets: number; unread: number };
let fault: RouteResult | null;
const admin = phpUser(100, { role: "Admin" });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  admin.adminSections = null;
  world.signIn(admin);
  fault = null;
  db = { draftEvents: 0, completedEvents: 0, pending: 2, draftNews: 0, avatars: 0, covers: 0, reports: 0, booklets: 0, unread: 3 };
  server.routes.set("GET /api/admin/nav-counters", ({ authorization }) => {
    if (fault) return fault;
    if (authorization !== `Bearer ${server.validAccess}`) return { status: 401, data: { error: "Требуется вход в систему.", code: "Unauthorized" } };
    const can = (s: string) => admin.adminSections === null || admin.adminSections.includes(s);
    const all: Record<string, Record<string, number>> = {
      events: { drafts: db.draftEvents, completed: db.completedEvents },
      participations: { pending: db.pending },
      news: { drafts: db.draftNews },
      moderation: { avatars: db.avatars, covers: db.covers, reports: db.reports },
      booklets: { pending: db.booklets },
    };
    const out: Record<string, Record<string, number>> = {};
    for (const [k, v] of Object.entries(all)) if (can(k)) out[k] = v;
    if (can("feedback")) out.feedback = { unread: db.unread };
    return { status: 200, data: out };
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const asked = () => server.requestLog.filter(r => r.includes("/api/admin/nav-counters")).length;

describe("useAdminNavCounters", () => {
  it("asks the server once and again after a change, then shows the new numbers", async () => {
    const { result } = renderHook(() => useAdminNavCounters(true));
    await waitFor(() => expect(result.current.feedback?.unread).toBe(3));
    expect(result.current.participations?.pending).toBe(2);

    db.unread = 0; db.pending = 1;
    act(() => announceFeedbackRead());

    await waitFor(() => expect(result.current.participations?.pending).toBe(1));
    expect(result.current.feedback?.unread).toBe(0);
  });

  it("does not ask the server in the organizer's cabinet", async () => {
    const { result } = renderHook(() => useAdminNavCounters(false));

    await new Promise(r => setTimeout(r, 50));
    expect(result.current).toEqual({});
    expect(asked()).toBe(0);
  });

  it("shows only the sections this administrator may use", async () => {
    admin.adminSections = ["news", "booklets"];
    db.booklets = 4;
    const { result } = renderHook(() => useAdminNavCounters(true));

    await waitFor(() => expect(result.current.booklets?.pending).toBe(4));
    expect(result.current.participations).toBeUndefined();
    expect(result.current.feedback).toBeUndefined();
  });

  it("keeps the previous numbers when the request fails (500, 403, timeout)", async () => {
    db.booklets = 4;
    const { result } = renderHook(() => useAdminNavCounters(true));
    await waitFor(() => expect(result.current.booklets?.pending).toBe(4));

    for (const f of [php500, php403, "timeout" as const]) {
      const before = asked();
      fault = f;
      db.booklets = 99;
      act(() => announceFeedbackRead());
      await waitFor(() => expect(asked()).toBe(before + 1));
      await new Promise(r => setTimeout(r, 20));
      expect(result.current.booklets?.pending).toBe(4);
    }
  });
});

describe("navBadges", () => {
  const counters = {
    events: { drafts: 3, completed: 2 },
    participations: { pending: 21 },
    news: { drafts: 0 },
    moderation: { avatars: 1, covers: 4, reports: 2 },
    feedback: { unread: 0 },
  };

  it("shows finished events to check and drafts as two numbers", () => {
    expect(navBadges("/admin/events", counters)).toEqual([
      { count: 2, tone: "warn", label: "2 мероприятия закончились: отметьте, кто пришёл, и отправьте в архив" },
      { count: 3, tone: "muted", label: "3 черновика ждут публикации" },
    ]);
  });

  it("agrees the words with the number and sums the moderation queues", () => {
    expect(navBadges("/admin/participations", counters)[0].label).toBe("21 заявка ждёт решения");
    expect(navBadges("/admin/moderation", counters)).toEqual([{ count: 7, tone: "action", label: "На модерации: аватаров 1, обложек 4, жалоб 2" }]);
    expect(navBadges("/admin/booklets", { booklets: { pending: 2, scans: 1 } }).map(b => b.label)).toEqual(["Заявки на книжку без решения: 2", "Сканы бумажных книжек ждут проверки: 1"]);
    // Старый сервер без очереди обложек: обложки считаются нулём, а не ломают сумму.
    expect(navBadges("/admin/moderation", { moderation: { avatars: 1, reports: 2 } })[0].count).toBe(3);
  });

  it("shows new help requests, task work to check and unread messages", () => {
    const c = { helpRequests: { new: 1 }, coordination: { reviews: 5 }, feedback: { unread: 3 } };
    expect(navBadges("/admin/help-requests", c)).toEqual([{ count: 1, tone: "action", label: "1 новая заявка на помощь ждёт решения" }]);
    expect(navBadges("/admin/coordination", c)).toEqual([]); // часы и отчёты по задачам убраны: проверять нечего
    expect(navBadges("/admin/feedback", c)).toEqual([{ count: 3, tone: "action", label: "Непрочитанных обращений: 3" }]);
    expect(navBadges("/admin/help-requests", counters)).toEqual([]);
  });

  it("hides zeros and sections the server did not send", () => {
    expect(navBadges("/admin/news", counters)).toEqual([]);
    expect(navBadges("/admin/feedback", counters)).toEqual([]);
    expect(navBadges("/admin/booklets", counters)).toEqual([]);
    expect(navBadges("/admin/users", counters)).toEqual([]);
  });
});
