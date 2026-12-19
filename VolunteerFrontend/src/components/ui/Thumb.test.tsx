import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, php500, phpError, phpUser } from "../../test/phpBackend";
import { Thumb } from "./Avatar";

/**
 * Миниатюра, которая ещё не публична (черновик). Публичный адрес отвечает ошибкой, и компонент просит
 * то же изображение по токену: GET /api/images/{id}/preview?thumbnail=1 (PHP ImagesController::preview:
 * только владелец или админ, иначе 404). Подменён только сетевой слой; URL.createObjectURL — API браузера, его в jsdom нет.
 */

const ID = "22222222-2222-4222-8222-222222222222";
const THUMB = `/api/images/${ID}/thumbnail`;
let server: FakeServer;
let images: Map<string, { ownerId: string }>;
const me = phpUser(1);

beforeEach(() => {
  cleanup();
  localStorage.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:draft"), revokeObjectURL: vi.fn() }));
  server = new FakeServer();
  new PhpWorld(server).signIn(me);
  images = new Map([[ID, { ownerId: me.id }]]);
  server.routes.set("GET /api/images/:id/preview", ({ authorization, path, params }) => {
    if (authorization !== `Bearer ${server.validAccess}`) return phpError(401, "Требуется вход в систему.", "Unauthorized");
    const image = images.get(path.id);
    if (!image || image.ownerId !== me.id) return phpError(404, "Не найдено.", "NotFound");
    const thumb = params.thumbnail === true || params.thumbnail === "1" || params.thumbnail === "true";
    return { status: 200, data: thumb ? "thumbnail-bytes" : "full-bytes" };
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const img = (c: HTMLElement) => c.querySelector("img");

describe("Thumb", () => {
  it("shows a draft image that is not public by asking for its thumbnail with the token", async () => {
    const { container } = render(<Thumb src={THUMB} className="w-28" />);

    fireEvent.error(img(container)!);

    await waitFor(() => expect(img(container)?.getAttribute("src")).toBe("blob:draft"));
    expect(server.requestLog.some(r => r.includes(`/api/images/${ID}/preview`))).toBe(true);
  });

  it("falls back to the placeholder when the image is not ours (404)", async () => {
    images.set(ID, { ownerId: phpUser(2).id });
    const { container } = render(<Thumb src={THUMB} />);

    fireEvent.error(img(container)!);

    await waitFor(() => expect(img(container)).toBeNull());
    expect(container.querySelector(".fa-image")).not.toBeNull();
  });

  it("falls back to the placeholder when the server fails (500) or times out", async () => {
    for (const fault of [php500, "timeout" as const]) {
      cleanup();
      server.routes.set("GET /api/images/:id/preview", () => fault);
      const { container } = render(<Thumb src={THUMB} />);
      fireEvent.error(img(container)!);
      await waitFor(() => expect(img(container)).toBeNull());
      expect(container.querySelector(".fa-image")).not.toBeNull();
    }
  });

  it("shows the placeholder without an address or with an empty one", () => {
    for (const src of [null, ""]) {
      cleanup();
      const { container } = render(<Thumb src={src} />);
      expect(img(container)).toBeNull();
      expect(container.querySelector(".fa-image")).not.toBeNull();
    }
  });
});
