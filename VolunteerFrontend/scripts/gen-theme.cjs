// Generates src/theme.css: CSS variables (r g b channels) for every themable Tailwind colour.
const c = require('tailwindcss/colors');
const ch = (h) => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
const mix = (a, b, t) => { const A = ch(a), B = ch(b); return '#' + A.map((v, i) => Math.round(v * t + B[i] * (1 - t)).toString(16).padStart(2, '0')).join(''); };
const v = (h) => ch(h).join(' ');
const CHROMA = ['red','orange','amber','yellow','lime','green','emerald','teal','cyan','sky','blue','indigo','violet','purple','fuchsia','pink','rose'];
const SH = ['50','100','200','300','400','500','600','700','800','900','950'];
const DARK_BG = '#0E1726';
// тёмная тема: светлые подложки (50–200) становятся тёмными тонированными, тёмный текст (700–950) — светлым,
// середина (400–600: заливки кнопок, иконки) почти не меняется.
const flip = (p) => ({
  50: mix(p[900], DARK_BG, .28), 100: mix(p[900], DARK_BG, .45), 200: mix(p[800], DARK_BG, .7), 300: p[700], 400: p[500],
  500: p[400], 600: p[500], 700: p[300], 800: p[200], 900: p[100], 950: p[50],
});

const siteLight = { gray: { 50:'#F1F6FD',100:'#E8EEF8',200:'#E2E8F2',300:'#CBD5E4',400:'#76839A',500:'#5E6A82',600:'#4A5873',700:'#2F3C57',800:'#1B2A44',900:'#0B2038' },
  primary: '#2563EB', 'primary-dark': '#1D4ED8', secondary: '#1e40af', accent: '#f59e0b' };
const siteDark = { gray: { 50:'#0E1726',100:'#172235',200:'#223049',300:'#33425F',400:'#6E7D99',500:'#97A3BA',600:'#B0BACD',700:'#CBD4E3',800:'#DFE5EF',900:'#EEF3FA' },
  primary: '#3B82F6', 'primary-dark': '#2563EB', secondary: '#93B4F5', accent: '#f5a524' };

const adminDark = {
  brand: { 50:'#0B1230',100:'#121A44',200:'#2A2F7A',300:'#4A62C4',400:'#5A9AD8',500:'#65ADE8',600:'#494CD1',700:'#8CC3EE',800:'#2D3290',900:'#0A0E26',950:'#020611' },
  canvas: '#020611', surface: { DEFAULT:'#0A1020', 2:'#101828', 3:'#172033' }, line: { DEFAULT:'#1E2740', strong:'#2C3756' }, ctrl: '#667391',
  ink: { 900:'#F4FEFF', 700:'#CBD5E6', 500:'#A3AFC6', 400:'#8C98B0', 300:'#66728C' },
  success: { 50:'#10241a',100:'#143323',200:'#1f5a3a',600:'#00801C',700:'#6fd09a',800:'#006B17' },
  warning: { 50:'#2a2110',100:'#3a2d12',200:'#6b501a',600:'#d9962a',700:'#f0bf68' },
  danger:  { 50:'#2a1416',100:'#3a1b1e',200:'#6b2b30',500:'#C53A3A',600:'#d94b4b',700:'#f08585',800:'#A82F2F' },
  info:    { 50:'#0A1A2C',100:'#0E2540',200:'#1F4A73',600:'#65ADE8',700:'#9CCBF2' },
};
const adminLight = {
  brand: { 50:'#EAF1FE',100:'#DCE7FD',200:'#BCD5FB',300:'#8DB1F5',400:'#4F86EE',500:'#2563EB',600:'#2563EB',700:'#1D4ED8',800:'#1E40AF',900:'#DCE7FD',950:'#F1F6FD' },
  canvas: '#EEF2F8', surface: { DEFAULT:'#FFFFFF', 2:'#F5F7FB', 3:'#EAEFF6' }, line: { DEFAULT:'#E1E7F0', strong:'#C9D3E1' }, ctrl: '#7C889E',
  ink: { 900:'#0B2038', 700:'#2F3C57', 500:'#4A5873', 400:'#5E6A82', 300:'#8E99AE' },
  success: { 50:'#E8F6EC',100:'#D2EEDB',200:'#A5D9B4',600:'#00801C',700:'#0A6B21',800:'#006B17' },
  warning: { 50:'#FDF5E2',100:'#FBEAC2',200:'#EFCB7E',600:'#B7791F',700:'#8A5A0B' },
  danger:  { 50:'#FDEDED',100:'#FAD8D9',200:'#F1B0B2',500:'#C53A3A',600:'#C93A3A',700:'#A42A2A',800:'#A82F2F' },
  info:    { 50:'#EAF3FD',100:'#D6E8FB',200:'#A9CDF4',600:'#1F6FC5',700:'#17599F' },
};

