import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { resetLimits } from './support/api';
import { closeDb, query } from './support/db';
import { ORG_ID, USER_ID, createEvent } from './support/data';
import { runId } from './support/env';
import { apiFrom, closeRolePages, pageAs, pageWith } from './support/roles';

// Все формы сайта, кабинета организатора и админки (кроме формы мероприятия: она в 13-event-form-save).
// Просьба Ани 24.12.2026: искать то же, что нашли в форме мероприятия. Для каждой формы проверяется одно и то же:
//   1) сервер не принял данные: причина видна без прокрутки (компьютер и телефон), введённое на месте;
//   2) форму случайно закрыли (Esc): введённое не пропадает молча;
//   3) двойной клик отправляет один запрос.
// Отказ подменяется на границе сети (page.route), поэтому запись в базу не попадает и письма не уходят.

/** Что сайт пишет при сбое сервера (общая обработка и формы со своей). */
const REASON = /На сервере сбой|Внутренняя ошибка сервера/;
/** Вопрос перед закрытием формы с несохранённым. */
const QUESTION = /без сохранения|не сохран[её]н/i;
const NO = () => `${runId()}${Math.floor(Math.random() * 1000)}`;
const PHONE = { width: 375, height: 667 };
const DESKTOP = { width: 1280, height: 720 };

type Opened = {
  page: Page;
  /** Часть страницы с формой: окно или форма. */
  form: Locator;
  /** Поля, которые заполнил человек. */
  typed: [Locator, string][];
  submit: Locator;
};
type FormCase = {
  name: string;
  open: (browser: Browser, size: { width: number; height: number }) => Promise<Opened>;
  /** Запрос сохранения. */
  api: [method: string, path: RegExp];
  /** Форма в окне, которое закрывается по Esc. */
  modal?: boolean;
  /** Чтобы открыть форму, тест уже что-то в ней отметил: «нетронутой» её не проверить. */
  touchedOnOpen?: boolean;
  /** Можно по-настоящему отправить: запись своя, одноразовая. */
  saves?: boolean;
  /** Подтверждение перед отправкой: название кнопки. */
  confirm?: string;
};

const sized = async (page: Page, size: { width: number; height: number }) => { await page.setViewportSize(size); return page; };
const guest = async (browser: Browser) => pageWith(browser, { cookies: [], origins: [] });

async function fillAll(typed: [Locator, string][]) {
  for (const [field, value] of typed) await field.fill(value);
}

/** Одноразовый волонтёр прямо в базе: его можно блокировать и менять. */
async function tempUser(): Promise<{ id: string; email: string }> {
  const email = `e2e.form.${NO()}@example.com`;
  await query(`INSERT INTO users (id, email, email_confirmed, password_hash, first_name, last_name, social_links, role, is_active, is_deleted, consent_given, created_at)
    SELECT UUID_TO_BIN(UUID()), ?, 0, password_hash, 'Проверка', 'Форм', '[]', 'Volunteer', 1, 0, 1, UTC_TIMESTAMP() FROM users WHERE id = UUID_TO_BIN(?)`, [email, USER_ID.volunteer]);
  const [row] = await query<{ id: string }>('SELECT BIN_TO_UUID(id) AS id FROM users WHERE email = ?', [email]);
  return { id: row.id, email };
}

async function userCard(browser: Browser, size: typeof DESKTOP) {
  const user = await tempUser();
  const page = await sized(await pageAs(browser, 'admin'), size);
  await page.goto('/#/admin/users');
  await page.getByPlaceholder('Имя или email…').fill(user.email);
  await page.getByRole('row').filter({ hasText: user.email }).getByRole('button', { name: 'Профиль', exact: true }).click();
  return { page, form: page.getByRole('dialog', { name: 'Информация о пользователе' }), user };
}

async function board(browser: Browser, size: typeof DESKTOP, tab: RegExp | null, button: string, title: string) {
  const page = await sized(await pageAs(browser, 'organizer'), size);
  const ev = await createEvent(page, { publish: true });
  await page.goto(`/#/organizer/coordination?eventId=${ev.id}`);
  if (tab) await page.getByRole('button', { name: tab }).or(page.getByRole('tab', { name: tab })).or(page.getByRole('radio', { name: tab })).first().click();
  await page.getByRole('button', { name: button }).click();
  return { page, form: page.getByRole('dialog', { name: title }) };
}


const news = (mode: 'create' | 'edit') => async (browser: Browser, size: typeof DESKTOP): Promise<Opened> => {
  const page = await sized(await pageAs(browser, 'admin'), size);
  await page.goto('/#/admin/news');
  if (mode === 'edit') {
    const title = `Новость ${NO()}`;
    expect((await apiFrom(page, 'POST', '/api/news', { title, content: 'Прежний текст' })).status).toBe(201);
    await page.reload();
    await page.getByRole('button', { name: `Редактировать: ${title}` }).first().click();
  } else await page.getByRole('button', { name: 'Создать новость' }).first().click();
  const form = page.getByRole('dialog', { name: mode === 'edit' ? 'Редактировать новость' : 'Создать новость' });
  if (mode === 'edit') await expect(form.locator('[name=content]')).toHaveValue('Прежний текст');
  return {
    page, form, submit: form.getByRole('button', { name: mode === 'edit' ? 'Сохранить изменения' : 'Создать новость' }),
    typed: [[form.locator('[name=title]'), 'Субботник в парке'], [form.locator('[name=content]'), 'Длинный текст новости, который писали полчаса'], [form.locator('[name=category]'), 'Обновления']],
  };
};

const organization = (mode: 'create' | 'edit') => async (browser: Browser, size: typeof DESKTOP): Promise<Opened> => {
  const page = await sized(await pageAs(browser, mode === 'create' ? 'admin' : 'organizer'), size);
  let form: Locator;
  if (mode === 'create') {
    await page.goto('/#/admin/organizations');
    await page.getByRole('button', { name: 'Создать организацию' }).click();
    form = page.getByRole('dialog');
  } else {
    await page.goto(`/#/organizer/organizations/${ORG_ID}`);
    form = page.locator('form').filter({ has: page.locator('#org-name') });
  }
  return {
    page, form, submit: form.getByRole('button', { name: mode === 'create' ? 'Создать организацию' : 'Сохранить изменения' }),
    typed: [[form.locator('#org-name'), `Организация ${NO()}`], [form.locator('#org-desc'), 'Описание организации'], [form.locator('#org-address'), 'ул. Ленина, 1']],
  };
};

const video = (role: 'admin' | 'organizer') => async (browser: Browser, size: typeof DESKTOP): Promise<Opened> => {
  const page = await sized(await pageAs(browser, role), size);
  await page.goto(`/#/${role}/videos`);
  await page.getByRole('button', { name: 'Добавить видео' }).first().click();
  const form = page.getByRole('dialog', { name: 'Добавить видео' });
  return {
    page, form, submit: form.getByRole('button', { name: 'Добавить', exact: true }),
    typed: [[form.locator('input[type=url]'), `https://vk.com/video1_${NO()}`], [form.getByPlaceholder('Название видео'), 'Отчёт'], [form.getByPlaceholder('Краткое описание видео...'), 'Описание видео']],
  };
};

