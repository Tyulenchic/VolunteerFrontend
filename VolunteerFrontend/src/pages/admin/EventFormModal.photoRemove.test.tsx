import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NotificationProvider } from '../../context/NotificationContext';
import { eventsApi } from '../../api/events';
import { organizationsApi } from '../../api/organizations';
import { PhotoField, type PhotoSelection } from '../../components/PhotoField';
import { resetEventCategories } from '../../utils/eventCategories';
import { EventFormModal } from './EventFormModal';

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isAdmin: true }) }));

const event = (status: string) => ({
  id: 'e1', title: 'Уборка', description: 'Приходите', location: 'Парк', category: 'Ecological', tags: [],
  startsAt: '2031-01-15T08:00:00Z', endsAt: '2031-01-15T12:00:00Z', status, imageUrl: '/photo.jpg',
});

const openForm = async (status: string) => {
  vi.spyOn(eventsApi, 'getById').mockResolvedValue(event(status) as never);
  render(<NotificationProvider><EventFormModal isOpen onClose={() => {}} onSuccess={() => {}} event={event(status) as never} /></NotificationProvider>);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Заменить фото' })).toBeTruthy());
};
const remove = () => screen.queryByRole('button', { name: 'Убрать' });

beforeEach(() => {
  resetEventCategories([{ value: 'Ecological', label: 'Экологическое', builtIn: true }]);
  vi.spyOn(organizationsApi, 'list').mockResolvedValue({ items: [], totalCount: 0, skip: 0, take: 100 } as never);
});
afterEach(() => { vi.restoreAllMocks(); });

// EventService::deleteImage в API отказывает для Published и Completed.
describe('«Убрать» у фото мероприятия', () => {
  it('у черновика есть', async () => {
    await openForm('Draft');
    expect(remove()).not.toBeNull();
  });

  it.each(['Published', 'Completed'])('%s: нет, потому что сервер откажет', async (status) => {
    await openForm(status);
    expect(remove()).toBeNull();
  });

  it('у опубликованного объясняет, почему кнопки нет', async () => {
    await openForm('Published');
    expect(screen.getByText(/фото можно заменить, но не убрать/)).toBeTruthy();
  });

  it('только что выбранный файл можно отменить, сохранённое фото при этом не удаляется', () => {
    const onChange = vi.fn();
    const picked: PhotoSelection = { file: new File(['x'], 'new.jpg'), crop: null, previewSrc: 'data:image/png;base64,AA==' };
    render(<PhotoField purpose="event" selection={picked} onChange={onChange} existingUrl="/photo.jpg" removable={false} />);
    fireEvent.click(remove()!);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
  });
});
