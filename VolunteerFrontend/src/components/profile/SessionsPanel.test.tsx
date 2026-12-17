import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NotificationProvider } from "../../context/NotificationContext";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php500, phpError, phpUser } from "../../test/phpBackend";
import { SessionsPanel } from "./SessionsPanel";

/**
 * «Где вы вошли». Сервер — модель PHP AuthController::sessions / endSession / revokeOtherSessions
 * (AuthService::listSessions: текущий сеанс первым; endSession: свой сеанс — 400, чужой/завершённый — 404).
 * Проверяется список сеансов «в базе» и то, что видит пользователь; API-модуль не подменяется.
 */

const LAPTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const sid = (n: number) => `5e55${n.toString(16).padStart(4, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

type Row = { id: string; userAgent: string | null; lastActiveAt: string; revoked: boolean };
let server: FakeServer;
let rows: Row[];
const CURRENT = sid(1);

const authorized = (authorization?: string) => authorization === `Bearer ${server.validAccess}`;
const unauthorized: RouteResult = phpError(401, "Требуется вход в систему. Войдите и повторите действие.", "Unauthorized");

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  new PhpWorld(server).signIn(phpUser(1));
  rows = [
    { id: CURRENT, userAgent: LAPTOP, lastActiveAt: "2026-06-01T12:30:00Z", revoked: false },
    { id: sid(2), userAgent: PHONE, lastActiveAt: "2026-06-01T12:20:00Z", revoked: false },
  ];
  server.routes.set("GET /api/auth/sessions", ({ authorization }) => {
    if (!authorized(authorization)) return unauthorized;
    const active = rows.filter(r => !r.revoked).map(r => ({
      id: r.id, current: r.id === CURRENT, userAgent: r.userAgent, ipAddress: "10.0.0.5",
      startedAt: "2026-06-01T12:00:00Z", lastActiveAt: r.lastActiveAt, expiresAt: "2026-12-01T12:00:00Z",
    }));
    active.sort((a, b) => Number(b.current) - Number(a.current) || b.lastActiveAt.localeCompare(a.lastActiveAt));
    return { status: 200, data: active };
  });
  server.routes.set("DELETE /api/auth/sessions/:id", ({ authorization, path }) => {
    if (!authorized(authorization)) return unauthorized;
    if (path.id === CURRENT) return phpError(400, "Нельзя завершить сеанс, в котором вы сейчас находитесь. Чтобы выйти из него, нажмите «Выйти».", "Domain");
    const row = rows.find(r => r.id === path.id && !r.revoked);
    if (!row) return phpError(404, "Сеанс не найден или уже завершён.", "NotFound");
    row.revoked = true;
    return { status: 204 };
  });
  server.routes.set("POST /api/auth/sessions/revoke-others", ({ authorization }) => {
    if (!authorized(authorization)) return unauthorized;
    const others = rows.filter(r => r.id !== CURRENT && !r.revoked);
    others.forEach(r => { r.revoked = true; });
    return { status: 200, data: { revoked: others.length } };
  });
});

const active = () => rows.filter(r => !r.revoked).map(r => r.id);
const renderPanel = () => render(<NotificationProvider><SessionsPanel /></NotificationProvider>);
const dialog = () => screen.getByRole("dialog");

describe("SessionsPanel", () => {
  it("lists the devices and offers no way to end the current session", async () => {
    renderPanel();

    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("Chrome на Windows")).toBeTruthy();
    expect(within(items[0]).getByText("Это устройство")).toBeTruthy();
    expect(within(items[0]).queryByRole("button")).toBeNull();
    expect(within(items[0]).getByText(/Текущий сеанс завершить нельзя/)).toBeTruthy();
    expect(within(items[1]).getByText("Safari на iOS")).toBeTruthy();
    expect(within(items[1]).getByRole("button", { name: "Завершить сеанс: Safari на iOS" })).toBeTruthy();
  });

  it("ends another session only after confirmation, then the list no longer shows it", async () => {
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Завершить сеанс: Safari на iOS" }));
    expect(within(dialog()).getByText(/Safari на iOS/)).toBeTruthy();
    expect(active()).toEqual([CURRENT, sid(2)]);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Завершить" }));

    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    expect(active()).toEqual([CURRENT]);
    expect(screen.queryByText("Safari на iOS")).toBeNull();
  });

  it("does nothing when the confirmation is cancelled", async () => {
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Завершить сеанс: Safari на iOS" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Отмена" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(active()).toEqual([CURRENT, sid(2)]);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("ends all the other sessions at once and keeps this one", async () => {
    rows.push({ id: sid(3), userAgent: PHONE, lastActiveAt: "2026-06-01T12:10:00Z", revoked: false });
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Завершить все остальные сеансы" }));
    expect(within(dialog()).getByText(/\(2\)\. Этот сеанс останется/)).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Завершить все" }));

    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    expect(active()).toEqual([CURRENT]);
    expect((screen.getByRole("button", { name: "Завершить все остальные сеансы" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("has nothing to end when this is the only device", async () => {
    rows = rows.filter(r => r.id === CURRENT);
    renderPanel();

    const button = await screen.findByRole("button", { name: "Завершить все остальные сеансы" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(/Других устройств, где вы вошли, нет/)).toBeTruthy();
  });

  it("session already ended on the other device (404): the reason is shown and the list is reloaded", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Завершить сеанс: Safari на iOS" }));
    rows[1].revoked = true; // тот сеанс тем временем вышел сам
    fireEvent.click(within(dialog()).getByRole("button", { name: "Завершить" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Сеанс не найден или уже завершён.");
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
  });

  it("server failure (500) while listing: an error is shown, not an empty list of devices", async () => {
    server.routes.set("GET /api/auth/sessions", () => php500);
    renderPanel();

    expect(await screen.findByText(/Не удалось|Сервер временно недоступен/)).toBeTruthy();
    expect(screen.queryByText(/Других устройств, где вы вошли, нет/)).toBeNull();
  });
});