// Записи для окон, где администратор или организатор принимает решение: кладутся прямо в базу.
async function bookletRequestRow() {
  const user = await tempUser();
  const last = `Заявкин${NO()}`;
  await query(`INSERT INTO booklet_requests (id, last_name, first_name, birth_year, phone, status, created_at, user_id)
    VALUES (UUID_TO_BIN(UUID()), ?, 'Пётр', 2001, '+373 777 12345', 'Pending', UTC_TIMESTAMP(), UUID_TO_BIN(?))`, [last, user.id]);
  return last;
}
async function bookletRow() {
  const last = `Книжкин${NO()}`;
  await query(`INSERT INTO booklets (id, number, last_name, first_name, birth_year, issued_at, created_at)
    SELECT UUID_TO_BIN(UUID()), COALESCE(MAX(number), 0) + 1, ?, 'Пётр', 2001, '2026-01-10', UTC_TIMESTAMP() FROM booklets`, [last]);
  return last;
}
async function helpRow(status: 'New' | 'Accepted') {
  const title = `Помощь ${NO()}`;
  await query(`INSERT INTO help_requests (id, title, description, category, city, contact_name, contact_phone, status, created_at, version, organization_id)
    VALUES (UUID_TO_BIN(UUID()), ?, 'Привезти дрова', 'Other', 'Тирасполь', 'Мария', '+373 777 12345', ?, UTC_TIMESTAMP(), 1, ${status === 'New' ? 'NULL' : 'UUID_TO_BIN(?)'})`,
  status === 'New' ? [title, status] : [title, status, ORG_ID]);
  return title;
}
async function membershipRow() {
  const user = await tempUser();
  const message = `Хочу помогать ${NO()}`;
  await query(`INSERT INTO organization_applications (id, message, status, pending_marker, created_at, organization_id, user_id)
    VALUES (UUID_TO_BIN(UUID()), ?, 'Pending', 1, UTC_TIMESTAMP(), UUID_TO_BIN(?), UUID_TO_BIN(?))`, [message, ORG_ID, user.id]);
  return message;
}
async function openBooklet(browser: Browser, size: typeof DESKTOP) {
  const last = await bookletRow();
  const page = await sized(await pageAs(browser, 'admin'), size);
  await page.goto('/#/admin/booklets');
  await page.getByRole('button', { name: 'Книжки', exact: true }).last().click();
  await page.getByLabel('Поиск по номеру или ФИО').fill(last);
  await page.getByRole('row').filter({ hasText: last }).getByRole('button', { name: 'Открыть' }).click();
  return { page, form: page.getByRole('dialog', { name: /^Книжка/ }), last };
}

