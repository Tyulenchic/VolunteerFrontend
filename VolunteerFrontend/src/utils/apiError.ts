import axios from "axios";
import { plural } from "./afisha";

/**
 * Единый безопасный разбор ошибок API. Пользователю никогда не показываются: HTML, stack trace,
 * объекты axios, «[object Object]», английские технические строки лимитеров/валидаторов.
 *
 * Форматы backend:
 *  A. { error }                                    — доменные ошибки (текст русский, безопасный)
 *  B. { message:"Validation failed", errors:{…} }  — FluentValidation
 *  C. ProblemDetails { title, errors }             — DataAnnotations / binding
 *  D. 429 без тела (встроенный limiter) или { error } (per-address limiter, англ. текст — не показываем)
 *  E. нет response — сеть / таймаут;  F. HTML от прокси.
 *
 * Проверить интернет просим, только когда ответа не было совсем: ответ с любым кодом значит, что связь есть (UX-38).
 */

/** Ответ входа для заблокированного аккаунта: для него подсказки про письмо подтверждения неуместны. */
export const isBlockedMessage = (message: string | undefined): boolean => !!message && /заблокирован/i.test(message);

export type ApiErrorKind = "invalid" | "rate_limited" | "network" | "timeout" | "server" | "other";

export const MESSAGES = {
  rateLimited: "Слишком много попыток. Попробуйте позже.",
  offline: "Нет подключения к интернету. Проверьте Wi-Fi или мобильную сеть и попробуйте ещё раз.",
  network: "Не удалось связаться с сервером. Проверьте интернет и VPN и попробуйте ещё раз.",
  timeout: "Сервер долго не отвечает. Попробуйте ещё раз. Если не поможет, проверьте интернет.",
  submitTimeout: "Мы не дождались ответа. Возможно, действие уже выполнено: проверьте это, прежде чем повторять.",
  server: "На сервере сбой, интернет у вас в порядке. Попробуйте позже.",
  forbidden: "У вас нет доступа к этому разделу.",
  validation: "Проверьте введённые данные.",
  generic: "Произошла ошибка. Попробуйте ещё раз.",
} as const;

/** Отказ о сроках задач называет до трёх задач с названиями до 200 символов, поэтому запас большой. */
const MAX_TEXT = 1000;
const MAX_VALIDATION_ITEMS = 3;

export function classifyApiError(err: unknown): ApiErrorKind {
  if (!axios.isAxiosError(err)) return "other";
  const status = err.response?.status;
  if (status === undefined) {
    return err.code === "ECONNABORTED" || err.code === "ETIMEDOUT" ? "timeout" : "network";
  }
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server";
  if (status >= 400) return "invalid";
  return "other";
}

/**
 * Таймаут при отправке: запрос мог дойти до сервера, и повтор создал бы дубль.
 * Чтение, вход, продление сессии и проверку файла повторять безопасно, для них это обычный таймаут.
 */
function isSubmitTimeout(err: unknown): boolean {
  if (!axios.isAxiosError(err) || classifyApiError(err) !== "timeout") return false;
  const method = (err.config?.method ?? "get").toLowerCase();
  return method !== "get" && method !== "head" && !/\/(login|refresh|check)$/.test(err.config?.url ?? "");
}

/** Сколько секунд просит подождать сервер (Retry-After: секунды или дата); null — не сказал. */
export function retryAfterSeconds(err: unknown): number | null {
  if (!axios.isAxiosError(err)) return null;
  const raw: unknown = err.response?.headers?.["retry-after"];
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const value = String(raw).trim();
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/** «30 секунд», «2 минуты», «1 час 30 минут». Минуты округляются вверх, чтобы не позвать раньше срока. */
export function waitText(seconds: number): string {
  if (seconds < 60) return `${seconds} ${plural(seconds, ["секунду", "секунды", "секунд"])}`;
  const total = Math.ceil(seconds / 60);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return [
    hours > 0 && `${hours} ${plural(hours, ["час", "часа", "часов"])}`,
    minutes > 0 && `${minutes} ${plural(minutes, ["минуту", "минуты", "минут"])}`,
  ].filter(Boolean).join(" ");
}

/** Разметка страницы (ответ прокси), а не знаки «<» и «>» в обычном тексте: «Встреча <3 участников». */
const HTML = /<!doctype|<!--|<\/[a-z]|<(html|head|body|title|meta|link|script|style|iframe|img|svg|h[1-6]|div|span|p|a|b|i|br|hr|pre|center|table|form|input)(\s+[a-z-]+\s*=|\s*\/?>)/i;

/** Строка пригодна для показа: непустая, не слишком длинная, не HTML. */
const safeText = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > MAX_TEXT || HTML.test(s)) return null;
  return s;
};

