import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { installSiteTimeZone } from '../utils/siteTime';

// Как в main.tsx: даты форматируются по Тирасполю, где бы ни шли тесты (PROC-9: CI в UTC).
installSiteTimeZone();

// Без globals Testing Library не размонтирует компоненты сама. Последний тест файла оставался смонтированным:
// его таймеры и запросы (проверка сессии AuthContext, отложенные ответы FakeServer) срабатывали уже после того,
// как Vitest убирал jsdom, и падали с «ReferenceError: window is not defined» (деплой 23.11).
afterEach(() => { cleanup(); });
