import { expect, test, type Browser, type Locator, type Page, type Route } from '@playwright/test';
import { resetLimits } from './support/api';
import { waitForApi } from './support/auth';
import { closeDb, query } from './support/db';
import { applyAndApprove, createEvent, eventBody, type Ev, type EventOpts } from './support/data';
import { USERS, runId } from './support/env';
import { apiFrom, closeRolePages, pageAs } from './support/roles';
import { hoursFromNow, localInput } from './support/time';

// Сохранение формы «Редактировать мероприятие»: каждое поле, отказы сервера, сбои сети, двойной клик.
// Находка Ани 24.12.2026: сервер отказал (задача мероприятия выходит за новые даты), а человек видит только мелькнувшую
// загрузку на кнопке. Ошибка выводится вверху формы, а кнопка «Сохранить изменения» внизу прокручиваемого окна.
// Правило для всех отказов одно: после нажатия «Сохранить» причина видна на экране без прокрутки, введённое не пропало,
// в базе ничего не изменилось. Настоящие PHP API и MySQL; подменяются только сбои сети (page.route).
// @known-bug — красные по задумке до исправления (PROC-5); что именно остаётся после исправления формы, см. описание PR.

const BUG = { tag: '@known-bug' };
const SAVE = 'Сохранить изменения';

test.beforeEach(async () => { await resetLimits(); });
test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

type Row = { title: string; description: string; location: string; starts_at: Date; ends_at: Date; max_participants: number | null; tags: unknown; category: string };
const rowOf = async (id: string) =>
  (await query<Row>('SELECT title, description, location, starts_at, ends_at, max_participants, tags, category FROM events WHERE id = UUID_TO_BIN(?)', [id]))[0];

const field = (form: Locator, name: string) => form.locator(`[name=${name}]`);

/** Администратор находит мероприятие и открывает его форму, как Аня. */
async function openForm(admin: Page, ev: Ev): Promise<Locator> {
  await admin.goto('/#/admin/events');
  await admin.getByPlaceholder('Поиск по названию…').fill(ev.title);
  await admin.getByRole('button', { name: `Редактировать: ${ev.title}` }).first().click();
  const form = admin.getByRole('dialog', { name: 'Редактировать мероприятие' });
  await expect(field(form, 'description')).not.toHaveValue('');
  await expect(form.getByRole('button', { name: SAVE })).toBeEnabled();
  return form;
}

async function prepared(browser: Browser, o: EventOpts = {}) {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer, { publish: true, ...o });
  const admin = await pageAs(browser, 'admin');
  return { organizer, admin, ev };
}