/** Поля сервера по-русски: общие сообщения вроде «Длина не должна превышать 200 символов.» сами поле не называют. */
const FIELD_LABELS: Record<string, string> = {
  title: "Название", name: "Имя или название", shortname: "Краткое название", summary: "Краткое описание", description: "Описание", location: "Место", content: "Текст", text: "Текст",
  reason: "Причина", comment: "Комментарий", note: "Примечание", message: "Сообщение",
  city: "Город", district: "Район", address: "Адрес", direction: "Направление",
  lastname: "Фамилия", firstname: "Имя", middlename: "Отчество", birthyear: "Год рождения",
  bio: "О себе", report: "Отчёт", booknumber: "Номер книжки", phone: "Телефон", phonenumber: "Телефон",
  email: "Email", newemail: "Email", contactemail: "Email для связи", contactname: "Контактное лицо", contactphone: "Телефон",
  url: "Ссылка", website: "Сайт", category: "Категория", startsat: "Начало", endsat: "Окончание",
};
const UNNAMED_FIELD = /^(Поле обязательно|Длина (не )?должна|Значение должно)/;

/** «Название: длина не должна превышать 200 символов.» Сообщение, которое само называет поле, не меняется. */
function withField(key: string, text: string): string {
  const label = FIELD_LABELS[key.toLowerCase()];
  return label && UNNAMED_FIELD.test(text) ? `${label}: ${text[0].toLowerCase()}${text.slice(1)}` : text;
}

/** Сообщения валидации: пропускаем технические ключи JSON-биндинга ("$.x", "dto"). */
function validationMessages(errors: unknown): string[] {
  if (!errors || typeof errors !== "object") return [];
  const out: string[] = [];
  for (const [key, value] of Object.entries(errors as Record<string, unknown>)) {
    if (key.startsWith("$") || key === "dto") continue;
    const list = Array.isArray(value) ? value : [value];
    for (const item of list) {
      const text = safeText(item);
      if (text) out.push(withField(key, text));
    }
  }
  return out.slice(0, MAX_VALIDATION_ITEMS);
}

/** К сообщению о сбое сервера добавляется код трассировки: по нему администратор находит запись в журнале. */
function withTraceId(text: string, err: unknown): string {
  const id = axios.isAxiosError(err) ? (err.response?.data as { traceId?: unknown } | undefined)?.traceId : undefined;
  return typeof id === "string" && /^[\w:-]{4,64}$/.test(id) ? `${text} Код ошибки: ${id}` : text;
}

export function mapApiError(err: unknown): string {
  const kind = classifyApiError(err);
  // navigator.onLine === false надёжно значит «сети нет»; true ничего не гарантирует, поэтому это только подсказка.
  if (kind === "network") return navigator.onLine === false ? MESSAGES.offline : MESSAGES.network;
  if (kind === "timeout") return isSubmitTimeout(err) ? MESSAGES.submitTimeout : MESSAGES.timeout;
  if (kind === "rate_limited") {
    const wait = retryAfterSeconds(err);
    return wait === null ? MESSAGES.rateLimited : `Слишком много попыток. Повторите через ${waitText(wait)}.`;
  }
  if (kind === "server") return withTraceId(MESSAGES.server, err);
  if (kind === "other" || !axios.isAxiosError(err)) return MESSAGES.generic;

  // 4xx
  const data: unknown = err.response?.data;
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    const specific = safeText(d.error);
    if (specific) return specific;
    const fields = validationMessages(d.errors);
    if (fields.length > 0) return fields.join(" ");
    if (d.errors && typeof d.errors === "object") return MESSAGES.validation;
    // «Validation failed» / «One or more validation errors…» — техническая строка, не показываем.
    const message = safeText(d.message);
    if (message && !/validation/i.test(message)) return message;
    const status = err.response?.status;
    return status === 400 || status === 422 ? MESSAGES.validation : MESSAGES.generic;
  }
  // Строка: HTML (прокси) и любой «сырой» текст не показываем.
  return MESSAGES.generic;
}

/** Сбой загрузки страницы: что не загрузилось и почему. */
export function loadErrorText(what: string, err: unknown): string {
  const forbidden = axios.isAxiosError(err) && err.response?.status === 403;
  return `${what} ${forbidden ? MESSAGES.forbidden : mapApiError(err)}`;
}

/** Сбой действия: «Не удалось …» и причина. После таймаута исход неизвестен, поэтому «Не удалось» не пишем. */
export function actionErrorText(what: string, err: unknown): string {
  return isSubmitTimeout(err) ? MESSAGES.submitTimeout : `${what} ${mapApiError(err)}`;
}

/**
 * Сервер ответил «нет такой записи» (404). Только в этом случае страница пишет «не найдено»;
 * обрыв связи и ошибки сервера показываются как сбой загрузки с кнопкой «Повторить».
 */
export const isNotFoundError = (err: unknown): boolean => axios.isAxiosError(err) && err.response?.status === 404;
