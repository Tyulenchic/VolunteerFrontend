import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Modal } from '../components/Modal';
import { ConfirmProvider } from '../components/ui/ConfirmDialog';
import { useCloseGuard, useFormDirty } from './useCloseGuard';

function Form({ onClose, busy = false }: { onClose: () => void; busy?: boolean }) {
  const [text, setText] = useState('как было');
  const dirty = useFormDirty({ text });
  const close = useCloseGuard(() => dirty, onClose, busy);
  return (
    <Modal isOpen onClose={close} title="Форма">
      <input aria-label="Текст" value={text} onChange={e => setText(e.target.value)} />
      <button type="button" onClick={close}>Отмена</button>
    </Modal>
  );
}

const open = (busy = false) => {
  const onClose = vi.fn();
  render(<ConfirmProvider><Form onClose={onClose} busy={busy} /></ConfirmProvider>);
  // Сразу после открытия окно не закрывается нажатием на фон (Modal.test.tsx); здесь оно открыто давно.
  const later = performance.now() + 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => later);
  return onClose;
};
afterEach(() => { vi.restoreAllMocks(); });
const type = (value: string) => fireEvent.change(screen.getByLabelText('Текст'), { target: { value } });
const question = () => screen.queryByRole('dialog', { name: 'Закрыть без сохранения?' });

const WAYS: [string, () => void][] = [
  ['Esc', () => { fireEvent.keyDown(document, { key: 'Escape' }); }],
  ['крестик', () => { fireEvent.click(screen.getByRole('button', { name: 'Закрыть' })); }],
  ['нажатие мимо окна', () => { fireEvent.click(screen.getByRole('dialog', { name: 'Форма' }).parentElement as HTMLElement); }],
  ['«Отмена»', () => { fireEvent.click(screen.getByRole('button', { name: 'Отмена' })); }],
];

describe('useCloseGuard', () => {
  it.each(WAYS)('%s: нетронутая форма закрывается сразу', (_, act) => {
    const onClose = open();
    act();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(question()).toBeNull();
  });

  it.each(WAYS)('%s: при несохранённом тексте сначала спрашивает, отказ оставляет форму и текст', async (_, act) => {
    const onClose = open();
    type('новый текст');
    act();
    expect(question()).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' }); // Esc в вопросе означает «остаться»
    await waitFor(() => expect(question()).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Текст') as HTMLInputElement).value).toBe('новый текст');

    act(); // вопрос задаётся и во второй раз
    fireEvent.click(await screen.findByRole('button', { name: 'Закрыть без сохранения' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('выделение текста мышью с отпусканием за краем окна не закрывает его', () => {
    const onClose = open();
    const backdrop = screen.getByRole('dialog', { name: 'Форма' }).parentElement as HTMLElement;
    fireEvent.mouseDown(screen.getByLabelText('Текст'));
    fireEvent.mouseUp(backdrop);
    fireEvent.click(backdrop); // так браузер сообщает о выделении, начатом внутри окна
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('текст вернули к исходному: закрывается без вопроса', () => {
    const onClose = open();
    type('новый текст');
    type('как было');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('пока идёт сохранение, форма не закрывается и не спрашивает', () => {
    const onClose = open(true);
    type('новый текст');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(question()).toBeNull();
  });
});
