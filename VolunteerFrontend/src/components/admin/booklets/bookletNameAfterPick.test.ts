import { describe, expect, it } from 'vitest';
import { bookletNameAfterPick } from './CreateBookletModal';

const ivan = { lastName: 'Иванов', firstName: 'Иван', middleName: 'Петрович', birthYear: 1990 };
const anna = { lastName: 'Смирнова', firstName: 'Анна', middleName: null, birthYear: 2001 };
const empty = { lastName: '', firstName: '', middleName: '', birthYear: '' };

describe('ФИО при выдаче книжки после «Сменить аккаунт»', () => {
  it('после смены аккаунта на другого ФИО нового человека, а не прежнего', () => {
    const afterClear = bookletNameAfterPick(ivan, null, { lastName: 'Иванов', firstName: 'Иван', middleName: 'Петрович', birthYear: '1990' });
    expect(afterClear).toEqual({ lastName: '', firstName: '', middleName: '', birthYear: '' });
    expect(bookletNameAfterPick(null, anna, afterClear)).toEqual({ lastName: 'Смирнова', firstName: 'Анна', middleName: '', birthYear: '2001' });
  });

  it('аккаунт без отчества очищает отчество прежнего', () => {
    const current = { lastName: 'Иванов', firstName: 'Иван', middleName: 'Петрович', birthYear: '1990' };
    expect(bookletNameAfterPick(ivan, anna, current).middleName).toBe('');
  });

  it('вписанное по документу не заменяется данными профиля', () => {
    const typed = { lastName: 'Иванова', firstName: 'Ивана', middleName: '', birthYear: '1990' };
    const next = bookletNameAfterPick(null, anna, typed);
    expect(next.lastName).toBe('Иванова');
    expect(next.firstName).toBe('Ивана');
    expect(next.middleName).toBe('');
  });

  it('пустые поля заполняются из профиля', () => {
    expect(bookletNameAfterPick(null, ivan, empty)).toEqual({ lastName: 'Иванов', firstName: 'Иван', middleName: 'Петрович', birthYear: '1990' });
  });
});