const FORMS: FormCase[] = [
  { name: 'Новость: создание', open: news('create'), api: ['POST', /\/api\/news$/], modal: true, saves: true },
  { name: 'Новость: изменение', open: news('edit'), api: ['PUT', /\/api\/news\/[^/]+$/], modal: true, saves: true },
  { name: 'Организация: создание', open: organization('create'), api: ['POST', /\/api\/organizations$/], modal: true, saves: true },
  { name: 'Организация: карточка у организатора', open: organization('edit'), api: ['PUT', /\/api\/organizations\/[^/]+$/] },
  { name: 'Видео: админка', open: video('admin'), api: ['POST', /\/api\/[^?]*video[^?]*$/i], modal: true, saves: true },
  { name: 'Видео: кабинет организатора', open: video('organizer'), api: ['POST', /\/api\/[^?]*video[^?]*$/i], modal: true, saves: true },
  {
    name: 'Задача мероприятия', api: ['POST', /\/tasks$/], modal: true, saves: true,
    open: async (b, s) => {
      const { page, form } = await board(b, s, null, 'Новая задача', 'Новая задача');
      return { page, form, submit: form.getByRole('button', { name: 'Сохранить' }), typed: [[form.getByLabel('Название задачи'), 'Встретить гостей'], [form.getByLabel('Что нужно сделать'), 'Подробное описание задачи']] };
    },
  },
  {
    name: 'Команда мероприятия', api: ['POST', /\/teams$/], modal: true, saves: true,
    open: async (b, s) => {
      const { page, form } = await board(b, s, /^Команды/, 'Новая команда', 'Новая команда');
      return { page, form, submit: form.getByRole('button', { name: 'Сохранить' }), typed: [[form.getByLabel('Название команды'), 'Первая'], [form.getByLabel('Описание'), 'Описание команды']] };
    },
  },
  {
    name: 'Ресурс мероприятия', api: ['POST', /\/needs$/], modal: true, saves: true,
    open: async (b, s) => {
      const { page, form } = await board(b, s, /^Ресурсы/, 'Добавить ресурс', 'Новая потребность');
      return { page, form, submit: form.getByRole('button', { name: 'Сохранить' }), typed: [[form.getByLabel('Что нужно'), 'Перчатки'], [form.getByLabel('Требуется'), '10'], [form.getByLabel('Примечание'), 'Плотные']] };
    },
  },
  {
    name: 'Публикация организации', api: ['POST', /\/posts$/],
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'organizer'), s);
      await page.goto('/#/organizer/posts');
      const form = page.locator('main');
      return { page, form, submit: page.getByRole('button', { name: 'Опубликовать' }), typed: [[page.getByLabel('Текст публикации'), 'Длинный рассказ о мероприятии']] };
    },
  },
  {
    name: 'Книжка без заявки', api: ['POST', /\/booklets$/], modal: true, saves: true,
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'admin'), s);
      await page.goto('/#/admin/booklets');
      await page.getByRole('button', { name: 'Выдать без заявки' }).click();
      const form = page.getByRole('dialog', { name: 'Выдать книжку без заявки' });
      return { page, form, submit: form.getByRole('button', { name: 'Выдать книжку' }), typed: [[form.getByLabel('Фамилия *'), 'Иванов'], [form.getByLabel('Имя *'), 'Иван'], [form.getByLabel('Год рождения *'), '2001']] };
    },
  },
  {
    name: 'Блокировка пользователя', api: ['POST', /\/block$/], modal: true, saves: true, confirm: 'Заблокировать',
    open: async (b, s) => {
      const { page, form } = await userCard(b, s);
      return { page, form, submit: form.getByRole('button', { name: 'Заблокировать' }), typed: [[form.locator('#block-reason'), 'Нарушение правил сайта']] };
    },
  },
  {
    name: 'Сброс пароля по обращению', api: ['POST', /\/api\/admin\/users\/[^/]+\/.*(reset|password).*$/], modal: true, saves: true,
    open: async (b, s) => {
      const { page, form } = await userCard(b, s);
      await form.getByRole('button', { name: 'Ссылка для сброса пароля' }).click();
      return { page, form, submit: form.getByRole('button', { name: 'Отправить ссылку' }), typed: [[form.getByLabel('Основание'), 'Письмо от 24.12']] };
    },
  },
  {
    name: 'Смена email пользователя', api: ['POST', /\/api\/admin\/users\/[^/]+\/.*email.*$/], modal: true, saves: true, confirm: 'Сменить email',
    open: async (b, s) => {
      const { page, form } = await userCard(b, s);
      await form.getByRole('button', { name: 'Сменить email' }).click();
      return { page, form, submit: form.locator('form').getByRole('button', { name: 'Сменить email' }), typed: [[form.getByLabel('Новый email'), `e2e.new.${NO()}@example.com`], [form.getByLabel('Основание'), 'Письмо от 24.12']] };
    },
  },
  {
    name: 'Написать нам', api: ['POST', /\/api\/feedback$/], modal: true, saves: true,
    open: async (b, s) => {
      const page = await sized(await guest(b), s);
      await page.goto('/#/faq');
      await page.getByRole('button', { name: 'Написать нам' }).first().click();
      const form = page.getByRole('dialog', { name: 'Написать нам' });
      return { page, form, submit: form.getByRole('button', { name: 'Отправить' }), typed: [[form.getByPlaceholder('Ваше имя'), 'Мария'], [form.getByPlaceholder('you@example.com'), 'm@example.com'], [form.locator('textarea'), 'Подробное сообщение о проблеме']] };
    },
  },
  {
    name: 'Заявка на помощь', api: ['POST', /\/help-requests$/],
    open: async (b, s) => {
      const page = await sized(await guest(b), s);
      await page.goto('/#/help');
      const form = page.locator('form').filter({ hasText: 'Какая нужна помощь' });
      await form.getByRole('checkbox').check();
      return { page, form, submit: form.getByRole('button', { name: 'Отправить заявку' }), typed: [[form.getByLabel('Какая нужна помощь'), 'Привезти дрова'], [form.getByLabel('Подробности'), 'Нужно привезти дрова'], [form.getByLabel('Город или село'), 'Тирасполь'], [form.getByLabel('Контактное лицо'), 'Мария'], [form.getByLabel('Телефон'), '+373 777 12345']] };
    },
  },
  {
    name: 'Регистрация', api: ['POST', /\/auth\/register$/],
    open: async (b, s) => {
      const page = await sized(await guest(b), s);
      await page.goto('/#/register');
      const form = page.locator('form');
      await form.getByRole('checkbox').check();
      const pw = form.locator('input[type=password]');
      return { page, form, submit: form.getByRole('button', { name: 'Создать аккаунт' }), typed: [[form.getByPlaceholder('Иван', { exact: true }), 'Мария'], [form.getByPlaceholder('your@email.com'), `e2e.reg.${NO()}@example.com`], [pw.nth(0), 'Slozhny-Parol-26'], [pw.nth(1), 'Slozhny-Parol-26']] };
    },
  },
  {
    name: 'Профиль', api: ['PUT', /\/api\/users\/me$/],
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'volunteer'), s);
      await page.goto('/#/profile');
      await page.getByRole('button', { name: 'Редактировать профиль' }).click();
      const form = page.locator('#profile-settings-form');
      return { page, form, submit: page.getByRole('button', { name: 'Сохранить', exact: true }), typed: [[page.locator('#pf-middle'), 'Ивановна'], [page.locator('#pf-bio'), `О себе ${NO()}`]] };
    },
  },
  {
    name: 'Смена пароля', api: ['PUT', /\/api\/users\/me\/password$/],
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'volunteer'), s);
      await page.goto('/#/profile');
      await page.getByRole('button', { name: 'Редактировать профиль' }).click();
      await page.getByRole('tab', { name: 'Безопасность' }).click();
      const form = page.locator('form').filter({ has: page.locator('#pw-current') });
      return { page, form, submit: form.getByRole('button', { name: 'Изменить пароль' }), typed: [[page.locator('#pw-current'), 'E2eTest2026!'], [page.locator('#pw-new'), 'Slozhny-Parol-26'], [page.locator('#pw-confirm'), 'Slozhny-Parol-26']] };
    },
  },
  {
    name: 'Заявка на добровольческую книжку', api: ['POST', /\/booklet[^?]*$/], modal: true, touchedOnOpen: true,
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'volunteer'), s);
      await page.goto('/#/profile');
      await page.getByRole('tab', { name: 'Информация' }).or(page.getByRole('button', { name: 'Информация' })).first().click();
      await page.getByRole('button', { name: 'Заполнить форму' }).click();
      const form = page.getByRole('dialog', { name: 'Заявка на добровольческую книжку' });
      await form.getByRole('checkbox').check();
      return { page, form, submit: form.getByRole('button', { name: 'Отправить заявку' }), typed: [[form.locator('#bk-year'), '2001'], [form.locator('#bk-phone'), '+373 777 12345'], [form.locator('#bk-comment'), 'Звоните после обеда']] };
    },
  },
  {
    name: 'Заявка в организацию', api: ['POST', /\/organizations\/[^/]+\/(apply|applications|join)[^?]*$/],
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'volunteer'), s);
      await query('DELETE FROM organization_members WHERE user_id = UUID_TO_BIN(?)', [USER_ID.volunteer]);
      await page.goto(`/#/organizations/${ORG_ID}`);
      await page.getByRole('button', { name: /Подать заявку/ }).first().click();
      const form = page.getByRole('dialog', { name: /Заявка в/ });
      return { page, form, submit: form.getByRole('button', { name: 'Отправить заявку' }), typed: [[form.locator('textarea'), 'Хочу помогать']] };
    },
  },
  {
    name: 'Жалоба на профиль', api: ['POST', /report/], modal: true, touchedOnOpen: true,
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'volunteer'), s);
      await page.goto(`/#/users/${USER_ID.organizer}`);
      await page.getByRole('button', { name: 'Пожаловаться на профиль' }).click();
      const form = page.getByRole('dialog', { name: /Жалоба на профиль/ });
      await form.getByRole('radio').first().check();
      return { page, form, submit: form.getByRole('button', { name: 'Отправить жалобу' }), typed: [[form.locator('textarea'), 'Пояснение к жалобе']] };
    },
  },
  {
    name: 'Отзыв заявки на мероприятие', api: ['POST', /\/api\/participations\/[^?]*$|\/cancel|\/withdraw/], modal: true, saves: true,
    open: async (b, s) => {
      const organizer = await pageAs(b, 'organizer');
      const ev = await createEvent(organizer, { publish: true });
      const page = await sized(await pageAs(b, 'volunteer'), s);
      expect((await apiFrom(page, 'POST', `/api/events/${ev.id}/apply`)).status).toBe(201);
      await page.goto('/#/profile');
      await page.getByRole('tab', { name: 'Мои заявки' }).click();
      const row = page.locator('div.rounded-2xl').filter({ hasText: ev.title }).last();
      await row.getByRole('button', { name: 'Отозвать' }).click();
      const form = page.getByRole('dialog', { name: 'Отозвать заявку' });
      return { page, form, submit: form.getByRole('button', { name: 'Отозвать' }), typed: [[form.locator('textarea'), 'Изменились планы']] };
    },
  },
  {
    name: 'Решение по заявке на мероприятие (админка)', api: ['POST', /\/reject$/], modal: true, saves: true,
    open: async (b, s) => {
      const organizer = await pageAs(b, 'organizer');
      const ev = await createEvent(organizer, { publish: true });
      const volunteer = await pageAs(b, 'volunteer');
      expect((await apiFrom(volunteer, 'POST', `/api/events/${ev.id}/apply`)).status).toBe(201);
      const page = await sized(await pageAs(b, 'admin'), s);
      await page.goto('/#/admin/participations');
      await page.getByLabel('Поиск по заявкам').fill(ev.title);
      await expect(page.getByRole('button', { name: 'Отклонить' })).toHaveCount(1);
      await page.getByRole('button', { name: 'Отклонить' }).click();
      const form = page.getByRole('dialog');
      return { page, form, submit: form.getByRole('button', { name: /Отклонить/ }), typed: [[form.locator('textarea'), 'Мест больше нет']] };
    },
  },
  {
    name: 'Запрещённое выражение', api: ['POST', /\/[^/]*terms$/],
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'admin'), s);
      await page.goto('/#/admin/moderation');
      await page.getByRole('button', { name: /выражен|слова|словарь/i }).or(page.getByRole('radio', { name: /выражен|слова/i })).or(page.getByRole('tab', { name: /выражен|слова/i })).first().click();
      const form = page.locator('form').filter({ hasText: 'Как искать' });
      return { page, form, submit: form.getByRole('button', { name: 'Добавить' }), typed: [[form.getByLabel('Выражение'), `запрет${NO()}`]] };
    },
  },
  {
    name: 'Тексты сайта', api: ['PUT', /\/api\/[^?]*content[^?]*$/],
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'admin'), s);
      await query('DELETE FROM site_content_locks').catch(() => undefined);
      await page.goto('/#/admin/content');
      await page.getByRole('button', { name: 'Редактировать', exact: true }).first().click();
      const save = page.getByRole('button', { name: 'Сохранить', exact: true });
      await expect(save).toBeVisible();
      const form = page.locator('div').filter({ has: page.locator('fieldset') }).filter({ has: save }).last();
      return { page, form, submit: save, typed: [[form.locator('input[type=text], textarea').first(), `Текст ${NO()}`]] };
    },
  },
  {
    name: 'Ответ на обращение', api: ['POST', /\/api\/feedback\/[^/]+\/repl[^?]*$/],
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'admin'), s);
      const name = `Автор ${NO()}`;
      expect((await apiFrom(page, 'POST', '/api/feedback', { name, email: 'a@example.com', message: 'Подробный вопрос к администрации' })).status).toBe(201);
      await page.goto('/#/admin/feedback');
      await page.getByRole('button', { name: new RegExp(name) }).click();
      await page.getByRole('button', { name: 'Ответить' }).first().click();
      const form = page.locator('form').filter({ hasText: 'Письмо уйдёт с адреса сайта' });
      return { page, form, submit: form.getByRole('button', { name: 'Отправить ответ' }), typed: [[form.locator('textarea'), 'Здравствуйте! Подробный ответ.']] };
    },
  },
  {
    name: 'Заявка на книжку: отказ администратора', api: ['POST', /\/requests\/[^/]+\/reject$/], modal: true, saves: true,
    open: async (b, s) => {
      const last = await bookletRequestRow();
      const page = await sized(await pageAs(b, 'admin'), s);
      await page.goto('/#/admin/booklets');
      await page.getByRole('row').filter({ hasText: last }).getByRole('button').click();
      const form = page.getByRole('dialog', { name: 'Заявка на добровольческую книжку' });
      await form.getByRole('button', { name: 'Отклонить…' }).click();
      return { page, form, submit: form.getByRole('button', { name: /^Отклонить/ }), typed: [[form.locator('textarea'), 'Не хватает данных']] };
    },
  },
  {
    name: 'Книжка: данные владельца', api: ['PUT', /\/booklets\/[^/]+$/], modal: true, saves: true,
    open: async (b, s) => {
      const { page, form } = await openBooklet(b, s);
      return { page, form, submit: form.getByRole('button', { name: 'Сохранить данные' }), typed: [[form.getByLabel('Имя', { exact: true }), 'Павел'], [form.getByLabel('Отчество'), 'Петрович']] };
    },
  },
  {
    name: 'Книжка: передача другому аккаунту', api: ['PUT', /\/booklets\/[^/]+\/account$/], modal: true,
    open: async (b, s) => {
      const { page, form } = await openBooklet(b, s);
      return { page, form, submit: form.getByRole('button', { name: 'Передать' }), typed: [[form.getByLabel(/Передать другому аккаунту/), USER_ID.volunteer]] };
    },
  },
  {
    name: 'Заявка на помощь: закрытие организацией', api: ['POST', /\/help-requests\/[^/]+\/status$/], modal: true, saves: true,
    open: async (b, s) => {
      const title = await helpRow('Accepted');
      const page = await sized(await pageAs(b, 'organizer'), s);
      await page.goto('/#/organizer/help-requests');
      await page.getByLabel('Поиск по теме и городу').fill(title);
      await page.getByRole('button', { name: /^(Выполнен|Закрыть|Заверш)/ }).last().click();
      const form = page.getByRole('dialog', { name: 'Заявка выполнена' });
      return { page, form, submit: form.getByRole('button', { name: /Отметить/ }), typed: [[form.locator('textarea'), 'Привезли дрова']] };
    },
  },
  {
    name: 'Заявка в организацию: решение организатора', api: ['POST', /\/membership-applications\/[^/]+\/reject$/], modal: true, saves: true,
    open: async (b, s) => {
      const message = await membershipRow();
      const page = await sized(await pageAs(b, 'organizer'), s);
      await page.goto('/#/organizer/applications');
      await page.getByRole('listitem').filter({ hasText: message }).getByRole('button', { name: 'Отклонить' }).click();
      const form = page.getByRole('dialog', { name: 'Отклонить заявку' });
      return { page, form, submit: form.getByRole('button', { name: 'Отклонить' }), typed: [[form.locator('textarea'), 'Мест нет']] };
    },
  },
  {
    name: 'Заявка на мероприятие: решение организатора', api: ['POST', /\/organizer\/participations\/[^/]+\/reject$/], modal: true, saves: true,
    open: async (b, s) => {
      const page = await sized(await pageAs(b, 'organizer'), s);
      const ev = await createEvent(page, { publish: true });
      const volunteer = await pageAs(b, 'volunteer');
      expect((await apiFrom(volunteer, 'POST', `/api/events/${ev.id}/apply`)).status).toBe(201);
      await page.goto('/#/organizer/participations');
      await page.getByRole('listitem').filter({ hasText: ev.title }).getByRole('button', { name: 'Отклонить' }).click();
      const form = page.getByRole('dialog');
      return { page, form, submit: form.getByRole('button', { name: /^Отклонить/ }), typed: [[form.locator('textarea'), 'Мест нет']] };
    },
  },
  {
    name: 'Подтверждение почты администратором', api: ['POST', /\/confirm-email$/], modal: true, saves: true,
    open: async (b, s) => {
      const { page, form } = await userCard(b, s);
      await form.getByRole('button', { name: /Подтвердить/ }).first().click();
      return { page, form, submit: form.getByRole('button', { name: 'Подтвердить', exact: true }), typed: [[form.getByLabel('Основание подтверждения'), 'Звонок 24.12']] };
    },
  },
  {
    name: 'Вход', api: ['POST', /\/auth\/login$/],
    open: async (b, s) => {
      const page = await sized(await guest(b), s);
      await page.goto('/#/login');
      const form = page.locator('form');
      return { page, form, submit: form.getByRole('button', { name: 'Войти' }), typed: [[page.locator('#login-name'), 'someone@example.com'], [form.locator('input[type=password]'), 'Slozhny-Parol-26']] };
    },
  },
  {
    name: 'Забыли пароль', api: ['POST', /\/auth\/forgot-password$/],
    open: async (b, s) => {
      const page = await sized(await guest(b), s);
      await page.goto('/#/forgot-password');
      const form = page.locator('form');
      return { page, form, submit: form.getByRole('button', { name: 'Отправить ссылку' }), typed: [[form.locator('input[type=email]'), 'someone@example.com']] };
    },
  },
  {
    name: 'Новый пароль по ссылке из письма', api: ['POST', /\/auth\/reset-password$/],
    open: async (b, s) => {
      const page = await sized(await guest(b), s);
      await page.goto('/#/reset-password?email=a%40example.com&token=abc');
      const form = page.locator('form');
      const pw = form.locator('input[type=password]');
      return { page, form, submit: form.locator('button[type=submit]'), typed: [[pw.nth(0), 'Slozhny-Parol-26'], [pw.nth(1), 'Slozhny-Parol-26']] };
    },
  },
  {
    name: 'Письмо подтверждения ещё раз', api: ['POST', /\/auth\/resend-confirmation$/],
    open: async (b, s) => {
      const page = await sized(await guest(b), s);
      await page.goto('/#/resend-confirmation');
      const form = page.locator('form');
      return { page, form, submit: form.locator('button[type=submit]'), typed: [[form.locator('input[type=email]'), 'someone@example.com']] };
    },
  },
  {
    name: 'Жалоба: решение администратора', api: ['POST', /\/reports\/[^/]+\/resolve$/], modal: true, saves: true,
    open: async (b, s) => {
      const target = await tempUser();
      const last = `Жалобин${NO()}`;
      await query('UPDATE users SET last_name = ? WHERE id = UUID_TO_BIN(?)', [last, target.id]);
      await query(`INSERT INTO content_reports (id, reason, status, created_at, reporter_user_id, target_user_id)
        VALUES (UUID_TO_BIN(UUID()), 'Other', 'Open', UTC_TIMESTAMP(), UUID_TO_BIN(?), UUID_TO_BIN(?))`, [USER_ID.volunteer, target.id]);
      const page = await sized(await pageAs(b, 'admin'), s);
      await page.goto('/#/admin/moderation');
      await page.getByRole('group', { name: 'Раздел модерации' }).getByRole('button', { name: /^Жалобы/ }).click();
      await page.getByRole('listitem').filter({ hasText: last }).getByRole('button', { name: 'Рассмотреть' }).click();
      const form = page.getByRole('dialog', { name: /^Жалоба на/ });
      return { page, form, submit: form.getByRole('button', { name: 'Закрыть без мер' }), typed: [[form.locator('textarea'), 'Нарушения нет']] };
    },
  },
  {
    name: 'Публикация: изменение', api: ['PUT', /\/organization-posts\/[^/]+$/], modal: true, saves: true,
    open: async (b, s) => {
      const text = `Публикация ${NO()}`;
      await query(`INSERT INTO organization_posts (id, author_user_id, text, is_hidden, created_at, organization_id)
        VALUES (UUID_TO_BIN(UUID()), UUID_TO_BIN(?), ?, 0, UTC_TIMESTAMP(), UUID_TO_BIN(?))`, [USER_ID.organizer, text, ORG_ID]);
      const page = await sized(await pageAs(b, 'organizer'), s);
      await page.goto('/#/organizer/posts');
      await expect(page.getByText(text)).toBeVisible();
      await page.getByRole('button', { name: 'Изменить публикацию' }).first().click();
      const form = page.getByRole('dialog', { name: 'Изменить публикацию' });
      return { page, form, submit: form.getByRole('button', { name: 'Сохранить текст' }), typed: [[form.getByLabel('Текст публикации'), 'Новый длинный рассказ']] };
    },
  },
  {
    name: 'Регистрация: окно на главной', api: ['POST', /\/auth\/register$/], modal: true, touchedOnOpen: true,
    open: async (b, s) => {
      const page = await sized(await guest(b), s);
      await page.goto('/#/');
      await page.locator('main').getByRole('button', { name: /волонтёр|Присоедин|Зарегистр/i }).first().click();
      const form = page.getByRole('dialog');
      await form.getByRole('checkbox').check();
      const pw = form.locator('input[type=password]');
      return { page, form, submit: form.locator('button[type=submit]'), typed: [[form.locator('input[type=email]'), `e2e.reg.${NO()}@example.com`], [pw.nth(0), 'Slozhny-Parol-26'], [pw.nth(1), 'Slozhny-Parol-26']] };
    },
  },
  {
    name: 'Заявка на помощь: взять от организации', api: ['POST', /\/help-requests\/[^/]+\/accept$/],
    open: async (b, s) => {
      const title = await helpRow('New');
      const page = await sized(await pageAs(b, 'organizer'), s);
      await page.goto('/#/organizer/help-requests');
      await page.getByLabel('Поиск по теме и городу').fill(title);
      await expect(page.getByRole('button', { name: 'Взять заявку' })).toHaveCount(1);
      await page.getByRole('button', { name: 'Взять заявку' }).click();
      const form = page.getByRole('dialog', { name: 'Взять заявку' });
      return { page, form, submit: form.getByRole('button', { name: 'Взять', exact: true }), typed: [] };
    },
  },
];

