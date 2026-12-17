import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { NewsPage } from "./NewsPage";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { installPhpPublicApi, php500, php503, phpNews, type PhpNews } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * «Новости» (/news) против PHP-контракта GET /api/news/actual. Подменяется только сеть (адаптер axios):
 * запрос проходит через настоящий newsApi, apiClient и его перехватчики.
 * Правило проекта: сбой сервера должен выглядеть как ошибка загрузки, а не как «Ничего не найдено».
 */

let server: FakeServer;
let db: { news: PhpNews[] };
beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  db = { news: [] };
  installPhpPublicApi(server, db);
});

const openNews = () => renderRoutes([{ path: "/news", element: <NewsPage /> }], ["/news"]);
/** Ждём, пока страница закончит загрузку и покажет итог: список, пустое состояние или ошибку. */
const settled = () => screen.findByText(/Не удалось загрузить|Ничего не найдено|Новость №/, {}, { timeout: 3000 });

describe("NewsPage: ответ сервера есть (контроль: эти тесты зелёные)", () => {
  it("показывает новости из ответа PHP", async () => {
    db.news = [phpNews(1), phpNews(2), phpNews(3)];
    openNews();

    expect(await screen.findByText("Новость №003")).toBeTruthy();
    expect(screen.getByText("Новость №001")).toBeTruthy();
    expect(screen.getByText("Найдено: 3")).toBeTruthy();
    expect(screen.queryByText(/Не удалось загрузить/)).toBeNull();
  });

  it("пустая база ([]) — честное пустое состояние, без сообщения об ошибке", async () => {
    openNews();

    await settled();
    expect(screen.getByText("Ничего не найдено")).toBeTruthy();
    expect(screen.queryByText(/Не удалось загрузить/)).toBeNull();
  });
});

describe("NewsPage: сервер не ответил — пользователь должен увидеть ошибку загрузки", () => {
  const failures: [string, RouteResult][] = [
    ["500 Internal Server Error", php500],
    ["503 база данных недоступна", php503],
    ["таймаут запроса", "timeout"],
    ["обрыв сети", "network"],
  ];

  it.each(failures)("%s: «Не удалось загрузить», а не «Ничего не найдено»", async (_name, failure) => {
    db.news = [phpNews(1)]; // новости в базе есть — «Ничего не найдено» было бы неправдой
    server.routes.set("GET /api/news/actual", () => failure);
    openNews();

    await settled();
    expect(server.requestLog).toContain("GET /api/news/actual");
    expect(screen.queryByText("Ничего не найдено"), "сбой сервера показан как пустой результат поиска").toBeNull();
    expect(screen.queryByText("Найдено: 0"), "счётчик утверждает, что новостей ноль").toBeNull();
    expect(screen.getByText(/Не удалось загрузить/)).toBeTruthy();
  });
});
