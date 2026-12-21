import { installSiteTimeZone } from '../utils/siteTime';

// Как в main.tsx: даты форматируются по Тирасполю, где бы ни шли тесты (PROC-9: CI в UTC).
installSiteTimeZone();
