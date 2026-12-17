import { beforeEach, describe, expect, it } from "vitest";
import { adminApi } from "./admin";
import { FakeServer } from "../test/fakeServer";
import { PhpWorld, phpUser } from "../test/phpBackend";

/**
 * adminApi.blockUser против модели PHP POST /api/admin/users/{id}/block (AdminController::block → User::block).
 * Без моков apiClient: запрос идёт через настоящий клиент и перехватчики, проверяется состояние аккаунта «в базе».
 */

let server: FakeServer;
let world: PhpWorld;
const admin = phpUser(100, { role: "Admin" });
const anna = phpUser(1);

beforeEach(() => {
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.users = [anna];
  world.signIn(admin);
});

const status = (p: Promise<unknown>) => p.then(() => 204, (e: { response?: { status: number } }) => e.response?.status ?? -1);

describe("adminApi.blockUser", () => {
  it("блокирует с причиной, пробелы по краям не сохраняются", async () => {
    await adminApi.blockUser(anna.id, "  Спам в комментариях ");
    expect(world.account(anna.id)).toEqual({ isActive: false, blockReason: "Спам в комментариях" });
  });

  it.each([["пустая строка", ""], ["одни пробелы", "   "], ["без причины", undefined]])(
    "%s: аккаунт заблокирован, причина пустая (человек увидит стандартный текст)", async (_n, reason) => {
      await adminApi.blockUser(anna.id, reason);
      expect(world.account(anna.id)).toEqual({ isActive: false, blockReason: null });
    });

  it("причина длиннее 1000 символов: сервер отказывает 400, аккаунт остаётся активным", async () => {
    expect(await status(adminApi.blockUser(anna.id, "я".repeat(1001)))).toBe(400);
    expect(world.account(anna.id).isActive).toBe(true);
  });

  it("ровно 1000 символов — граница допустима", async () => {
    await adminApi.blockUser(anna.id, "я".repeat(1000));
    expect(world.account(anna.id).blockReason).toHaveLength(1000);
  });

  it("чужой несуществующий id — 404, никто не заблокирован", async () => {
    expect(await status(adminApi.blockUser("0c0000ff-0000-4000-8000-0000000000ff", "x"))).toBe(404);
    expect(world.account(anna.id).isActive).toBe(true);
  });

  it("администратор контента без раздела «Пользователи» — 403, аккаунт активен", async () => {
    admin.adminSections = ["news"];
    try {
      expect(await status(adminApi.blockUser(anna.id, "спам"))).toBe(403);
      expect(world.account(anna.id).isActive).toBe(true);
    } finally {
      admin.adminSections = null;
    }
  });

  it("повторная блокировка не меняет первую причину", async () => {
    await adminApi.blockUser(anna.id, "Спам");
    await adminApi.blockUser(anna.id, "Другое");
    expect(world.account(anna.id)).toEqual({ isActive: false, blockReason: "Спам" });
  });
});
