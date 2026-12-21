import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { NewsPage } from "./NewsPage";
import { FakeServer } from "../../test/fakeServer";
import { installPhpPublicApi, PHP_MAX_TAKE, phpNews, type PhpNews } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * TEST-3, сценарий 2 реестра (FE-3): «Новости» (/news) на объёме данных.
 * Сервер — модель PHP GET /api/news/actual: опубликованные новости, ORDER BY created_at DESC,
 * take не больше Paging::MAX_TAKE = 100, totalCount по всей выборке.
 * Подменяется только сеть (адаптер axios): запрос идёт через настоящий newsApi и apiClient.
 * Каждая опубликованная новость должна быть доступна читателю: в счётчике «Найдено» и через поиск.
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

/** Новость №001 — самая старая: при 101+ новостях сервер отдаёт её только со второй страницы (skip=100). */
const seed = (count: number) => { db.news = Array.from({ length: count }, (_, i) => phpNews(i + 1)); };
const openNews = () => renderRoutes([{ path: "/news", element: <NewsPage /> }], ["/news"]);
const settled = () => screen.findAllByText(/Не удалось загрузить|Ничего не найдено|Новость №/, {}, { timeout: 5000 });
const search = async (text: string) => {
  fireEvent.change(screen.getByPlaceholderText("Поиск новостей..."), { target: { value: text } });
  return screen.findAllByText(/Ничего не найдено|Найдено: \d+/, {}, { timeout: 3000 }).then(async () => {
    await new Promise(r => setTimeout(r, 400)); // поиск срабатывает через 300 мс после ввода
  });
};

describe("NewsPage: граничные объёмы (контроль: эти тесты зелёные)", () => {
  it("0 новостей — пустое состояние без ошибки", async () => {
    openNews();

    await settled();
    expect(screen.getByText("Ничего не найдено")).toBeTruthy();
    expect(screen.queryByText(/Не удалось загрузить/)).toBeNull();
  });

  it(`ровно ${PHP_MAX_TAKE} новостей — счётчик показывает все, самая старая находится поиском`, async () => {
    seed(PHP_MAX_TAKE);
    openNews();
    await settled();

    expect(screen.getByText(`Найдено: ${PHP_MAX_TAKE}`)).toBeTruthy();
    await search("Новость №001");
    expect(screen.queryByText("Ничего не найдено")).toBeNull();
    expect(screen.getByText("Новость №001")).toBeTruthy();
  });
});

describe("NewsPage: больше 100 опубликованных новостей (FE-3, красные на текущем коде)", () => {
  it.each([101, 120])("%i новостей — счётчик «Найдено» показывает все, а не первые 100", async (count) => {
    seed(count);
    openNews();
    await settled();

    expect(screen.queryByText(`Найдено: ${PHP_MAX_TAKE}`), `видны только первые ${PHP_MAX_TAKE} из ${count}`).toBeNull();
    expect(screen.getByText(`Найдено: ${count}`)).toBeTruthy();
  });

  it("120 новостей — самая старая находится поиском по заголовку", async () => {
    seed(120);
    openNews();
    await settled();

    await search("Новость №001");
    expect(screen.queryByText("Ничего не найдено"), "поиск не находит опубликованную новость").toBeNull();
    expect(screen.getByText("Новость №001")).toBeTruthy();
  });
});

describe("NewsPage: неполные данные в ответе PHP (сценарий 10, контроль)", () => {
  it("null в картинке, анонсе, авторе и пустой текст — страница показывает новость, а не падает", async () => {
    db.news = [
      phpNews(1, { imageUrl: null, imageThumbnailUrl: null, summary: null, authorFullName: null, content: "", updatedAt: null }),
      phpNews(2),
    ];
    openNews();

    expect(await screen.findByText("Новость №001")).toBeTruthy();
    expect(screen.getByText("Новость №002")).toBeTruthy();
    expect(screen.getByText("Найдено: 2")).toBeTruthy();
    expect(screen.queryByText(/Не удалось загрузить|Что-то пошло не так/)).toBeNull();
  });
});