const addTask = async (organizer: Page, eventId: string, title: string, dueInHours: number) => {
  const res = await apiFrom(organizer, 'POST', `/api/coordination/events/${eventId}/tasks`, { title, dueAt: hoursFromNow(dueInHours).toISOString(), status: 'Published' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
};

/** Нажимает «Сохранить» и проверяет отказ: причина на экране без прокрутки, окно открыто, в базе всё по-старому. */
async function expectVisibleRefusal(admin: Page, form: Locator, ev: Ev, reason: RegExp) {
  const before = await rowOf(ev.id);
  const save = form.getByRole('button', { name: SAVE });
  await save.click();
  await expect(save).toBeEnabled({ timeout: 25_000 });
  await expect(form).toBeVisible();
  expect(await rowOf(ev.id), 'отказ не должен менять запись в базе').toEqual(before);
  // Сам текст ошибки: не подпись поля и не блок, в котором подпись и ошибка случайно оказались вместе.
  const message = form.getByText(reason).and(form.page().locator(':not(label):not(:has(input, textarea, button, label))')).first();
  await expect(message, 'причина отказа есть на странице').toBeVisible();
  await expect(message, 'причину видно без прокрутки, рядом с нажатой кнопкой').toBeInViewport({ timeout: 2_000 });
}

test.describe('Отказ виден человеку: каждое поле', () => {
  for (const publish of [true, false]) {
    test(`Окончание: задача мероприятия выходит за новые даты (${publish ? 'опубликовано' : 'черновик'})`, BUG, async ({ browser }) => {
      const { organizer, admin, ev } = await prepared(browser, { publish, endsInHours: 24 * 15 });
      await addTask(organizer, ev.id, 'поспать', 24 * 20);
      const form = await openForm(admin, ev);
      const typed = localInput(hoursFromNow(48));
      await field(form, 'endsAt').fill(typed);
      await expectVisibleRefusal(admin, form, ev, /«поспать»/);
      await expect(field(form, 'endsAt')).toHaveValue(typed);
    });
  }

  test('Окончание: у нескольких задач длинные названия, сайт всё равно называет причину', BUG, async ({ browser }) => {
    const { organizer, admin, ev } = await prepared(browser, { endsInHours: 24 * 15 });
    for (const n of [1, 2, 3, 4]) await addTask(organizer, ev.id, `Встретить гостей и проводить их к месту сбора, группа ${n}`, 24 * 20);
    const form = await openForm(admin, ev);
    await field(form, 'endsAt').fill(localInput(hoursFromNow(48)));
    await expectVisibleRefusal(admin, form, ev, /«Встретить гостей/);
  });

  test('Окончание: в названии задачи есть знак «<», сайт всё равно называет причину', BUG, async ({ browser }) => {
    const { organizer, admin, ev } = await prepared(browser, { endsInHours: 24 * 15 });
    await addTask(organizer, ev.id, 'Встреча <3 участников', 24 * 20);
    const form = await openForm(admin, ev);
    await field(form, 'endsAt').fill(localInput(hoursFromNow(48)));
    await expectVisibleRefusal(admin, form, ev, /Встреча <3 участников/);
  });

  type Case = { name: string; opts?: EventOpts; fill: (form: Locator) => Promise<void>; reason: RegExp };
  const put = (name: string, value: string | (() => string)) => (form: Locator) => field(form, name).fill(typeof value === 'string' ? value : value());
  const CASES: Case[] = [
    { name: 'Окончание: уже прошло, мероприятие опубликовано', opts: { startsInHours: -48, endsInHours: 24 }, fill: put('endsAt', () => localInput(hoursFromNow(-1))), reason: /должна быть в будущем/ },
    { name: 'Окончание: раньше начала', fill: put('endsAt', () => localInput(hoursFromNow(1))), reason: /позже даты начала/ },
    { name: 'Начало: позже окончания', fill: put('startsAt', () => localInput(hoursFromNow(100))), reason: /позже даты начала/ },
    { name: 'Название: одни пробелы', fill: put('title', '   '), reason: /Укажите название/ },
    { name: 'Название: 201 символ', fill: put('title', 'я'.repeat(201)), reason: /назван[а-я]*.*200|200.*назван/i },
    { name: 'Описание: одни пробелы', fill: put('description', '   '), reason: /Укажите описание/ },
    { name: 'Описание: 4001 символ', fill: put('description', 'я'.repeat(4001)), reason: /описан[а-я]*.*4000|4000.*описан/i },
    { name: 'Место: одни пробелы', fill: put('location', '   '), reason: /Укажите место/ },
    { name: 'Место: 501 символ', fill: put('location', 'я'.repeat(501)), reason: /мест[а-я]*.*500|500.*мест/i },
    { name: 'Макс. участников: число больше, чем помещается в базу', fill: put('maxParticipants', '99999999999'), reason: /(участник|мест|лимит).*(больш|не более|велик)|(больш|не более|велик).*(участник|мест|лимит)/i },
    {
      name: 'Время публикации черновика: в прошлом', opts: { publish: false },
      fill: async form => {
        await form.getByLabel('Запланировать публикацию').check();
        await form.getByLabel('Время публикации').evaluate(el => el.removeAttribute('min'));
        await form.getByLabel('Время публикации').fill(localInput(hoursFromNow(-2)));
      },
      reason: /Время публикации должно быть в будущем/,
    },
  ];
  for (const c of CASES) {
    test(c.name, BUG, async ({ browser }) => {
      const { admin, ev } = await prepared(browser, c.opts);
      const form = await openForm(admin, ev);
      await c.fill(form);
      await expectVisibleRefusal(admin, form, ev, c.reason);
    });
  }

  test('Макс. участников: меньше, чем уже одобрено', BUG, async ({ browser }) => {
    const { organizer, admin, ev } = await prepared(browser, { max: 5 });
    const volunteer = await pageAs(browser, 'volunteer');
    await applyAndApprove(organizer, volunteer, USERS.volunteer, ev.id);
    await query('UPDATE events SET approved_participants_count = 3 WHERE id = UUID_TO_BIN(?)', [ev.id]);
    const form = await openForm(admin, ev);
    await field(form, 'maxParticipants').fill('2');
    await expectVisibleRefusal(admin, form, ev, /меньше, чем уже одобрено/);
  });

  test('Мероприятие тем временем изменил другой человек (409)', BUG, async ({ browser }) => {
    const { organizer, admin, ev } = await prepared(browser);
    const form = await openForm(admin, ev);
    const other = eventBody({ title: ev.title });
    expect((await apiFrom(organizer, 'PUT', `/api/events/${ev.id}`, { ...other, location: 'Бендеры' })).status).toBe(200);
    await field(form, 'location').fill('Рыбница');
    await expectVisibleRefusal(admin, form, ev, /изменил кто-то другой/);
  });

  test('Теги: одиннадцатый тег не пропадает молча', BUG, async ({ browser }) => {
    const { admin, ev } = await prepared(browser);
    const form = await openForm(admin, ev);
    const input = form.getByLabel('Новый тег');
    for (let n = 1; n <= 11; n++) { await input.fill(`тег${n}`); await input.press('Enter'); }
    await expect(form.getByText('тег10', { exact: true })).toBeVisible();
    await expect(input, 'непринятый тег остаётся в поле').toHaveValue('тег11');
    await expectVisibleRefusal(admin, form, ev, /тег11.*не больше 10/);
  });

  test('Макс. участников: «1e3» это 1000 мест, а не 1', BUG, async ({ browser }) => {
    const { admin, ev } = await prepared(browser);
    const form = await openForm(admin, ev);
    await field(form, 'maxParticipants').pressSequentially('1e3');
    await form.getByRole('button', { name: SAVE }).click();
    await expect.poll(async () => (await rowOf(ev.id)).max_participants, { timeout: 5_000 }).toBe(1000);
  });
});

test.describe('Сбой при сохранении виден человеку', () => {
  const answer = (status: number, error: string, code: string) => (r: Route) =>
    r.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error, code, traceId: 'e2e-fault-injection' }) });
  const FAULTS: { name: string; apply: (r: Route) => Promise<void>; reason: RegExp }[] = [
    { name: '500', apply: answer(500, 'Внутренняя ошибка сервера.', 'InternalServerError'), reason: /На сервере сбой/ },
    { name: '403', apply: answer(403, 'Недостаточно прав для этого действия.', 'Forbidden'), reason: /нет прав/ },
    // После таймаута исход неизвестен: сайт просит проверить, а не пишет «не удалось».
    { name: 'таймаут', apply: r => r.abort('timedout'), reason: /не дождались ответа/ },
    { name: 'обрыв связи', apply: r => r.abort('connectionreset'), reason: /Не удалось связаться с сервером/ },
  ];
  for (const f of FAULTS) {
    test(`Сохранение: ${f.name}`, BUG, async ({ browser }) => {
      const { admin, ev } = await prepared(browser);
      const form = await openForm(admin, ev);
      await admin.route(`**/api/events/${ev.id}`, r => r.request().method() === 'PUT' ? f.apply(r) : r.continue());
      await field(form, 'location').fill('Рыбница');
      await expectVisibleRefusal(admin, form, ev, f.reason);
      await expect(field(form, 'location')).toHaveValue('Рыбница');
    });
  }
});