// Известные ошибки сайта на 24.12.2026 (проверено на main после PR 34). Исправляют их сайт PR 36 и 37, API PR 47 и 52.
// После их слияния уберите форму из списка (или тег у теста), и тест войдёт в обязательный прогон.
const KNOWN_BUG = { tag: '@known-bug' };
/** Причина отказа напечатана вверху прокрученной формы, у нажатой кнопки её не видно. */
const HIDDEN_REASON: Record<string, ('компьютер' | 'телефон')[]> = {
  'Новость: создание': ['компьютер', 'телефон'],
  'Новость: изменение': ['компьютер', 'телефон'],
  'Организация: создание': ['компьютер', 'телефон'],
  'Организация: карточка у организатора': ['компьютер', 'телефон'],
  'Видео: админка': ['компьютер', 'телефон'],
  'Видео: кабинет организатора': ['компьютер', 'телефон'],
  'Блокировка пользователя': ['компьютер', 'телефон'],
  'Заявка на добровольческую книжку': ['компьютер', 'телефон'],
  'Смена email пользователя': ['компьютер'],
  'Книжка без заявки': ['телефон'],
  'Заявка на книжку: отказ администратора': ['телефон'],
  'Книжка: передача другому аккаунту': ['телефон'],
  'Подтверждение почты администратором': ['телефон'],
  // На телефоне причина то видна, то нет: зависит от того, куда прокрутилась форма.
  'Профиль': ['телефон'],
  'Книжка: данные владельца': ['телефон'],
};
/** Окна, которые спрашивают перед закрытием. Остальные стирают набранное по Esc: общая причина в Modal и useDialog. */
const ASKS_BEFORE_CLOSE = ['Публикация: изменение'];

