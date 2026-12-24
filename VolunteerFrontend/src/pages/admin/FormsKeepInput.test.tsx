import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError, type AxiosResponse } from 'axios';
import { adminApi } from '../../api/admin';
import { newsApi } from '../../api/news';
import { organizationsApi } from '../../api/organizations';
import { videoLinksApi } from '../../api/VideoLink';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog';
import { OrganizationForm } from '../../components/organizations/OrganizationForm';
import { NotificationProvider } from '../../context/NotificationContext';
import { AdminOrganizationsPage } from './AdminOrganizationsPage';
import { AdminVideoLinksPage } from './AdminVideoLinksPage';
import { NewsFormModal } from './NewsFormModal';

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isAdmin: true, user: { id: 'a1' } }) }));

const REFUSAL = 'Сервер отказал: такое название уже есть.';
const refusal = () => new AxiosError('400', 'ERR_BAD_REQUEST', undefined, undefined, { status: 400, data: { error: REFUSAL } } as AxiosResponse);

const show = (node: ReactNode) =>
  render(<MemoryRouter><NotificationProvider><ConfirmProvider>{node}</ConfirmProvider></NotificationProvider></MemoryRouter>);
const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const field = (selector: string) => document.querySelector(selector) as HTMLInputElement;
const esc = () => fireEvent.keyDown(document, { key: 'Escape' });
const question = () => screen.queryByRole('dialog', { name: 'Закрыть без сохранения?' });

/** Причина отказа стоит последней перед блоком с кнопкой сохранения. */
const expectNextToButton = async (button: string) => {
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe(REFUSAL);
  const save = screen.getByRole('button', { name: button });
  const between = [...document.querySelectorAll('input,textarea,select')]
    .filter(e => alert.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING && e.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(alert.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(between).toEqual([]);
};
/** Esc спрашивает, «Отмена» в вопросе оставляет текст, согласие закрывает форму. */
const expectGuarded = async (input: () => HTMLInputElement, text: string, closed: () => void) => {
  esc();
  const dialog = question();
  expect(dialog).not.toBeNull();
  fireEvent.click(within(dialog as HTMLElement).getByRole('button', { name: 'Отмена' }));
  await waitFor(() => expect(question()).toBeNull());
  expect(input().value).toBe(text);
  esc();
  fireEvent.click(await screen.findByRole('button', { name: 'Закрыть без сохранения' }));
  await waitFor(closed);
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(organizationsApi, 'customCategories').mockResolvedValue([]);
  vi.spyOn(organizationsApi, 'list').mockResolvedValue({ items: [], totalCount: 0, skip: 0, take: 100 } as never);
  vi.spyOn(organizationsApi, 'unassignedOrganizers').mockResolvedValue({ items: [], totalCount: 0, skip: 0, take: 50 } as never);
  vi.spyOn(videoLinksApi, 'getAll').mockResolvedValue({ items: [], totalCount: 0 } as never);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('Новость', () => {
  const listed = { id: 'n1', title: 'Субботник', createdBy: 'Анна', createdAt: '2026-12-01T10:00:00Z', status: 'Published' } as never;
  const openForm = (news: never | null) => {
    const onClose = vi.fn();
    show(<NewsFormModal isOpen onClose={onClose} onSuccess={() => {}} news={news} />);
    return onClose;
  };

  it('создание: отказ сервера виден у кнопки, введённое остаётся', async () => {
    vi.spyOn(adminApi, 'createNews').mockRejectedValue(refusal());
    const onClose = openForm(null);
    type(field('[name=title]'), 'Заголовок');
    type(field('[name=content]'), 'Текст');
    fireEvent.click(screen.getByRole('button', { name: 'Создать новость' }));
    await expectNextToButton('Создать новость');
    expect(field('[name=content]').value).toBe('Текст');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('создание: Esc спрашивает о несохранённом', async () => {
    const onClose = openForm(null);
    type(field('[name=content]'), 'Длинный текст');
    await expectGuarded(() => field('[name=content]'), 'Длинный текст', () => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('изменение: догруженные с сервера данные не считаются правкой, а правка считается', async () => {
    vi.spyOn(newsApi, 'getById').mockResolvedValue({ id: 'n1', title: 'Субботник', content: 'Было', summary: 'Кратко', category: 'Общее' } as never);
    const onClose = openForm(listed);
    await waitFor(() => expect(field('[name=content]').value).toBe('Было'));
    esc();
    expect(question()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    onClose.mockClear();
    type(field('[name=content]'), 'Стало');
    await expectGuarded(() => field('[name=content]'), 'Стало', () => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('после успешного сохранения закрывается без вопроса', async () => {
    vi.spyOn(adminApi, 'createNews').mockResolvedValue({} as never);
    const onClose = openForm(null);
    type(field('[name=title]'), 'Заголовок');
    type(field('[name=content]'), 'Текст');
    fireEvent.click(screen.getByRole('button', { name: 'Создать новость' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(question()).toBeNull();
  });
});

describe('Организация', () => {
  it('создание в админке: отказ у кнопки, Esc спрашивает', async () => {
    vi.spyOn(organizationsApi, 'create').mockRejectedValue(refusal());
    show(<AdminOrganizationsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Создать организацию' }));
    type(field('#org-name'), 'Штаб');
    type(field('#org-desc'), 'Описание');
    const dialog = screen.getByRole('dialog');
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(REFUSAL);
    expect(alert.nextElementSibling?.contains(within(dialog).getByRole('button', { name: 'Создать организацию' }))).toBe(true);
    await expectGuarded(() => field('#org-desc'), 'Описание', () => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('вписанное, но не добавленное направление не пропадает молча', async () => {
    const create = vi.spyOn(organizationsApi, 'create').mockRejectedValue(refusal());
    show(<OrganizationForm onSaved={() => {}} />);
    type(field('#org-name'), 'Штаб');
    type(field('#org-desc'), 'Описание');
    fireEvent.click(screen.getByRole('button', { name: 'Добавить своё направление' }));
    type(screen.getByLabelText('Название нового направления'), 'Поиск людей');
    fireEvent.submit(document.querySelector('form') as HTMLFormElement);
    expect((await screen.findByRole('alert')).textContent).toMatch(/«Поиск людей» не добавлено/);
    expect(create).not.toHaveBeenCalled();
  });

  it('карточка в кабинете организатора: отказ у кнопки', async () => {
    vi.spyOn(organizationsApi, 'update').mockRejectedValue(refusal());
    show(<OrganizationForm onSaved={() => {}} initial={{ id: 'o1', name: 'Штаб', description: 'Описание', level: 'School', categories: [], customCategories: [], movements: [] } as never} />);
    fireEvent.submit(document.querySelector('form') as HTMLFormElement);
    await expectNextToButton('Сохранить изменения');
  });
});

describe.each([['админка', undefined], ['кабинет организатора', [{ id: 'o1', name: 'Штаб' }]]])('Видео, %s', (_, organizations) => {
  it('отказ у кнопки, Esc спрашивает', async () => {
    vi.spyOn(videoLinksApi, 'create').mockRejectedValue(refusal());
    show(<AdminVideoLinksPage organizations={organizations as never} />);
    fireEvent.click(screen.getByRole('button', { name: 'Добавить видео' }));
    type(field('[role=dialog] input[type=url]'), 'https://vk.com/video1');
    type(field('[role=dialog] input[maxlength="200"]'), 'Отчёт');
    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));
    await expectNextToButton('Добавить');
    await expectGuarded(() => field('[role=dialog] input[maxlength="200"]'), 'Отчёт', () => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