const emit = (prefix, obj, out) => { for (const [k, val] of Object.entries(obj)) {
  const name = k === 'DEFAULT' ? prefix : (prefix ? `${prefix}-${k}` : k);
  if (typeof val === 'string') out.push(`  --c-${name}: ${v(val)};`); else emit(name, val, out); } return out; };

const chromaLight = Object.fromEntries(CHROMA.map(n => [n, Object.fromEntries(SH.map(s => [s, c[n][s]]))]));
const chromaDark = Object.fromEntries(CHROMA.map(n => [n, flip(c[n])]));

const block = (sel, objs, extra = []) => `${sel} {\n${objs.flatMap(o => emit('', o, [])).concat(extra).join('\n')}\n}\n`;

const siteLightVars = ['  --vol-bg: #F1F6FD;','  --vol-surface: #FFFFFF;','  --vol-fg: #0B2038;','  --vol-head: #0B2038;',
  '  --vol-muted: rgb(var(--c-gray-600));','  --vol-faint: rgb(var(--c-gray-500));','  --vol-line: rgb(var(--c-gray-200));','  --vol-rule: rgb(var(--c-gray-300));','  --vol-ctrl: rgb(var(--c-gray-400));',
  '  --vol-accent: #2563EB;','  --vol-accent-fg: #FFFFFF;','  --vol-accent-soft: color-mix(in srgb, #2563EB 10%, #FFFFFF);',
  '  --vol-green: #00801C;','  --vol-green-soft: color-mix(in srgb, #00801C 10%, #FFFFFF);','  --vol-warn: color-mix(in srgb, #F34045 72%, black);',
  '  --vol-decor: #BCD5FB;','  --vol-glass: rgba(255, 255, 255, .94);','  --vol-scheme: light;'];
const siteDarkVars = ['  --vol-bg: #0B1220;','  --vol-surface: #131C2D;','  --vol-fg: #E4EAF4;','  --vol-head: #F1F5FB;',
  '  --vol-muted: rgb(var(--c-gray-600));','  --vol-faint: rgb(var(--c-gray-500));','  --vol-line: rgb(var(--c-gray-200));','  --vol-rule: rgb(var(--c-gray-300));','  --vol-ctrl: rgb(var(--c-gray-400));',
  '  --vol-accent: #3B82F6;','  --vol-accent-fg: #FFFFFF;','  --vol-accent-soft: color-mix(in srgb, #3B82F6 18%, #131C2D);',
  '  --vol-green: #4ADE80;','  --vol-green-soft: color-mix(in srgb, #22C55E 16%, #131C2D);','  --vol-warn: #FF8A8D;',
  '  --vol-decor: #2B4C82;','  --vol-glass: rgba(15, 23, 38, .9);','  --vol-scheme: dark;'];

let css = `/* Сгенерировано scripts/gen-theme.cjs — не править вручную, менять значения в скрипте.
   Цвета хранятся как каналы «r g b», чтобы работали модификаторы прозрачности Tailwind (bg-gray-100/50).
   Тема сайта: html[data-theme="light" | "dark"]. Тема админки и кабинета организатора: html[data-admin-theme],
   применяется только внутри .admin-shell / .admin-modal и не зависит от темы сайта. */
`;
css += block(':root', [siteLight, chromaLight, adminDark], siteLightVars);
css += block(':root[data-theme="dark"]', [siteDark, chromaDark], siteDarkVars);
css += block(':root[data-admin-theme="light"] :is(.admin-shell, .admin-modal)', [siteLight, chromaLight, adminLight], [...siteLightVars, '  --admin-scheme: light;']);
css += block(':root[data-admin-theme="dark"] :is(.admin-shell, .admin-modal)', [siteDark, chromaDark, adminDark], [...siteDarkVars, '  --admin-scheme: dark;']);
require('fs').writeFileSync(require('path').join(__dirname, '../src/theme.css'), css.replace(/\n/g, '\r\n'));
console.log('src/theme.css updated');