/** Подменяет ответ на сохранение; возвращает счётчик запросов. */
async function refuse(page: Page, [method, path]: FormCase['api'], delayMs = 0) {
  const sent: string[] = [];
  await page.route(url => path.test(url.pathname), async r => {
    if (r.request().method() !== method) return r.fallback();
    sent.push(r.request().url());
    if (delayMs) await new Promise(done => setTimeout(done, delayMs));
    await r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Внутренняя ошибка сервера.', code: 'InternalServerError', traceId: 'e2e-fault-injection' }) });
  });
  return sent;
}

test.beforeEach(async () => { await resetLimits(); });
test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

for (const f of FORMS) {
  test.describe(f.name, () => {
    for (const [device, size] of [['компьютер', DESKTOP], ['телефон', PHONE]] as const) {
      test(`Отказ: причина видна без прокрутки, введённое на месте (${device})`, HIDDEN_REASON[f.name]?.includes(device) ? KNOWN_BUG : {}, async ({ browser }) => {
        const { page, typed, submit } = await f.open(browser, size);
        const sent = await refuse(page, f.api);
        await fillAll(typed);
        await submit.click();
        if (f.confirm) await page.getByRole('dialog').last().getByRole('button', { name: f.confirm }).click();
        await expect.poll(() => sent.length).toBe(1);
        const reason = page.getByText(REASON).first();
        await expect(reason).toBeVisible();
        await expect.soft(reason, 'причину видно без прокрутки').toBeInViewport({ timeout: 2_000 });
        for (const [field, value] of typed) await expect.soft(field).toHaveValue(value);
      });
    }

    test('Двойной клик отправляет один запрос', async ({ browser }) => {
      test.skip(!!f.confirm, 'перед отправкой есть подтверждение');
      const { page, typed, submit } = await f.open(browser, DESKTOP);
      const sent = await refuse(page, f.api, 600);
      await fillAll(typed);
      await submit.dblclick();
      await expect(page.getByText(REASON).first()).toBeVisible();
      expect(sent).toHaveLength(1);
    });

    if (f.modal) {
      test('Esc: введённое не пропадает молча', ASKS_BEFORE_CLOSE.includes(f.name) ? {} : KNOWN_BUG, async ({ browser }) => {
        const { page, typed, form } = await f.open(browser, DESKTOP);
        await fillAll(typed);
        await page.keyboard.press('Escape');
        // Либо форма осталась открытой, либо сайт спрашивает, закрыть ли её без сохранения.
        await page.waitForTimeout(400);
        const question = page.getByText(QUESTION).first();
        await expect(form.or(question).first(), 'форма закрылась, введённое пропало без вопроса').toBeVisible({ timeout: 1_000 });
        if (await question.isVisible()) await page.getByRole('dialog').last().getByRole('button', { name: /^(Отмена|Остаться|Продолжить|Вернуться)/ }).click();
        for (const [field, value] of typed) await expect(field, 'после отказа закрывать введённое на месте').toHaveValue(value);
      });

      if (!f.touchedOnOpen) {
        test('Esc в нетронутой форме закрывает её без вопроса', async ({ browser }) => {
          const { page, typed, form } = await f.open(browser, DESKTOP);
          await expect(typed[0][0]).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(form).toBeHidden({ timeout: 2_000 });
          await expect(page.getByText(QUESTION)).toHaveCount(0);
        });
      }

      if (f.saves) {
        test('После успешного сохранения окно закрывается без вопроса', async ({ browser }) => {
          const { page, typed, form, submit } = await f.open(browser, DESKTOP);
          await fillAll(typed);
          const answer = page.waitForResponse(r => r.request().method() === f.api[0] && f.api[1].test(new URL(r.url()).pathname));
          await submit.click();
          if (f.confirm) await page.getByRole('dialog').last().getByRole('button', { name: f.confirm }).click();
          const saved = await answer;
          expect(saved.status(), await saved.text().catch(() => '')).toBeLessThan(300);
          await page.waitForTimeout(800);
          if (await form.isVisible()) await page.keyboard.press('Escape'); // окно, которое после сохранения остаётся открытым
          await expect(form).toBeHidden({ timeout: 5_000 });
          await expect(page.getByText(QUESTION)).toHaveCount(0);
        });
      }
    }
  });
}

