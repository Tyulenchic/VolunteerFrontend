import { describe, expect, it, vi } from "vitest";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { actionErrorText, classifyApiError, mapApiError, MESSAGES } from "./apiError";
import { PASSWORD_MAX_BYTES, passwordByteLength, validateNewPassword } from "./password";

const config = {} as InternalAxiosRequestConfig;
const httpError = (status: number, data?: unknown) =>
  new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_REQUEST, config, {}, { data, status, statusText: "", headers: {}, config });

describe("mapApiError", () => {
  it("A: shows the backend {error} text", () => {
    expect(mapApiError(httpError(400, { error: "Токен недействителен или уже был использован." }))).toBe("Токен недействителен или уже был использован.");
    expect(mapApiError(httpError(401, { error: "Неверный email или пароль." }))).toBe("Неверный email или пароль.");
  });

  it("B: {message:'Validation failed', errors} → concrete field messages, not the technical message", () => {
    const text = mapApiError(httpError(400, { message: "Validation failed", errors: { Email: ["Неверный адрес."], Password: ["Слишком короткий."] } }));
    expect(text).toBe("Неверный адрес. Слишком короткий.");
    expect(text).not.toMatch(/Validation failed/i);
  });

  it("B: a general validation message names its field; a specific one stays as it is", () => {
    const text = (errors: Record<string, string[]>) => mapApiError(httpError(400, { message: "Validation failed", errors }));
    expect(text({ Title: ["Длина не должна превышать 200 символов."], Description: ["Длина не должна превышать 4000 символов."] }))
      .toBe("Название: длина не должна превышать 200 символов. Описание: длина не должна превышать 4000 символов.");
    expect(text({ Location: ["Поле обязательно для заполнения."] })).toBe("Место: поле обязательно для заполнения.");
    expect(text({ MaxParticipants: ["Лимит участников должен быть не менее 1."] })).toBe("Лимит участников должен быть не менее 1.");
    expect(text({ Unknown: ["Поле обязательно для заполнения."] })).toBe("Поле обязательно для заполнения.");
  });

  it("A: a long refusal that lists several tasks is shown whole", () => {
    const refusal = `Сроки задач выйдут за допустимые пределы: ${"«Задача с длинным названием», ".repeat(15)}сначала измените их.`;
    expect(refusal.length).toBeGreaterThan(422);
    expect(mapApiError(httpError(400, { error: refusal }))).toBe(refusal);
  });

  it.each(["«Встреча <3 участников»", "«Группа >10 человек»", "«<Важно> склад»", "«A<B и B>C»"])("A: < and > in ordinary text do not hide the reason: %s", (title) => {
    expect(mapApiError(httpError(400, { error: `Сроки задач не подходят: ${title}.` }))).toBe(`Сроки задач не подходят: ${title}.`);
  });

  it.each(["<!DOCTYPE html><html>", "Ошибка <br/> nginx", "<h1>502 Bad Gateway</h1>", "<img src=x onerror=alert(1)>", "текст</div>"])("F: markup in {error} is never shown: %s", (error) => {
    expect(mapApiError(httpError(400, { error }))).toBe(MESSAGES.validation);
  });

  it("C: ProblemDetails → field errors, never the English title", () => {
    const withErrors = mapApiError(httpError(400, { title: "One or more validation errors occurred.", status: 400, errors: { Token: ["The Token field is required."] } }));
    expect(withErrors).toBe("The Token field is required.");
    const technicalOnly = mapApiError(httpError(400, { title: "One or more validation errors occurred.", errors: { dto: ["The dto field is required."], "$.newPassword": ["The JSON value could not be converted"] } }));
    expect(technicalOnly).toBe(MESSAGES.validation);
    expect(mapApiError(httpError(400, { title: "One or more validation errors occurred." }))).toBe(MESSAGES.validation);
  });

  it("D: 429 (with or without body, any English text) → neutral Russian message", () => {
    expect(mapApiError(httpError(429))).toBe(MESSAGES.rateLimited);
    expect(mapApiError(httpError(429, ""))).toBe(MESSAGES.rateLimited);
    expect(mapApiError(httpError(429, { error: "Too many requests for this email" }))).toBe(MESSAGES.rateLimited);
    expect(MESSAGES.rateLimited).toBe("Слишком много попыток. Попробуйте позже.");
  });

  it("E: network error and timeout", () => {
    const network = new AxiosError("Network Error", AxiosError.ERR_NETWORK, config);
    const timeout = new AxiosError("timeout of 20000ms exceeded", AxiosError.ECONNABORTED, config);
    expect(mapApiError(network)).toBe(MESSAGES.network);
    expect(mapApiError(timeout)).toBe(MESSAGES.timeout);
    expect(classifyApiError(network)).toBe("network");
    expect(classifyApiError(timeout)).toBe("timeout");
  });

  it("E: a timeout or a missing network says what happened and what to do", () => {
    const fail = (code: string, method: string, url = "/api/x") => new AxiosError("x", code, { ...config, method, url });
    expect(mapApiError(fail(AxiosError.ECONNABORTED, "get"))).toBe(MESSAGES.timeout);
    expect(mapApiError(fail(AxiosError.ECONNABORTED, "post"))).toBe(MESSAGES.submitTimeout);
    // вход, продление сессии и проверку файла повторять безопасно
    for (const url of ["/api/auth/login", "/api/auth/refresh", "/api/admin/database/users/import/check"]) {
      expect(mapApiError(fail(AxiosError.ECONNABORTED, "post", url))).toBe(MESSAGES.timeout);
    }
    // исход неизвестен, поэтому «Не удалось» не утверждаем
    expect(actionErrorText("Не удалось отправить.", fail(AxiosError.ECONNABORTED, "post"))).toBe(MESSAGES.submitTimeout);
    expect(actionErrorText("Не удалось отправить.", fail(AxiosError.ERR_NETWORK, "post"))).toBe(`Не удалось отправить. ${MESSAGES.network}`);

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(mapApiError(fail(AxiosError.ERR_NETWORK, "get"))).toBe(MESSAGES.offline);
    online.mockRestore();
  });

  it("D: 429 with Retry-After says how long to wait", () => {
    const wait = (value: string) => {
      const err = httpError(429);
      err.response!.headers = { "retry-after": value };
      return mapApiError(err).replace("Слишком много попыток. Повторите через ", "");
    };
    expect(wait("1")).toBe("1 секунду.");
    expect(wait("30")).toBe("30 секунд.");
    expect(wait("61")).toBe("2 минуты.");
    expect(wait("300")).toBe("5 минут.");
    expect(wait("3600")).toBe("1 час.");
    expect(wait("5400")).toBe("1 час 30 минут.");
    expect(wait("86400")).toBe("24 часа.");
    expect(wait(new Date(Date.now() + 119_500).toUTCString())).toBe("2 минуты.");
    for (const bad of ["", "0", "soon", "-5"]) expect(wait(bad)).toBe(MESSAGES.rateLimited);
  });

  it("5xx → temporary-server message, internal details are never shown", () => {
    expect(mapApiError(httpError(500, { error: "Внутренняя ошибка сервера.", detail: "System.NullReferenceException at ..." }))).toBe(MESSAGES.server);
    expect(mapApiError(httpError(503))).toBe(MESSAGES.server);
  });

  it("F: HTML from a proxy is never shown", () => {
    const html = "<html><body><h1>502 Bad Gateway</h1></body></html>";
    expect(mapApiError(httpError(502, html))).toBe(MESSAGES.server);
    expect(mapApiError(httpError(400, html))).toBe(MESSAGES.generic);
    expect(mapApiError(httpError(400, { error: "<script>alert(1)</script>" }))).not.toContain("<");
  });

  it("never leaks objects, axios internals or undefined", () => {
    for (const e of [httpError(400, { error: { nested: true } }), httpError(404, {}), new Error("secret internal message"), "boom", undefined, null]) {
      const text = mapApiError(e);
      expect(typeof text).toBe("string");
      expect(text).not.toMatch(/\[object|undefined|secret internal|AxiosError/);
      expect(text.length).toBeGreaterThan(0);
    }
  });

  it("classifies kinds", () => {
    expect(classifyApiError(httpError(400))).toBe("invalid");
    expect(classifyApiError(httpError(429))).toBe("rate_limited");
    expect(classifyApiError(httpError(500))).toBe("server");
    expect(classifyApiError(new Error("x"))).toBe("other");
  });
});

describe("password policy", () => {
  it("measures UTF-8 bytes, not string length", () => {
    expect(passwordByteLength("abc")).toBe(3);
    expect(passwordByteLength("ж")).toBe(2);
    expect(passwordByteLength("😀")).toBe(4);
  });

  it("accepts 8..72 bytes and rejects shorter or longer", () => {
    expect(validateNewPassword("1234567")).toMatch(/Минимум 8/);
    expect(validateNewPassword("12345678")).toBeNull();
    expect(validateNewPassword("a".repeat(PASSWORD_MAX_BYTES))).toBeNull();
    expect(validateNewPassword("a".repeat(PASSWORD_MAX_BYTES + 1))).toMatch(/слишком длинный/);
    // 40 кириллических символов = 80 байт: короткий по длине строки, но длинный по байтам
    expect("ж".repeat(40).length).toBeLessThan(PASSWORD_MAX_BYTES);
    expect(validateNewPassword("ж".repeat(40))).toMatch(/слишком длинный/);
    expect(validateNewPassword("ж".repeat(36))).toBeNull();
  });

  it('к сбою сервера добавляет код трассировки, чтобы найти запись в журнале', () => {
    expect(mapApiError(httpError(500, { error: "Внутренняя ошибка сервера.", traceId: "0HNPCJCKMI6MK:000000DD" })))
      .toBe(`${MESSAGES.server} Код ошибки: 0HNPCJCKMI6MK:000000DD`);
    // чужое содержимое в traceId не показываем
    expect(mapApiError(httpError(500, { traceId: "<script>alert(1)</script>" }))).toBe(MESSAGES.server);
  });
});
