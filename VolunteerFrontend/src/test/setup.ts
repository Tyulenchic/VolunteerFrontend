import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Без globals Testing Library не размонтирует компоненты сама. Последний тест файла оставался смонтированным:
// его таймеры и запросы (проверка сессии AuthContext, отложенные ответы FakeServer) срабатывали уже после того,
// как Vitest убирал jsdom, и падали с «ReferenceError: window is not defined» (деплой 23.11).
afterEach(() => { cleanup(); });