test.describe('Новость: настоящее сохранение', () => {
  test('Категория, которую ввели в форме, сохраняется', KNOWN_BUG, async ({ browser }) => {
    const { page, form, typed, submit } = await news('create')(browser, DESKTOP);
    const title = `Категория ${NO()}`;
    await fillAll(typed);
    await form.locator('[name=title]').fill(title);
    await submit.click();
    await expect(form).toBeHidden();
    await page.reload();
    await page.getByRole('button', { name: `Редактировать: ${title}` }).first().click();
    const edit = page.getByRole('dialog', { name: 'Редактировать новость' });
    await expect(edit.locator('[name=content]')).toHaveValue('Длинный текст новости, который писали полчаса');
    await expect(edit.locator('[name=category]'), 'категория молча пропала').toHaveValue('Обновления');
  });

  test('Категория: метка и фильтр у гостя, очистка, новость без категории', KNOWN_BUG, async ({ browser }) => {
    const admin = await pageAs(browser, 'admin');
    const n = NO();
    const category = `Тема <b>${n.slice(-8)}`;
    const add = async (title: string, body: object) => {
      const r = await apiFrom<{ id: string }>(admin, 'POST', '/api/news', { title, content: 'Текст новости', ...body });
      expect(r.status).toBe(201);
      expect((await apiFrom(admin, 'POST', `/api/admin/news/${r.body.id}/publish`)).status).toBeLessThan(300);
      return r.body.id;
    };
    const withCat = await add(`С темой ${n}`, { category: `  ${category}  ` });
    const plain = await add(`Без темы ${n}`, {});
    await resetLimits(); // у гостя список новостей хранится в кэше 20 секунд
    const page = await guest(browser);
    await page.goto('/#/news');
    await expect(page.getByText(`С темой ${n}`).first()).toBeVisible();
    await page.getByRole('button', { name: category }).click();
    await expect(page.getByText(`С темой ${n}`).first()).toBeVisible();
    await expect(page.getByText(`Без темы ${n}`)).toHaveCount(0);
    await page.goto(`/#/news/${withCat}`);
    await expect(page.getByText(category, { exact: true }).first()).toBeVisible();
    await page.goto(`/#/news/${plain}`);
    await expect(page.getByRole('heading', { name: `Без темы ${n}` }).first()).toBeVisible();
    await expect(page.getByText(/null|undefined/)).toHaveCount(0);

    // Очистили поле в форме: категории больше нет ни в базе, ни у гостя.
    await admin.goto('/#/admin/news');
    await admin.reload();
    await admin.getByRole('button', { name: `Редактировать: С темой ${n}` }).first().click();
    const form = admin.getByRole('dialog', { name: 'Редактировать новость' });
    await expect(form.locator('[name=category]')).toHaveValue(category);
    await form.locator('[name=category]').fill('');
    await form.getByRole('button', { name: 'Сохранить изменения' }).click();
    await expect(form).toBeHidden();
    const [row] = await query<{ category: string | null }>('SELECT category FROM news WHERE id = UUID_TO_BIN(?)', [withCat]);
    expect(row.category).toBeNull();
    await resetLimits();
    // Новый гость: браузер прежнего ещё 15 секунд показывает свою копию списка (Cache-Control), так задумано.
    const next = await guest(browser);
    await next.goto('/#/news');
    await expect(next.getByText(`С темой ${n}`).first()).toBeVisible();
    await expect(next.getByRole('button', { name: category })).toHaveCount(0);
  });

  test('Категория на границе API: 50 и 51 знак, неверный тип, без прав, без поля', KNOWN_BUG, async ({ browser }) => {
    const admin = await pageAs(browser, 'admin');
    const base = { title: `Граница ${NO()}`, content: 'Текст' };
    const made = await apiFrom<{ id: string; category: string | null }>(admin, 'POST', '/api/news', { ...base, category: '😀'.repeat(50) });
    expect(made.status).toBe(201);
    expect(made.body.category).toBe('😀'.repeat(50));
    const put = (body: object, who = admin) => apiFrom<{ category?: string | null }>(who, 'PUT', `/api/news/${made.body.id}`, { ...base, ...body });
    expect((await put({ category: 'Я'.repeat(51) })).status).toBe(400);
    for (const wrong of [7, true, ['Тема'], { a: 1 }]) expect((await put({ category: wrong })).status, JSON.stringify(wrong)).toBe(400);
    expect((await put({ category: 'Чужая' }, await pageAs(browser, 'volunteer'))).status).toBe(403);
    expect((await put({})).body.category, 'без поля прежняя категория остаётся').toBe('😀'.repeat(50));
    for (const empty of ['   ', '', null]) {
      expect((await put({ category: 'Тема' })).body.category).toBe('Тема');
      expect((await put({ category: empty })).body.category, JSON.stringify(empty)).toBeNull();
    }
  });

  test('Слишком длинный заголовок: понятно, какое поле исправить, и текст на месте', KNOWN_BUG, async ({ browser }) => {
    const { form, typed, submit } = await news('create')(browser, DESKTOP);
    await fillAll(typed);
    const long = 'Я'.repeat(301);
    await form.locator('[name=title]').fill(long);
    if ((await form.locator('[name=title]').inputValue()).length < 301) return; // поле само не даёт ввести лишнее
    await submit.click();
    const reason = form.getByText(/300/).first();
    await expect(reason).toBeVisible();
    await expect.soft(form.getByText(/(Название|Заголовок).*300/).first(), 'названо поле').toBeVisible({ timeout: 1_000 });
    await expect.soft(reason, 'причину видно без прокрутки').toBeInViewport({ timeout: 2_000 });
    await expect(form.locator('[name=content]')).toHaveValue('Длинный текст новости, который писали полчаса');
  });
});