test.describe('Сохранение проходит', () => {
  /** Сохраняет: окно закрылось, человек видит подтверждение. */
  async function save(admin: Page, form: Locator) {
    const done = waitForApi(admin, 'PUT', /^\/api\/events\/[^/]+$/);
    await form.getByRole('button', { name: SAVE }).click();
    expect((await done).status()).toBe(200);
    await expect(form).toBeHidden();
    await expect(admin.getByText('Мероприятие обновлено')).toBeVisible();
  }

  test('Каждое поле опубликованного мероприятия доходит до базы и видно при повторном открытии', async ({ browser }) => {
    const { admin, ev } = await prepared(browser, { max: 5 });
    const form = await openForm(admin, ev);
    const title = `${ev.title} ${runId()}`;
    const starts = localInput(hoursFromNow(30)), ends = localInput(hoursFromNow(40));
    await field(form, 'title').fill(title);
    await field(form, 'description').fill('Новое описание');
    await field(form, 'location').fill('Бендеры');
    await field(form, 'startsAt').fill(starts);
    await field(form, 'endsAt').fill(ends);
    await field(form, 'maxParticipants').fill('');
    await form.getByLabel('Новый тег').fill('берег');
    await form.getByLabel(/Категория/).click();
    await form.page().getByRole('option', { name: 'События' }).click();
    await save(admin, form);

    const row = await rowOf(ev.id);
    expect(row).toMatchObject({ title, description: 'Новое описание', location: 'Бендеры', max_participants: null, category: 'Events' });
    expect(row.tags).toEqual(['берег']);
    expect([localInput(row.starts_at), localInput(row.ends_at)]).toEqual([starts, ends]);

    const again = await openForm(admin, { ...ev, title });
    await expect(field(again, 'endsAt')).toHaveValue(ends);
    await expect(field(again, 'location')).toHaveValue('Бендеры');
  });

  test('Границы: название 200, описание 4000, место 500 символов, 1 участник', async ({ browser }) => {
    const { admin, ev } = await prepared(browser);
    const form = await openForm(admin, ev);
    await field(form, 'title').fill('я'.repeat(200));
    await field(form, 'description').fill('я'.repeat(4000));
    await field(form, 'location').fill('я'.repeat(500));
    await field(form, 'maxParticipants').fill('1');
    await save(admin, form);
    expect(await rowOf(ev.id)).toMatchObject({ title: 'я'.repeat(200), description: 'я'.repeat(4000), location: 'я'.repeat(500), max_participants: 1 });
  });

  test('Окончание идущего мероприятия можно приблизить, если оно в будущем и задача укладывается в 7 дней', async ({ browser }) => {
    const { organizer, admin, ev } = await prepared(browser, { startsInHours: -48, endsInHours: 24 * 5 });
    await addTask(organizer, ev.id, 'убрать площадку', 24 * 7);
    const form = await openForm(admin, ev);
    const ends = localInput(hoursFromNow(2));
    await field(form, 'endsAt').fill(ends);
    await save(admin, form);
    expect(localInput((await rowOf(ev.id)).ends_at)).toBe(ends);
  });

  test('Черновик: окончание в прошлом сохраняется', async ({ browser }) => {
    const { admin, ev } = await prepared(browser, { publish: false, startsInHours: -48, endsInHours: 24 });
    const form = await openForm(admin, ev);
    const ends = localInput(hoursFromNow(-1));
    await field(form, 'endsAt').fill(ends);
    await save(admin, form);
    expect(localInput((await rowOf(ev.id)).ends_at)).toBe(ends);
  });

  test('Двойной клик по «Сохранить» отправляет одно сохранение', async ({ browser }) => {
    const { admin, ev } = await prepared(browser);
    const form = await openForm(admin, ev);
    let puts = 0;
    await admin.route(`**/api/events/${ev.id}`, async r => {
      if (r.request().method() === 'PUT') { puts++; await new Promise(done => setTimeout(done, 700)); }
      await r.continue();
    });
    await field(form, 'location').fill('Слободзея');
    await form.getByRole('button', { name: SAVE }).dblclick();
    await expect(form).toBeHidden();
    expect(puts).toBe(1);
    expect((await rowOf(ev.id)).location).toBe('Слободзея');
    const audit = await query<{ n: number }>("SELECT COUNT(*) AS n FROM audit_logs WHERE details LIKE ?", [`Изменено мероприятие «${ev.title}»%`]);
    expect(Number(audit[0].n)).toBe(1);
  });
});
