import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Modal } from './Modal';

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Подать заявку</button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Заявка"><p>Форма</p></Modal>
    </>
  );
}

const dialog = () => screen.queryByRole('dialog', { name: 'Заявка' });
/** Нажатие на фон; detail — номер клика в серии, как его сообщает браузер. */
const pressBackdrop = (detail = 1) => {
  const backdrop = dialog()!.parentElement as HTMLElement;
  fireEvent.mouseDown(backdrop, { detail });
  fireEvent.mouseUp(backdrop, { detail });
  fireEvent.click(backdrop, { detail });
};

describe('Modal: нажатие на фон', () => {
  let now = 0;
  const open = () => {
    now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'Подать заявку' }), { detail: 1 });
  };
  afterEach(() => { vi.restoreAllMocks(); });

  it('второй клик двойного щелчка по кнопке не закрывает открывшееся окно', () => {
    open();
    now += 120;
    pressBackdrop(2);
    expect(dialog()).not.toBeNull();
  });

  it('то же, если браузер начал счёт кликов заново', () => {
    open();
    now += 120;
    pressBackdrop(1);
    expect(dialog()).not.toBeNull();
  });

  it('то же при медленном двойном щелчке', () => {
    open();
    now += 800;
    pressBackdrop(2);
    expect(dialog()).not.toBeNull();
  });

  it('обычное нажатие мимо окна закрывает его, в том числе после двойного щелчка', () => {
    open();
    now += 120;
    pressBackdrop(2);
    now += 1000;
    pressBackdrop(1);
    expect(dialog()).toBeNull();
  });
});