const CYRILLIC_ONLY = /^[^A-Za-z]*$/;
/** Значения полей организации: что ввели, то и должно остаться после сохранения. */
const ORG_FIELDS: [string, string][] = [
  ['#org-short', 'Кратко «1 < 2»'], ['#org-city', 'Тирасполь'], ['#org-phone', '+373 777 12345'], ['#org-email', 'org@example.com'], ['#org-site', 'https://example.com'],
  ['#org-address', 'ул. Ленина, 1'], ['#org-telegram', '@e2eorg'], ['#org-instagram', 'https://instagram.com/e2e'], ['#org-facebook', 'https://facebook.com/e2e'], ['#org-vk', 'https://vk.com/e2e'],
];
const digits = (v: string) => v.replace(/[\s()-]/g, '');

test.describe('Настоящее сохранение: что ввели, то и осталось', () => {
  test('Организация: все поля сохраняются, очищенные становятся пустыми', async ({ browser }) => {
    const { page, form, submit } = await organization('edit')(browser, DESKTOP);
    try {
      for (const [id, value] of ORG_FIELDS) await form.locator(id).fill(value);
      await submit.click();
      await expect(page.getByText(/сохранен/i).first()).toBeVisible();
      await page.reload();
      await expect(form.locator('#org-name')).not.toHaveValue('');
      for (const [id, value] of ORG_FIELDS) {
        // @имя в Telegram сайт превращает в полную ссылку: это не потеря.
        expect.soft(digits(await form.locator(id).inputValue()), id).toBe(digits(value).replace(/^@/, 'https://t.me/'));
      }
      for (const [id] of ORG_FIELDS) await form.locator(id).fill('');
      await submit.click();
      await expect(page.getByText(/сохранен/i).first()).toBeVisible();
      await page.reload();
      await expect(form.locator('#org-name')).not.toHaveValue('');
      for (const [id] of ORG_FIELDS) await expect.soft(form.locator(id), id).toHaveValue('');
    } finally { await query('UPDATE organizations SET city = ? WHERE id = UUID_TO_BIN(?)', ['Тирасполь', ORG_ID]); }
  });

  test('Организация: набранное, но не добавленное направление не пропадает молча', KNOWN_BUG, async ({ browser }) => {
    const { page, form, typed, submit } = await organization('create')(browser, DESKTOP);
    await fillAll(typed);
    await form.getByRole('button', { name: 'Добавить своё направление' }).click();
    const name = `Направление ${NO()}`;
    await form.getByLabel('Название нового направления').fill(name);
    await submit.click();
    // Либо сайт просит нажать «Добавить» (окно открыто), либо направление попало в организацию.
    await page.waitForTimeout(2_000);
    if (await form.isVisible()) return;
    const saved = await query('SELECT 1 FROM organization_categories WHERE name = ?', [name]);
    expect(saved, 'направление молча пропало').toHaveLength(1);
  });

  test('Организация: неверный адрес сайта, причина видна без прокрутки', KNOWN_BUG, async ({ browser }) => {
    const { page, form, submit } = await organization('edit')(browser, DESKTOP);
    await form.locator('#org-site').fill('example.com');
    await submit.click();
    const reason = page.getByText(/Адрес сайта должен начинаться/);
    await expect(reason).toBeVisible();
    await expect(reason).toBeInViewport({ timeout: 2_000 });
    await expect(form.locator('#org-site')).toHaveValue('example.com');
  });

  test('Профиль: все поля сохраняются, очищенные становятся пустыми', async ({ browser }) => {
    const page = await pageAs(browser, 'volunteer');
    const settings = async () => { await page.goto('/#/profile'); await page.reload(); await page.getByRole('button', { name: 'Редактировать профиль' }).click(); };
    const save = async () => {
      const done = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/users/me'));
      await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
      expect((await done).status()).toBeLessThan(300);
    };
    const values: [string, string][] = [['#pf-middle', 'Ивановна'], ['#pf-birth', '2001'], ['#pf-bio', 'О себе: 1 < 2'], ['#pf-social', 'https://t.me/e2e\nhttps://vk.com/e2e']];
    await settings();
    for (const [id, v] of values) await page.locator(id).fill(v);
    await save();
    await settings();
    for (const [id, v] of values) await expect.soft(page.locator(id), id).toHaveValue(v);
    for (const [id] of values) await page.locator(id).fill('');
    await save();
    await settings();
    for (const [id] of values) await expect.soft(page.locator(id), id).toHaveValue('');
  });

  for (const [what, id, value, tag] of [
    ['ссылка без https', '#pf-social', 't.me/e2e', KNOWN_BUG],
    ['шесть ссылок', '#pf-social', Array.from({ length: 6 }, (_, i) => `https://t.me/e2e${i}`).join('\n'), KNOWN_BUG],
    ['номер книжки со знаком «_»', '#pf-book', 'V_1', KNOWN_BUG],
    ['имя длиннее 100 знаков', '#pf-first', 'Я'.repeat(101), {}],
  ] as const) {
    test(`Профиль, ${what}: причина по-русски, видна, введённое на месте`, tag, async ({ browser }) => {
      const page = await pageAs(browser, 'volunteer');
      await page.goto('/#/profile');
      await page.getByRole('button', { name: 'Редактировать профиль' }).click();
      await page.locator(id).fill(value);
      const done = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/users/me'));
      await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
      expect((await done).status()).toBe(400);
      const reason = page.getByRole('alert').filter({ hasText: /\S/ }).first();
      await expect(reason).toBeVisible();
      const text = (await reason.innerText()).trim();
      expect.soft(text.replace(/https|V-\d+/g, ''), `причина по-русски: ${text}`).toMatch(CYRILLIC_ONLY);
      expect.soft(text, 'сказано, что исправить').not.toMatch(/Проверьте введённые данные/);
      await expect.soft(reason).toBeInViewport({ timeout: 2_000 });
      await expect(page.locator(id)).toHaveValue(value);
    });
  }

  test('Взять с собой: строка с количеством, но без названия, не пропадает молча', KNOWN_BUG, async ({ browser }) => {
    const page = await pageAs(browser, 'organizer');
    const ev = await createEvent(page, { publish: true });
    await page.goto(`/#/organizer/coordination?eventId=${ev.id}`);
    await page.getByRole('button', { name: /^Взять с собой/ }).or(page.getByRole('radio', { name: /^Взять с собой/ })).first().click();
    const add = page.getByRole('button', { name: 'Добавить строку' });
    await add.click();
    await page.getByLabel('Что взять, строка 1').fill('Перчатки');
    await add.click();
    await page.getByLabel('Сколько, строка 2').fill('2 бутылки');
    // Либо сайт сразу просит вписать название и не даёт сохранить, либо строка остаётся на экране после сохранения.
    const save = page.getByRole('button', { name: 'Сохранить список' });
    if (await save.isDisabled()) await expect(page.getByRole('alert').filter({ hasText: /Строка 2/ })).toBeVisible();
    else await save.click();
    await page.waitForTimeout(1_000);
    await expect(page.getByLabel('Сколько, строка 2'), 'строка молча пропала').toHaveValue('2 бутылки', { timeout: 1_000 });
  });

  test('Ресурс: количество «1e3» не сохраняется как другое число и объяснено', KNOWN_BUG, async ({ browser }) => {
    const { page, form } = await board(browser, DESKTOP, /^Ресурсы/, 'Добавить ресурс', 'Новая потребность');
    await form.getByLabel('Что нужно').fill('Перчатки');
    const need = form.getByLabel('Требуется');
    if (await need.getAttribute('type') === 'number') await need.pressSequentially('1e3'); else await need.fill('1e3');
    const save = form.getByRole('button', { name: 'Сохранить' });
    if (await save.isDisabled()) {
      await expect(form.getByText(/целое число|только цифр|от \d/i).first(), 'кнопка выключена без объяснения').toBeVisible({ timeout: 1_000 });
      return;
    }
    await save.click();
    await expect(page.getByText(/1\s?000|целое число|только цифр/i).first()).toBeVisible();
  });

  test('Книжка: пустой год рождения не превращается в 0, причина понятна', async ({ browser }) => {
    const { page, form, last } = await openBooklet(browser, DESKTOP);
    await form.getByLabel('Год рождения').fill('');
    await form.getByRole('button', { name: 'Сохранить данные' }).click();
    const reason = form.getByRole('alert').first();
    await expect(reason).toBeVisible();
    await expect.soft(reason).toContainText(/год/i);
    await expect.soft(form.getByLabel('Год рождения')).toHaveValue('');
    const [row] = await query<{ y: number }>('SELECT birth_year AS y FROM booklets WHERE last_name = ?', [last]);
    expect(row.y).toBe(2001);
    await expect(page.getByText('Данные книжки сохранены')).toHaveCount(0);
  });

  test('Решение по заявке: слишком длинный комментарий не теряется, причина названа', KNOWN_BUG, async ({ browser }) => {
    const f = FORMS.find(x => x.name === 'Решение по заявке на мероприятие (админка)')!;
    const { page, form, submit } = await f.open(browser, DESKTOP);
    const area = form.locator('textarea');
    await area.fill('Я'.repeat(1001));
    if ((await area.inputValue()).length <= 1000) return; // поле само не даёт ввести лишнее
    await submit.click();
    await expect(page.getByText(/1000/).first(), 'причина названа').toBeVisible({ timeout: 3_000 });
    await expect(area).toHaveValue('Я'.repeat(1001));
  });

  test('Написать нам: слишком длинное и слишком короткое сообщение, причина понятна, текст на месте', async ({ browser }) => {
    const f = FORMS.find(x => x.name === 'Написать нам')!;
    const { form, typed, submit } = await f.open(browser, DESKTOP);
    await fillAll(typed);
    const area = form.locator('textarea');
    for (const [value, limit] of [['Я'.repeat(2001), /2000/], ['Привет', /10/]] as const) {
      await area.fill(value);
      if ((await area.inputValue()) !== value) continue; // поле само не даёт ввести лишнее
      await submit.click();
      await expect.soft(form.getByText(limit).first(), `${value.length} знаков: причина названа`).toBeVisible({ timeout: 3_000 });
      await expect.soft(area).toHaveValue(value);
    }
  });
});

test.describe('Окна с особым поведением', () => {
  test('Книжка: набранный новый номер не пропадает молча по Esc', KNOWN_BUG, async ({ browser }) => {
    const { page, form } = await openBooklet(browser, DESKTOP);
    const number = form.locator('fieldset').filter({ hasText: 'Номер' }).first().locator('input').first();
    await number.fill('987654');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await expect(form.or(page.getByText(QUESTION).first()).first(), 'окно закрылось, новый номер пропал без вопроса').toBeVisible({ timeout: 1_000 });
  });

  test('Заявка в организацию: окно закрыли по Esc и открыли снова, текст на месте', async ({ browser }) => {
    const { page, form, typed } = await FORMS.find(x => x.name === 'Заявка в организацию')!.open(browser, DESKTOP);
    await fillAll(typed);
    await page.keyboard.press('Escape');
    await expect(form).toBeHidden();
    await page.getByRole('button', { name: /Подать заявку/ }).first().click();
    for (const [field, value] of typed) await expect(field).toHaveValue(value);
  });

  for (const [status, code, text] of [
    [404, 'NotFound', 'Заявка не найдена.'],
    [409, 'Conflict', 'Заявка уже рассмотрена другим организатором.'],
  ] as const) {
    test(`Решение по заявке (админка), ${status}: причина видна, хотя окно закрылось`, async ({ browser }) => {
      const f = FORMS.find(x => x.name === 'Решение по заявке на мероприятие (админка)')!;
      const { page, typed, submit } = await f.open(browser, DESKTOP);
      await page.route(url => f.api[1].test(url.pathname), r => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: text, code }) }));
      await fillAll(typed);
      await submit.click();
      const reason = page.getByRole('alert').filter({ hasText: /не найдена|уже рассмотрена/ }).first();
      await expect(reason).toBeVisible();
      await expect(reason).toBeInViewport();
    });
  }
});

test.describe('Случайное закрытие мышью', () => {
  for (const name of ['Новость: создание', 'Написать нам']) {
    test(`${name}: выделили текст и отпустили мышь за окном, введённое не пропало`, KNOWN_BUG, async ({ browser }) => {
      const { page, form, typed } = await FORMS.find(x => x.name === name)!.open(browser, DESKTOP);
      await fillAll(typed);
      const box = (await typed[0][0].boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(20, box.y + box.height / 2, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(400);
      await expect(form.or(page.getByText(QUESTION)).first()).toBeVisible({ timeout: 1_000 });
    });
    test(`${name}: щёлкнули мимо окна, введённое не пропало молча`, KNOWN_BUG, async ({ browser }) => {
      const { page, form, typed } = await FORMS.find(x => x.name === name)!.open(browser, DESKTOP);
      await fillAll(typed);
      await page.mouse.click(20, 300);
      await page.waitForTimeout(400);
      await expect(form.or(page.getByText(QUESTION)).first()).toBeVisible({ timeout: 1_000 });
    });
  }
});

test.describe('Другие сбои: 403 и обрыв связи', () => {
  for (const [what, act] of [
    ['403', (p: Page) => p.route('**/api/feedback', r => r.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"Недостаточно прав.","code":"Forbidden"}' }))],
    ['обрыв связи', (p: Page) => p.route('**/api/feedback', r => r.abort('timedout'))],
  ] as const) {
    test(`Написать нам, ${what}: причина на виду, введённое на месте, повтор возможен`, async ({ browser }) => {
      const { page, form, typed, submit } = await FORMS.find(x => x.name === 'Написать нам')!.open(browser, PHONE);
      await act(page);
      await fillAll(typed);
      await submit.click();
      const reason = form.getByRole('alert').filter({ hasText: /Не удалось|Нет прав|Недостаточно прав|не дождались ответа/ }).first();
      await expect(reason).toBeVisible();
      await expect(reason).toBeInViewport();
      for (const [field, value] of typed) await expect(field).toHaveValue(value);
      await expect(submit).toBeEnabled();
    });
  }
});
