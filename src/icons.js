// Bonestomp icon set: glossy candy "toy" icons for the skill tree, HUD, banners and power-up bubbles.
import { I3D } from './icons3d.js';
// Every icon is a self-contained inline SVG string (viewBox 0 0 64 64): saturated gradient fills,
// a thick dark-navy outline, a glossy highlight top-left, a deeper shade bottom-right and a soft
// offset drop shadow (an alpha mask of the icon itself, no filters).
//
// Gradient/mask ids: every read of an icon (IC.ICONS.sock, Object.entries(IC.ICONS), ...) returns the
// string with FRESH ids, so the same icon can sit on the page many times (also inside hidden panels)
// without one copy stealing or breaking another copy's gradients.

const NV = '#141a3a'; // outline
const PAL = {
  red: ['#ffb0b0', '#ff3d55', '#a80c36'], orange: ['#ffd88a', '#ff8a1a', '#c2410a'],
  yellow: ['#fff7a8', '#ffd21f', '#d97c00'], gold: ['#fffbc2', '#ffc61a', '#c96200'],
  lime: ['#ecffa0', '#93e62e', '#2f8c10'], green: ['#a6ffc8', '#1fd46e', '#05784a'],
  mint: ['#d2fff4', '#3ef0c6', '#079a88'], cyan: ['#c2faff', '#22cdf0', '#0a6cb8'],
  blue: ['#b0d8ff', '#3d8bff', '#1a3cb8'], ice: ['#ffffff', '#a8ecff', '#3a96e0'],
  purple: ['#efc4ff', '#a84dff', '#5414b8'], violet: ['#d4c8ff', '#7a5cff', '#3018a8'],
  pink: ['#ffd0ec', '#ff4fae', '#b30f70'], skin: ['#ffe6da', '#ff9f8a', '#d9465a'],
  bone: ['#ffffff', '#e4ebfb', '#8e9dd0'], steel: ['#ffffff', '#b4c4ea', '#5464a0'],
  dark: ['#8996e6', '#3a4594', '#141a52'], wood: ['#ffc88a', '#f27a2a', '#a1360f'],
  dirt: ['#ffb07a', '#e2582e', '#7a1838'], lava: ['#fff27a', '#ff6a1a', '#cc1430'],
  white: ['#ffffff', '#f0f5ff', '#aabbe8'], night: ['#a0aaff', '#4a52e0', '#1c1f78'],
  rose: ['#ffc2cc', '#ff5a7a', '#c0164a'], stone: ['#e8ecff', '#a2acd8', '#4e5894'],
};
const f1 = n => +(+n).toFixed(2);

// ---- builder state (one icon at a time) ----
let DEF = '', CNT = 0, MC = {};
const nid = () => '@' + (CNT++).toString(36);
// palette name -> gradient url ('r' radial gloss ball, 'v' vertical, 'd' diagonal); raw colours pass through
function M(c, t = 'r') {
  if (!PAL[c]) return c;
  const k = c + t;
  if (MC[k]) return MC[k];
  const [a, b, d] = PAL[c], i = nid();
  const st = `<stop offset="0" stop-color="${a}"/><stop offset="${t === 'r' ? 0.45 : 0.5}" stop-color="${b}"/><stop offset="1" stop-color="${d}"/>`;
  DEF += t === 'r' ? `<radialGradient id="${i}" cx=".38" cy=".32" r=".75" fx=".3" fy=".22">${st}</radialGradient>`
    : `<linearGradient id="${i}" x1="${t === 'd' ? 0.15 : 0}" y1="0" x2="${t === 'd' ? 0.85 : 0}" y2="1">${st}</linearGradient>`;
  return (MC[k] = `url(#${i})`);
}
const att = o => (o.sw != null ? ` stroke-width="${o.sw}"` : '') + (o.ns ? ' stroke="none"' : '') + (o.st ? ` stroke="${o.st}"` : '') + (o.op != null ? ` opacity="${o.op}"` : '') + (o.x || '');
// gloss highlight
const hl = (x, y, rx, ry, a = -35, op = 0.85) => `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(rx)}" ry="${f1(ry)}"${a ? ` transform="rotate(${a} ${f1(x)} ${f1(y)})"` : ''} fill="#fff" opacity="${op}" stroke="none"/>`;
const dot = (x, y, r = 1.8, c = NV) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" fill="${c}" stroke="none"/>`;
const gl = (x, y, rx, ry) => hl(x - rx * 0.36, y - ry * 0.45, rx * 0.4, ry * 0.2, rx === ry ? -40 : -25 * Math.min(1, rx / ry)) + dot(x - rx * 0.72, y - ry * 0.02, Math.min(rx, ry) * 0.08, '#fff');
const pa = (d, c, o = {}) => `<path d="${d}" fill="${M(c, o.t)}"${att(o)}/>`;
const ci = (x, y, r, c, o = {}) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" fill="${M(c, o.t)}"${att(o)}/>` + (o.g === 0 ? '' : gl(x, y, r, r));
const el = (x, y, rx, ry, c, o = {}) => `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="${M(c, o.t)}"${att(o)}/>` + (o.g === 0 ? '' : gl(x, y, rx, ry));
const rr = (x, y, w, h, r, c, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${M(c, o.t || 'v')}"${att(o)}/>`;
// stroke only
const ln = (d, w = 3.2, c = NV, o = '') => `<path d="${d}" fill="none"${w !== 3.2 ? ` stroke-width="${w}"` : ''}${c !== NV ? ` stroke="${c}"` : ''}${o}/>`;
// filled, no outline
const fl = (d, c = NV, op) => `<path d="${d}" fill="${M(c)}" stroke="none"${op != null ? ` opacity="${op}"` : ''}/>`;
// outlined coloured stroke: navy rim under a coloured line
const os2 = (d, w, c) => ln(d, w + 3.6) + ln(d, w, c);
// group transforms (keep the outline width when scaling)
const g = (t, b, sw) => `<g transform="${t}"${sw ? ` stroke-width="${f1(sw)}"` : ''}>${b}</g>`;
const at = (x, y, s, b, rot = 0, cx = 32, cy = 32) => g(`translate(${f1(x)} ${f1(y)})${rot ? ` rotate(${rot})` : ''} scale(${s}) translate(${-cx} ${-cy})`, b, s !== 1 ? 3.2 / s : 0);
const MIR = 'matrix(-1 0 0 1 64 0)';
// four-point sparkle
const sp = (x, y, r, c = '#fff') => {
  const k = r * 0.2;
  return `<path d="M${f1(x)} ${f1(y - r)}Q${f1(x + k)} ${f1(y - k)} ${f1(x + r)} ${f1(y)}Q${f1(x + k)} ${f1(y + k)} ${f1(x)} ${f1(y + r)}Q${f1(x - k)} ${f1(y + k)} ${f1(x - r)} ${f1(y)}Q${f1(x - k)} ${f1(y - k)} ${f1(x)} ${f1(y - r)}Z" fill="${c}" stroke-width="${f1(Math.min(2, 0.9 + r * 0.14))}"/>`;
};
// union of plain shapes: one shared navy outline, then the fills on top (no inner seams)
const U = (c, shapes, o = {}) => `<g fill="${NV}" stroke-width="${o.sw || 6.4}">${shapes}</g><g fill="${M(c, o.t)}" stroke="none">${shapes}</g>`;
const star = (x, y, R, r = R * 0.48, n = 5, rot = -90) => {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = (rot + i * 180 / n) * Math.PI / 180, q = i % 2 ? r : R;
    d += (i ? 'L' : 'M') + f1(x + Math.cos(a) * q) + ' ' + f1(y + Math.sin(a) * q);
  }
  return d + 'Z';
};
const rsq = (x, y, w, h, r) => `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;

// wrap: defs (gradients + body) -> drop shadow from the body's alpha -> body
function mk(fn) {
  DEF = ''; CNT = 0; MC = {};
  const body = fn();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round"><defs>${DEF}<g id="@b" stroke="${NV}" stroke-width="3.2">${body}</g><mask id="@m" mask-type="alpha"><use href="#@b"/></mask></defs><g transform="translate(1.2 2.4)" mask="url(#@m)"><rect x="-4" y="-4" width="72" height="72" fill="#0a0e30" opacity=".3"/></g><use href="#@b"/></svg>`;
}
// every read hands out unique ids
let SEQ = 0;
function live(defs) {
  const o = {};
  for (const [k, f] of Object.entries(defs)) {
    const tpl = mk(f);
    Object.defineProperty(o, k, { enumerable: true, get: () => tpl.replace(/@/g, 'bs' + (SEQ++).toString(36) + '_') });
  }
  return Object.freeze(o);
}

// ================= shared pieces (drawn in the 64 box, placed with at()) =================
const coin = (x, y, r = 8, c = 'gold') => ci(x, y, r, c, { sw: f1(Math.min(3.2, 1.4 + r * 0.22)) }) +
  `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r * 0.6)}" fill="none" stroke="#e08a00" stroke-width="${f1(r * 0.13)}" opacity=".7"/>` +
  `<path d="M${f1(x)} ${f1(y - r * 0.36)}V${f1(y + r * 0.36)}" stroke="#fff" stroke-width="${f1(r * 0.2)}" opacity=".9"/>` + hl(x - r * 0.4, y - r * 0.45, r * 0.32, r * 0.16, -40, 0.95);

// skull: spans x 12-52, y 7-57 (centre ~32,32)
const SK_HEAD = 'M12 29C12 15 21 7 32 7S52 15 52 29C52 35 49 39 45 41V46H19V41C15 39 12 35 12 29Z';
const skull = (o = {}) => {
  const c = o.c || 'bone';
  const dk = NV;
  let s = '';
  if (o.jaw !== false) s += pa('M20 43H44V50Q44 57 37 57H27Q20 57 20 50Z', c) + ln('M26.5 47V53M32 47V54M37.5 47V53', 2.6, dk);
  s += pa(SK_HEAD, c) + hl(22.5, 14.5, 7.5, 3.4, -28, 0.95) + dot(15.6, 24.5, 1.8, '#fff');
  const p = o.p || '#59f3ff';
  if (o.eye === 'angry') s += fl('M15.5 25L29.5 29Q30.5 38.5 23 38.5Q16 38.5 15.5 25Z', dk) + fl('M48.5 25L34.5 29Q33.5 38.5 41 38.5Q48 38.5 48.5 25Z', dk);
  else s += `<ellipse cx="23" cy="29.5" rx="6.6" ry="7.4" fill="${dk}" stroke="none"/><ellipse cx="41" cy="29.5" rx="6.6" ry="7.4" fill="${dk}" stroke="none"/>`;
  if (o.p !== 0) s += dot(24, 32, 2.6, p) + dot(40, 32, 2.6, p) + dot(23.2, 31.1, 0.9, '#fff') + dot(39.2, 31.1, 0.9, '#fff');
  s += fl('M32 35L28.8 40.6Q32 42.2 35.2 40.6Z', dk);
  if (o.crack) s += ln('M39 8.5L36 14L40 17.5L36.5 22.5', 2.4, dk);
  return s;
};
// cross bones behind a skull
const boneShapes = (l, k = 3.9, w = 2.9) => `<rect x="${-l / 2}" y="${-w}" width="${l}" height="${2 * w}"/><circle cx="${-l / 2}" cy="${-k * 0.8}" r="${k}"/><circle cx="${-l / 2}" cy="${k * 0.8}" r="${k}"/><circle cx="${l / 2}" cy="${-k * 0.8}" r="${k}"/><circle cx="${l / 2}" cy="${k * 0.8}" r="${k}"/>`;
const bone = (x, y, l, a, c = 'bone', k) => g(`translate(${x} ${y}) rotate(${a})`, U(c, boneShapes(l, k), { t: 'v' }) + hl(-l * 0.12, -1.3, l * 0.3, 0.9, 0, 0.85));
const CROWN = 'M11 27L8 9L20 17L32 4L44 17L56 9L53 27Z';
const crown = () => pa(CROWN, 'gold') + pa('M11 25H53V31H11Z', 'gold', { t: 'v' }) + ci(32, 18, 3.4, 'red', { sw: 2 }) + ci(20, 22, 2.4, 'cyan', { sw: 1.8, g: 0 }) + ci(44, 22, 2.4, 'cyan', { sw: 1.8, g: 0 }) + hl(17, 14, 3, 1.4, 35) + ci(32, 4, 2.6, 'gold', { sw: 2, g: 0 });

// foot seen from above, toes up (spans x 17-55, y 7-61)
const FOOT = 'M19 31C16 41 17 51 22 56.5C27 62 38 62 41.5 55.5C44.5 49.5 48.5 42 47.5 32C46.5 23 22 21.5 19 31Z';
const toe = (x, y, rx, ry) => el(x, y, rx, ry, 'skin', { g: 0 }) + `<ellipse cx="${f1(x - rx * 0.05)}" cy="${f1(y - ry * 0.3)}" rx="${f1(rx * 0.55)}" ry="${f1(ry * 0.45)}" fill="#fff" opacity=".75" stroke="none"/>`;
const foot = (spread = 0) => pa(FOOT, 'skin') + hl(26, 37, 3.4, 7, 10, 0.75) + ln('M25 51Q32 55 38 51', 2.2, '#d9465a', ' opacity=".5"') +
  [[23.5 - spread * 1.6, 19 - spread * 0.4, 7.2, 8.2], [34.5 - spread * 0.4, 13.8 - spread, 5.1, 5.5], [42.8 + spread * 0.6, 16 - spread * 0.6, 4.6, 4.9],
    [48.6 + spread * 1.4, 21.3 - spread * 0.1, 4, 4.2], [51.2 + spread * 2, 28 + spread * 0.6, 3.5, 3.6]].map(a => toe(...a)).join('');

const HEART = 'M32 56C18 46 8 37 8 24C8 15 14 9 22 9C27 9 30 12 32 15C34 12 37 9 42 9C50 9 56 15 56 24C56 37 46 46 32 56Z';
const heart = (c = 'red') => pa(HEART, c) + hl(18, 19, 5.5, 3, -50, 0.95) + dot(14.4, 26, 1.6, '#fff');
const CLOUD = 'M15 36Q6 36 6 28Q6 20 15 20Q17 9 29 9Q38 9 41 16Q45 13 51 15Q59 17 59 26Q59 36 50 36Z';
const FLAME = 'M32 61Q8 61 8 41Q8 28 17 17Q18 27 23 29Q21 14 34 3Q34 17 43 21Q45 12 51 9Q57 23 57 41Q57 61 32 61Z';
const FLAME_IN = 'M32 58Q18 58 18 46Q18 37 25 31Q26 38 30 39Q30 29 37 23Q37 32 43 36Q47 40 47 46Q47 58 32 58Z';
const flame = () => pa(FLAME, 'lava') + pa(FLAME_IN, 'yellow', { sw: 0, ns: 1 }) + hl(18, 38, 3, 7, 20, 0.7);
const flakeD = (x, y, r) => {
  let d = '';
  for (let i = 0; i < 6; i++) {
    const a = (i * 60 - 90) * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux;
    const px = x + ux * r * 0.5, py = y + uy * r * 0.5, qx = x + ux * r * 0.78, qy = y + uy * r * 0.78;
    d += `M${f1(x)} ${f1(y)}L${f1(x + ux * r)} ${f1(y + uy * r)}M${f1(qx + vx * r * 0.3)} ${f1(qy + vy * r * 0.3)}L${f1(px)} ${f1(py)}L${f1(qx - vx * r * 0.3)} ${f1(qy - vy * r * 0.3)}`;
  }
  return d;
};
const flake = (x, y, r, w = 4.4) => os2(flakeD(x, y, r), w, '#e6fbff') + ci(x, y, r * 0.22, 'ice', { sw: 2.4 });
// boots (side view, toe right)
const BOOT = 'M14 8H35L36 28Q37 32 43 33.5L51 35.5Q59 37.5 59 45V48H9V40Q12 33 12 24Z';
const SOLE = 'M7 46H61V51Q61 56 56 56H12Q7 56 7 51Z';
const boot = (c, sole = 'dark', extra = '') => pa(BOOT, c, { t: 'd' }) + extra + pa(SOLE, sole, { t: 'v' }) + hl(18, 20, 2.6, 8, 4, 0.8);
const laces = (c = '#fff') => os2('M22 17H33M22 23H34M23 29H36', 2.6, c);
// burst / starburst path
const burst = (x, y, R, r, n, rot = 0) => star(x, y, R, r, n, rot);
// mushroom-free ground mound
const mound = (c = 'dirt') => pa('M4 58Q6 44 20 42Q32 38 44 42Q58 44 60 58Z', c, { t: 'v' }) + hl(16, 46, 5, 1.6, -10, 0.5);
const grass = (x, y) => pa(`M${x - 5} ${y}Q${x - 6} ${y - 7} ${x - 3} ${y - 9}Q${x - 2} ${y - 4} ${x} ${y - 3}Q${x + 1} ${y - 9} ${x + 5} ${y - 10}Q${x + 4} ${y - 4} ${x + 6} ${y}Z`, 'lime', { sw: 2.2, t: 'v' });
const flower = (x, y, s) => at(x, y, s, U('pink', [0, 72, 144, 216, 288].map(a => `<circle cx="${f1(32 + 6 * Math.cos((a - 90) * Math.PI / 180))}" cy="${f1(32 + 6 * Math.sin((a - 90) * Math.PI / 180))}" r="5.2"/>`).join('')) + ci(32, 32, 3.8, 'yellow', { sw: 2.2, g: 0 }) + hl(27, 25, 2, 1, -30, 0.9));
const chest = (lid = 'wood') => pa('M8 34H56V54Q56 59 51 59H13Q8 59 8 54Z', 'wood', { t: 'v' }) + pa('M8 34Q8 13 32 13Q56 13 56 34Z', lid, { t: 'v' }) +
  os2('M19 15V34M45 15V34M19 34V59M45 34V59', 4.5, '#ffd21f') + ln('M8 34H56') + hl(18, 20, 6, 2, -20, 0.7);
const mimicFace = () => fl('M10 33H54V42H10Z') + pa('M11 33L15 39.5L19 33L23 39.5L27 33L31 39.5L35 33L39 39.5L43 33L47 39.5L51 33Z', '#fff', { sw: 1.8 }) +
  pa('M26 40Q26 35 32 35Q38 35 38 40V49Q38 55 32 55Q26 55 26 49Z', 'pink', { sw: 2.6 }) + ln('M32 38.5V47', 2, '#b30f70') +
  pa('M20 20L28 23.5Q28 28 24 28Q20 28 20 23.5Z', 'yellow', { sw: 2.2 }) + pa('M44 20L36 23.5Q36 28 40 28Q44 28 44 23.5Z', 'yellow', { sw: 2.2 }) + dot(24.5, 24.6, 1.7) + dot(39.5, 24.6, 1.7);
const mimic = () => chest() + mimicFace();
const bat = () => pa('M32 25Q24 14 6 18Q12 22 10 30Q16 28 19 33Q22 29 26 33Q28 30 32 30Q36 30 38 33Q42 29 45 33Q48 28 54 30Q52 22 58 18Q40 14 32 25Z', 'purple', { t: 'v' }) +
  el(32, 30, 9, 9.5, 'purple') + pa('M25 24L24 14L30 21ZM39 24L40 14L34 21Z', 'purple', { sw: 2.6 }) +
  `<ellipse cx="28.5" cy="29.5" rx="2.8" ry="3.2" fill="#fff" stroke-width="1.8"/><ellipse cx="35.5" cy="29.5" rx="2.8" ry="3.2" fill="#fff" stroke-width="1.8"/>` + dot(29, 30.2, 1.4) + dot(35, 30.2, 1.4) +
  pa('M29.5 35.5L30.8 38.5L32 35.8L33.2 38.5L34.5 35.5Z', '#fff', { sw: 1.4 });
const ghost = (o = {}) => pa('M14 30Q14 9 32 9Q50 9 50 30V54Q46 50 42.5 55Q39 50 35.5 55Q32 50 28.5 55Q25 50 21.5 55Q18 50 14 54Z', o.c || 'white', { t: 'd' }) + hl(22, 17, 5, 2.6, -35, 0.95) +
  (o.eyes === 0 ? '' : `<ellipse cx="25.5" cy="29" rx="3.6" ry="4.6" fill="${NV}" stroke="none"/><ellipse cx="38.5" cy="29" rx="3.6" ry="4.6" fill="${NV}" stroke="none"/>` + dot(24.4, 27.4, 1.3, '#fff') + dot(37.4, 27.4, 1.3, '#fff') +
    `<ellipse cx="32" cy="39" rx="3" ry="3.6" fill="${NV}" stroke="none"/>`) + ci(19, 36, 2.4, '#ff9fd0', { ns: 1, g: 0, op: 0.7 }) + ci(45, 36, 2.4, '#ff9fd0', { ns: 1, g: 0, op: 0.7 });
const beetle = (fuse = true) => (fuse ? os2('M41 18Q44 9 52 9', 3, '#ffcf8a') + pa(burst(53, 8, 6.5, 2.8, 7, 10), 'yellow', { sw: 1.8 }) : '') +
  ln('M18 44L10 50M17 37L8 38M20 30L12 25M46 44L54 50M47 37L56 38M44 30L52 25', 3.2) +
  el(32, 38, 16, 15, 'dark') + pa('M32 23V53', 'none', { sw: 2.4 }) + ln('M32 23.5V52.5', 2.4, '#8996e6', ' opacity=".7"') +
  pa('M22 26Q32 14 42 26Z', 'dark', { sw: 2.6 }) + dot(27.5, 22.5, 2, '#ff4a5a') + dot(36.5, 22.5, 2, '#ff4a5a');
const pumpkinB = () => pa('M30 15Q29 7 34 4', 'none', { sw: 5 }) + os2('M31 15Q30 8 35 5', 3.4, '#1fd46e') +
  el(18, 36, 11, 19, 'orange', { g: 0 }) + el(46, 36, 11, 19, 'orange', { g: 0 }) + el(32, 36, 13, 21, 'orange', { g: 0 }) + hl(19, 27, 3, 6, 20, 0.8) + hl(28, 22, 4, 2, -20, 0.85);
const slimeB = (c = 'lime') => pa('M32 8Q40 20 50 30Q58 40 56 48Q53 58 32 58Q11 58 8 48Q6 40 14 30Q24 20 32 8Z', c) + hl(21, 30, 5, 2.6, -45, 0.95) + dot(17, 37, 1.8, '#fff');
const mole = () => mound() + pa('M14 58Q12 26 32 24Q52 26 50 58Z', 'violet', { t: 'd' }) + hl(19, 38, 1.8, 6, 10, 0.6) +
  el(32, 45, 10, 7, 'skin', { g: 0, sw: 2.6 }) + rr(29, 47, 6, 5, 1.5, 'white', { sw: 2 }) + ln('M32 47.5V51.5', 1.4) + el(32, 42, 4.6, 3.4, 'rose', { sw: 2.4 }) +
  ln('M21 35Q24.5 31.5 28 35M36 35Q39.5 31.5 43 35', 3) + ln('M21 44L12 42M21 48L12 49M43 44L52 42M43 48L52 49', 1.8) +
  pa('M15 25Q16 9 32 9Q48 9 49 25Z', 'yellow', { t: 'v' }) + rr(11, 23, 42, 5.5, 2.75, 'orange') + ci(32, 16, 4, 'cyan', { sw: 2.4 }) + hl(22, 15, 4, 1.6, -25, 0.9);
const hound = () => pa('M8 30Q8 16 22 14Q34 12 40 20L56 24Q60 25 59 30L58 35Q57 38 53 38H40Q36 46 26 46Q14 46 10 40Q8 36 8 30Z', 'bone', { t: 'd' }) +
  pa('M15 18L10 5L24 14Z', 'bone', { sw: 2.8 }) + pa('M40 38H54L53 44Q52 48 47 48H42Q40 48 40 44Z', 'bone') + ln('M44 38.5V44M49 38.5V44', 2.2) +
  fl('M20 24Q28 20 32 26Q30 32 24 32Q19 31 20 24Z') + dot(26, 27.5, 2.4, '#ff4a5a') + dot(25.2, 26.6, 0.8, '#fff') + fl('M54 27Q58 27 58 30Q55 31 53 30Z') + ln('M38 34H56', 2.4) + hl(14, 22, 2.4, 5, 30, 0.9);
const shroom = (c = 'purple') => pa('M22 38H42V52Q42 58 32 58Q22 58 22 52Z', 'white', { t: 'd' }) +
  pa('M6 38Q6 10 32 10Q58 10 58 38Q58 42 52 42H12Q6 42 6 38Z', c) + ci(19, 24, 4.4, 'cyan', { sw: 2.4, g: 0 }) + ci(40, 18, 3.6, 'cyan', { sw: 2.2, g: 0 }) + ci(48, 32, 3.2, 'cyan', { sw: 2.2, g: 0 }) + ci(30, 32, 2.6, 'cyan', { sw: 2, g: 0 }) +
  hl(16, 18, 5, 2.4, -40, 0.9) + fl('M24 44L31 47Q31 51 27.5 51Q24 51 24 47Z') + fl('M40 44L33 47Q33 51 36.5 51Q40 51 40 47Z') + dot(28, 48.4, 1.1, '#ffec5a') + dot(36, 48.4, 1.1, '#ffec5a') + ln('M28.5 54.5Q32 52.5 35.5 54.5', 2);
const hand = () => mound() + g('rotate(-8 32 40)',
  U('bone', '<rect x="23" y="26" width="18" height="22" rx="6"/><rect x="21" y="9" width="5" height="22" rx="2.5"/><rect x="27.5" y="5" width="5" height="24" rx="2.5"/><rect x="34" y="7" width="5" height="22" rx="2.5"/><rect x="40" y="13" width="5" height="18" rx="2.5"/><rect x="11" y="24" width="15" height="5" rx="2.5" transform="rotate(35 18 26)"/>', { t: 'd' }) +
  ln('M21.5 20H25.5M28 16H32M34.5 18H38.5M40.5 22H44.5', 1.8, '#8e9dd0') + hl(30, 11, 0.8, 4, 0, 0.9)) + grass(12, 57) + grass(52, 57);

// arrows, chevrons
const arrowUp = (x, y, s = 1, c = 'lime') => at(x, y, s, pa('M32 6L52 28H40V54H24V28H12Z', c, { t: 'v' }) + hl(28, 30, 1.6, 8, 0, 0.75));
const chev = (x, c) => pa(`M${x} 14L${x + 14} 32L${x} 50H${x - 10}L${x + 4} 32L${x - 10} 14Z`, c, { t: 'd' });
const zz = (x, y, s) => os2(`M${x} ${y}h${s}l${-s} ${s}h${s}`, s * 0.32, '#fff');
const x2 = (x, y, s = 1, c = '#fff') => at(x, y, s, os2('M10 24L22 40M22 24L10 40', 6, c) + os2('M30 25Q31 18 39 18Q47 18 47 25Q47 31 40 35L30 42H48', 6.5, c));

// ======================================================================================
const ICONS_SVG = live({
  // ---- footwear ----
  bare: () => at(32, 33, 0.96, foot()) + sp(54, 50, 5),
  sock: () => pa('M18 5H40V34Q40 40 45 42L52 45Q60 49 57 56Q54 62 45 60L22 53Q14 50 15 41L18 30Z', 'pink', { t: 'd' }) +
    `<path d="M18 13H40M18 21H40M18 29H40" stroke="#fff" stroke-width="4.5" opacity=".95"/>` + ln('M18.2 9.8H39.8M18.2 16.2H39.8M18.2 24.2H39.8M18.2 32.2H39.6', 1.2, '#b30f70', ' opacity=".5"') +
    pa('M16 3H42V11H16Z', 'cyan', { t: 'v' }) + pa('M46 43L52 45Q60 49 57 56Q55 60 50 60Q52 50 46 43Z', 'cyan', { sw: 2.6 }) + hl(22, 37, 2.2, 7, 8, 0.8) + sp(55, 10, 5),
  sandal: () => [[21, 36, -12, 0.62], [43, 30, 10, 0.7]].map(([x, y, r, k]) => at(x, y, k, pa('M14 22Q14 3 32 3Q50 3 50 22Q50 34 46 44Q44 51 44 54Q44 62 32 62Q20 62 20 54Q20 50 18 44Q14 34 14 22Z', 'orange', { t: 'd' }) +
    pa('M19.5 22Q19.5 9 32 9Q44.5 9 44.5 22Q44.5 33 41 42Q39 49 39 53Q39 57.5 32 57.5Q25 57.5 25 53Q25 49 23 42Q19.5 33 19.5 22Z', 'yellow', { sw: 2.4 }) +
    os2('M16 38Q21 22 32 15Q43 22 48 38', 6, '#22cdf0') + ci(32, 15, 5, 'pink', { sw: 2.6 }) + hl(25, 30, 2, 7, 6, 0.85), r)).join('') + sp(56, 56, 4.5) + sp(8, 10, 3.5),
  sneaker: () => pa('M8 22Q10 15 18 16L30 20Q34 22 38 28L52 33Q60 36 60 44V47H6V32Q6 26 8 22Z', 'red', { t: 'd' }) +
    pa('M38 28L52 33Q60 36 60 44V47H46Q44 36 38 28Z', 'blue', { sw: 2.6 }) + pa('M6 32Q14 34 20 30Q22 40 32 42Q36 47 46 47H6Z', 'blue', { sw: 2.6, op: 0 }) +
    os2('M20 24L28 30M24 21L31 27', 2.6, '#fff') + pa('M4 45H62V50Q62 56 56 56H10Q4 56 4 50Z', 'white', { t: 'v' }) + ln('M10 50.5H56', 2, '#aabbe8') +
    pa(star(14, 34, 5.5), 'yellow', { sw: 2 }) + hl(15, 22, 4, 1.8, -20, 0.9) + sp(55, 13, 5),
  boot: () => boot('wood', 'dark', pa('M12 24H36V30H12Z', 'yellow', { sw: 2.4, t: 'v' })) + laces() + pa('M12 5H37V12H12Z', 'yellow', { t: 'v' }) + ln('M12 52H61', 2, '#8996e6', ' opacity=".6"') + ln('M15 56V51M22 56V51M29 56V51M36 56V51M43 56V51M50 56V51', 2),
  steel: () => boot('violet', 'dark') + laces('#ffd21f') + pa('M41 33L51 35.5Q59 37.5 59 45V48H41Q38 40 41 33Z', 'steel') + hl(47, 37.5, 3.5, 1.5, 12, 0.95) + dot(45, 43, 1.4, '#5464a0') + dot(53, 43, 1.4, '#5464a0') + sp(56, 18, 5) + sp(49, 25, 3),
  gold: () => boot('gold', 'orange', pa('M12 24H36V30H12Z', 'yellow', { sw: 2.4, t: 'v' })) + laces('#fff7a8') + pa(star(45, 41, 4.6), '#fff', { sw: 1.8 }) + sp(55, 13, 6.5) + sp(44, 22, 3.8) + sp(6, 30, 3.5),
  // ---- stamina ----
  stretch: () => at(31, 35, 0.86, foot(2.2)) + os2('M6 26Q4 16 10 9M58 32Q62 22 58 14', 3.2, '#3ef0c6') + sp(10, 48, 4) + sp(56, 50, 3.5),
  massage: () => at(26, 36, 0.8, foot()) + at(47, 20, 0.36, heart('pink')) + at(51, 41, 0.26, heart('pink')) + sp(10, 10, 4.5) + sp(58, 56, 3.5),
  pedicure: () => g('rotate(28 32 34)', pa('M24 26H40V52Q40 58 34 58H30Q24 58 24 52Z', 'pink', { t: 'd' }) + rr(28, 19, 8, 9, 2, 'white') + pa('M27 4H37L38 20H26Z', 'dark', { t: 'd' }) + hl(28, 38, 1.6, 8, 0, 0.85) + hl(30, 9, 1, 3, 0, 0.6)) +
    pa('M10 50Q14 44 19 48Q16 55 10 56Z', 'pink', { sw: 2.4 }) + sp(13, 15, 6) + sp(54, 54, 4) + sp(22, 6, 3),
  nap: () => pa('M40 8Q22 12 22 32Q22 52 44 56Q30 62 18 55Q6 47 6 32Q6 14 22 8Q32 4 40 8Z', 'yellow', { t: 'd' }) + hl(14, 22, 2.6, 7, 25, 0.85) +
    pa('M10 18Q20 4 34 10Q30 14 31 20Z', 'violet', { sw: 2.6 }) + ci(9, 19, 3.4, 'white', { sw: 2.2, g: 0 }) +
    ln('M15 35Q18 38 21 35', 2.4) + zz(38, 22, 9) + zz(50, 10, 7) + zz(51, 37, 5.5),
  iron: () => pa('M6 16H52Q60 16 60 22Q50 24 46 28V36Q46 40 50 42H54V50H14V42H18Q22 40 22 36V30Q8 30 6 22Z', 'steel', { t: 'd' }) +
    pa('M12 50H56V58H12Z', 'dark', { t: 'v' }) + hl(18, 19.5, 8, 1.6, 0, 0.95) + hl(28, 34, 1.2, 4, 0, 0.6) + sp(53, 8, 5) + sp(8, 44, 3.5),
  broth: () => os2('M22 16Q18 11 22 6M32 14Q28 9 32 4M42 16Q38 11 42 6', 2.8, '#fff') +
    bone(40, 24, 18, -30) + pa('M5 26H59Q59 44 46 50L44 56H20L18 50Q5 44 5 26Z', 'cyan', { t: 'd' }) + el(32, 26, 27, 5, 'orange', { g: 0, sw: 2.6 }) + hl(14, 34, 2.6, 6, 30, 0.85) + dot(24, 26, 1.8, '#fff7a8') + dot(40, 27, 1.4, '#fff7a8'),
  second: () => os2('M8 22H38Q48 22 48 14Q48 7 41 7Q35 7 35 13', 5, '#3ef0c6') + os2('M6 34H48Q57 34 57 42Q57 50 49 50Q42 50 42 44', 5, '#3ef0c6') + os2('M10 46H30', 5, '#3ef0c6') +
    pa('M22 52L30 40L38 52H33V61H27V52Z', 'lime', { sw: 2.6, t: 'v' }) + sp(56, 14, 5) + sp(8, 58, 3.5),
  icepack: () => pa('M10 22Q10 14 18 14H46Q54 14 54 22V50Q54 58 46 58H18Q10 58 10 50Z', 'ice', { t: 'd' }) + pa('M22 6H42L40 14H24Z', 'cyan', { sw: 2.6 }) + ln('M24 10H40', 2) +
    flake(32, 37, 13, 3.6) + hl(17, 22, 3, 6, 20, 0.95) + sp(56, 8, 5) + sp(7, 56, 3.5),
  // ---- power ----
  quick: () => os2('M4 22H18M2 34H16M6 46H18', 3.6, '#ffd21f') + at(40, 32, 0.84, foot(), 90) + sp(58, 8, 4.5),
  heavy: () => ln('M20 26Q18 8 32 8Q46 8 44 26', 7.5) + ln('M20 26Q18 8 32 8Q46 8 44 26', 3.6, '#5464a0') + pa('M10 42Q10 22 32 22Q54 22 54 42Q54 58 32 58Q10 58 10 42Z', 'dark') +
    hl(20, 31, 5, 2.6, -40, 0.85) + pa('M32 33L40 41H35V50H29V41H24Z', 'yellow', { sw: 2.2, t: 'v' }) + ln('M4 60H60', 3) + ln('M6 54L2 50M58 54L62 50', 2.6),
  wide: () => el(32, 42, 28, 14, 'orange', { t: 'v', g: 0 }) + el(32, 42, 19, 9, 'yellow', { sw: 2.6, g: 0 }) + el(32, 42, 9, 4.2, 'red', { sw: 2.4, g: 0 }) +
    os2('M8 26L2 20M56 26L62 20M32 22V10', 3.4, '#fff') + pa('M28 10L32 4L36 10Z', '#fff', { sw: 2 }) + hl(16, 36, 5, 1.6, -15, 0.7),
  crit: () => pa(burst(32, 32, 30, 17, 10, -90), 'red', { t: 'd' }) + pa(burst(32, 32, 20, 11, 10, -72), 'yellow') + pa(star(32, 32, 10), '#fff', { sw: 2.4 }) + sp(56, 54, 4.5) + sp(8, 8, 4),
  shock: () => el(32, 47, 29, 12, 'cyan', { t: 'v', g: 0 }) + el(32, 47, 18, 7, 'ice', { sw: 2.8, g: 0 }) + os2('M8 40Q2 30 8 20M56 40Q62 30 56 20M16 36Q12 30 16 24M48 36Q52 30 48 24', 3.4, '#fff') +
    pa('M26 4H38V22H45L32 38L19 22H26Z', 'yellow', { t: 'v' }) + hl(29, 12, 1.2, 5, 0, 0.85) + hl(14, 43, 5, 1.6, -10, 0.7),
  spikes: () => pa('M6 30Q6 14 26 14H44Q58 14 58 28V36H6Z', 'wood', { t: 'd' }) + [10, 20, 30, 40, 50].map(x => pa(`M${x} 36L${x + 5} 54L${x + 10} 36Z`, 'white', { sw: 2.2 })).join('') + hl(18, 20, 6, 2, -10, 0.8),
  kick: () => os2('M4 24H22M2 36H20M6 48H20', 3.6, '#fff') + at(40, 30, 0.78, skull({ eye: 'angry', p: '#ff8a1a' })) + pa(burst(14, 52, 11, 6, 7, -90), 'yellow', { sw: 2.2 }),
  momentum: () => chev(10, 'yellow') + chev(26, 'orange') + chev(42, 'red') + hl(13, 21, 1.4, 4, -38, 0.85) + hl(29, 21, 1.4, 4, -38, 0.85) + hl(45, 21, 1.4, 4, -38, 0.85),
  quake: () => pa('M4 34L32 22L60 34L32 46Z', 'lime', { t: 'v' }) + pa('M4 34L32 46V58L4 46Z', 'dirt', { t: 'v' }) + pa('M60 34L32 46V58L60 46Z', 'dirt', { t: 'd' }) +
    fl('M18 30L26 34L22 38L30 42L28 45L20 40L24 36L16 32Z') + ln('M32 46L36 50L33 53L36 58', 2.6) + pa('M12 18L17 12L20 18L16 22Z', 'stone', { sw: 2.2 }) + pa('M44 12L50 8L52 15L47 17Z', 'stone', { sw: 2.2 }) + ln('M10 8L8 4M28 10L28 4M54 22L58 20', 2.6),
  aftershock: () => el(32, 40, 29, 17, 'violet', { t: 'v', g: 0 }) + el(32, 40, 20, 11, 'purple', { sw: 2.8, g: 0 }) + el(32, 40, 11, 5.6, 'pink', { sw: 2.6, g: 0 }) +
    pa(burst(32, 22, 12, 5.5, 8, -90), 'yellow', { sw: 2.6 }) + hl(14, 32, 5, 1.6, -15, 0.7) + sp(56, 10, 4.5) + sp(8, 12, 3.5),
  // ---- greed ----
  bounty: () => pa('M22 16Q12 26 10 40Q8 58 32 58Q56 58 54 40Q52 26 42 16Z', 'green', { t: 'd' }) + pa('M20 8Q26 13 32 9Q38 13 44 8L42 17H22Z', 'green', { sw: 2.6 }) + rr(20, 15, 24, 5, 2.5, 'gold', { sw: 2.4 }) +
    hl(19, 32, 3, 7, 20, 0.8) + coin(33, 41, 9.5) + coin(52, 52, 6) + sp(56, 14, 4),
  lucky: () => clover(30, 28, 1) + coin(48, 48, 9) + sp(54, 12, 5) + sp(8, 54, 3.5),
  combo: () => g('rotate(-30 32 32)', U('gold', '<rect x="5" y="22" width="30" height="20" rx="10"/>', { t: 'v' }) + fl('M15 28H25Q28 28 28 32Q28 36 25 36H15Q12 36 12 32Q12 28 15 28Z') + hl(14, 25, 6, 1.4, 0, 0.9) +
    U('orange', '<rect x="29" y="22" width="30" height="20" rx="10"/>', { t: 'v' }) + fl('M39 28H49Q52 28 52 32Q52 36 49 36H39Q36 36 36 32Q36 28 39 28Z') + hl(39, 25, 6, 1.4, 0, 0.9)) + sp(54, 10, 5) + sp(10, 54, 4),
  owl: () => pa('M40 6Q50 6 54 14Q46 12 42 18Q38 12 40 6Z', 'yellow', { sw: 2.6 }) +
    pa('M14 34Q14 16 32 16Q50 16 50 34V46Q50 60 32 60Q14 60 14 46Z', 'violet', { t: 'd' }) + pa('M14 20L18 12L24 18ZM50 20L46 12L40 18Z', 'violet', { sw: 2.6 }) +
    pa('M22 44Q32 38 42 44Q42 56 32 56Q22 56 22 44Z', 'purple', { sw: 0, ns: 1, op: 0.6 }) + ci(24.5, 30, 7, 'white', { sw: 2.6, g: 0 }) + ci(39.5, 30, 7, 'white', { sw: 2.6, g: 0 }) +
    ci(25.5, 30.5, 3.6, 'gold', { ns: 1, g: 0 }) + ci(38.5, 30.5, 3.6, 'gold', { ns: 1, g: 0 }) + dot(25.5, 30.5, 1.9) + dot(38.5, 30.5, 1.9) + dot(24.4, 29.3, 0.9, '#fff') + dot(37.4, 29.3, 0.9, '#fff') +
    pa('M29 37L35 37L32 42Z', 'orange', { sw: 2 }) + hl(20, 21, 3.6, 1.6, -30, 0.85),
  interest: () => coin(32, 9, 6.5) + pa('M10 38Q10 20 32 20Q52 20 54 34L60 34V44L54 44Q52 52 44 54V60H38V56H26V60H20V54Q10 50 10 38Z', 'pink', { t: 'd' }) +
    pa('M18 24L16 14L27 20Z', 'pink', { sw: 2.6 }) + fl('M26 26H38', '#fff', 0) + rr(26, 24.5, 12, 3.4, 1.7, NV, { ns: 1 }) + el(57, 39, 3, 4.5, 'rose', { sw: 2.2, g: 0 }) + dot(56, 37.5, 0.9) + dot(56, 40.5, 0.9) +
    dot(45, 32, 2.2) + dot(44.3, 31.3, 0.8, '#fff') + hl(19, 30, 3, 6, 25, 0.85) + sp(8, 14, 4),
  goldrush: () => at(32, 29, 0.84, skull({ c: 'gold', p: '#ff3d55' })) + coin(12, 52, 7.5) + coin(52, 52, 7.5) + coin(32, 57, 6) + sp(55, 10, 5.5) + sp(9, 12, 3.5),
  orbs: () => ci(32, 33, 26, 'ice', { g: 0, op: 0.8 }) + ci(32, 33, 26, 'none', { g: 0 }) + clover(32, 34, 0.62) + ln('M14 44Q18 54 30 56', 2.6, '#fff', ' opacity=".8"') +
    `<ellipse cx="21" cy="19" rx="9" ry="4.4" transform="rotate(-38 21 19)" fill="#fff" opacity=".95" stroke="none"/>` + dot(13, 29, 2.2, '#fff') + sp(56, 10, 5.5) + sp(8, 56, 4),
  // ---- hunt ----
  goggles: () => at(32, 34, 0.94, ghost({ c: 'white', eyes: 0 })) + os2('M8 28H56', 5, '#ff4fae') + ci(23.5, 28, 9, 'cyan', { sw: 3 }) + ci(40.5, 28, 9, 'cyan', { sw: 3 }) + ln('M31 27Q32 25 33 27', 2.6) +
    dot(24, 29, 2.6) + dot(41, 29, 2.6) + `<ellipse cx="32" cy="45" rx="3" ry="3.4" fill="${NV}" stroke="none"/>`,
  batnet: () => at(32, 24, 0.78, bat()) + ln('M30 50L54 62', 7.4) + ln('M30 50L54 62', 3.8, '#f27a2a') + ci(20, 45, 12, 'none', { sw: 3.4, g: 0 }) +
    ln('M10 40L28 52M14 35L30 46M8 47L22 56M20 33V57M13 36V54M27 36V54', 1.4, NV, ' opacity=".7"') + ci(20, 45, 12, 'none', { sw: 3.4, g: 0, st: '#ffd21f' }),
  whack: () => at(33, 34, 1, os2('M32 30V60', 5, '#ffb46a') + pa('M14 14Q14 8 20 8H44Q50 8 50 14V28Q50 34 44 34H20Q14 34 14 28Z', 'red', { t: 'v' }) + pa('M10 12H18V30H10Z', 'yellow', { sw: 2.6, t: 'v' }) + pa('M46 12H54V30H46Z', 'yellow', { sw: 2.6, t: 'v' }) + hl(26, 13, 7, 2, 0, 0.9), -30) +
    pa(burst(14, 52, 9, 4.5, 7), 'yellow', { sw: 2.4 }) + sp(56, 54, 4) + ln('M4 40L2 36M8 34L6 30', 2.4),
  bugspray: () => pa(burst(32, 36, 30, 18, 12, -90), 'orange', { t: 'd' }) + pa(burst(32, 36, 20, 13, 12, -75), 'yellow', { sw: 2.6 }) + at(32, 36, 0.58, beetle(false)) + sp(56, 8, 5) + sp(8, 10, 3.5),
  trophy: () => pa('M18 8H46V24Q46 38 32 38Q18 38 18 24Z', 'gold', { t: 'd' }) + ln('M18 13H10Q8 26 20 28M46 13H54Q56 26 44 28', 3.6) + ln('M18 13H10Q8 26 20 28M46 13H54Q56 26 44 28', 2, '#ffd21f') +
    pa('M28 37H36V46H28Z', 'gold', { t: 'v' }) + pa('M18 46H46V56H18Z', 'violet', { t: 'v' }) + pa(star(32, 21, 7), '#fff', { sw: 2 }) + hl(23, 15, 2, 5, 10, 0.85) + sp(55, 6, 4.5) + sp(8, 40, 3.5),
  // ---- earth ----
  seismic: () => at(32, 32, 1, pa('M22 6Q34 4 40 12Q44 20 42 30Q40 40 40 48Q40 60 30 60Q20 60 20 48Q20 38 18 28Q16 12 22 6Z', 'purple', { t: 'd' }) +
    fl('M24 12H38V16H24ZM22 22H40V26H22ZM22 32H38V36H22ZM24 44H36V48H24Z', '#fff', 0.55) + hl(23, 18, 1.6, 6, 0, 0.8), -18) +
    os2('M48 18L56 26L50 30L58 40', 3, '#ffd21f') + os2('M8 34L13 40L8 44L12 52', 3, '#ffd21f'),
  treasure: () => fl('M10 30L4 22M54 30L60 22M32 18V8', '#fff', 0) + os2('M12 26L6 20M52 26L58 20M32 16V9', 3, '#ffd21f') +
    at(32, 40, 0.8, pa('M8 34H56V54Q56 59 51 59H13Q8 59 8 54Z', 'wood', { t: 'v' }) + pa('M6 30L58 30L56 38H8Z', 'yellow', { t: 'v' }) + ci(22, 24, 6, 'pink') + pa('M33 12L41 21L33 31L25 21Z', 'cyan') + ci(44, 25, 5, 'lime') + coin(14, 27, 5) + coin(52, 28, 5) +
    os2('M19 38V59M45 38V59', 4.5, '#ffd21f') + rr(27, 40, 10, 9, 2.5, 'gold', { sw: 2.4 }) + dot(32, 44.5, 1.6) + hl(15, 44, 1.6, 6, 0, 0.7)) + sp(56, 52, 4) + sp(8, 50, 3.5),
  tremor: () => pa('M2 40L14 34L26 38L40 32L52 36L62 34V60H2Z', 'dirt', { t: 'v' }) + pa('M10 38L16 18L24 37Z', 'stone', { t: 'd' }) + pa('M28 36L36 10L46 34Z', 'stone', { t: 'd' }) + pa('M48 36L54 22L60 35Z', 'stone', { t: 'd' }) +
    hl(33, 20, 1.2, 5, 18, 0.85) + hl(15, 26, 1, 3.5, 16, 0.85) + fl('M8 46L18 50L14 54L24 58L22 60L10 55L14 51L6 48Z') + ln('M30 44L36 48L32 52L38 56', 2.4) + ln('M44 46L52 50', 2.4),
  sinkhole: () => el(32, 40, 29, 18, 'lime', { t: 'v', g: 0 }) + el(32, 41, 21, 12, 'dirt', { t: 'v', g: 0, sw: 2.8 }) + el(32, 43, 13, 7, NV, { g: 0, ns: 1 }) +
    os2('M20 42Q24 34 32 36Q40 38 38 44Q36 48 31 46', 2.8, '#a84dff') + hl(14, 32, 5, 2, -15, 0.7) + pa('M30 22L34 16L38 22L34 25Z', 'stone', { sw: 2.2 }) + ln('M34 12V6M26 16L22 12M42 16L46 12', 2.6),
  volcano: () => pa('M2 60L20 26Q24 20 30 22H36Q42 20 46 26L62 60Z', 'violet', { t: 'd' }) + pa('M20 26Q24 20 30 22H36Q42 20 46 26L42 34Q38 30 36 36Q33 30 30 36Q28 30 24 34Z', 'lava', { sw: 2.6 }) +
    pa('M33 22Q20 16 22 8Q28 12 30 4Q36 12 38 6Q46 12 34 22Z', 'lava', { sw: 2.6 }) + ci(14, 10, 3.6, 'lava', { sw: 2.2, g: 0 }) + ci(52, 12, 3, 'lava', { sw: 2.2, g: 0 }) + ci(48, 4, 2.2, 'yellow', { sw: 1.8, g: 0 }) + hl(18, 42, 2, 7, 28, 0.6),
  // ---- garden ----
  fence: () => [12, 32, 52].map(x => pa(`M${x - 7} 20L${x} 10L${x + 7} 20V58H${x - 7}Z`, 'white', { t: 'd' }) + hl(x - 3.5, 30, 1.2, 7, 0, 0.9)).join('') +
    pa('M2 28H62V35H2Z', 'cyan', { t: 'v', sw: 2.8 }) + pa('M2 44H62V51H2Z', 'cyan', { t: 'v', sw: 2.8 }) + dot(12, 31.5, 1.2) + dot(32, 31.5, 1.2) + dot(52, 31.5, 1.2),
  scare: () => pa('M18 30Q18 14 32 14Q46 14 46 30Q46 46 32 46Q18 46 18 30Z', 'orange', { t: 'd' }) + pa('M4 22Q32 12 60 22Q48 26 32 25Q16 26 4 22Z', 'gold', { t: 'v' }) +
    pa('M16 20Q18 2 32 2Q46 2 48 20Q32 16 16 20Z', 'yellow', { t: 'v' }) + pa('M16 19Q32 14 48 19V22Q32 18 16 22Z', 'red', { sw: 2.4 }) +
    ci(26, 31, 3, 'dark', { sw: 2, g: 0 }) + ci(38, 31, 3, 'dark', { sw: 2, g: 0 }) + ln('M24 39L27 37L30 40L33 37L36 40L40 37', 2.4) + hl(22, 28, 1.6, 4, 15, 0.8) +
    pa('M22 46L26 58L30 48L34 58L38 48L42 58L42 46Z', 'gold', { sw: 2.4 }),
  thorns: () => pa('M6 56Q2 44 10 38Q8 26 20 24Q26 12 38 18Q50 16 52 28Q62 32 58 44Q62 52 56 58Z', 'green', { t: 'd' }) +
    [[10, 38, 210], [20, 24, 250], [38, 18, 290], [52, 28, 320], [58, 44, 10], [6, 50, 180]].map(([x, y, a]) => g(`rotate(${a} ${x} ${y})`, pa(`M${x} ${y - 3}L${x + 7} ${y}L${x} ${y + 3}Z`, 'lime', { sw: 2 }))).join('') +
    flower(38, 38, 1) + flower(19, 45, 0.6) + hl(20, 32, 4, 2, -30, 0.6),
  sprinkler: () => os2('M32 22Q16 10 4 22M32 22Q48 10 60 22M32 22Q22 4 10 8M32 22Q42 4 54 8', 3, '#3ad0ff') +
    ci(4, 28, 2.6, 'cyan', { sw: 2, g: 0 }) + ci(60, 28, 2.6, 'cyan', { sw: 2, g: 0 }) + ci(10, 14, 2.2, 'cyan', { sw: 1.8, g: 0 }) + ci(54, 14, 2.2, 'cyan', { sw: 1.8, g: 0 }) +
    pa('M27 22H37V44H27Z', 'yellow', { t: 'd' }) + pa('M23 18H41V25H23Z', 'orange', { t: 'v' }) + pa('M12 44H52L56 56H8Z', 'blue', { t: 'v' }) + grass(10, 58) + grass(54, 58) + hl(29.5, 32, 0.9, 6, 0, 0.8),
  gnome: () => pa('M14 30L32 2L50 30Z', 'red', { t: 'd' }) + hl(26, 18, 1.8, 7, 30, 0.8) + pa('M10 30Q10 26 16 26H48Q54 26 54 30Q54 34 48 34H16Q10 34 10 30Z', 'red', { t: 'v' }) +
    el(32, 39, 11, 8, 'skin', { g: 0 }) + pa('M14 38Q16 60 32 60Q48 60 50 38Q44 44 38 42Q36 48 32 48Q28 48 26 42Q20 44 14 38Z', 'white', { t: 'd' }) +
    ci(32, 41, 4.6, 'rose', { sw: 2.4 }) + dot(27, 36, 1.8) + dot(37, 36, 1.8) + ln('M24 33.5L29 34.5M40 33.5L35 34.5', 2.2) + sp(56, 50, 4),
});

// four-leaf clover (scale s around x,y)
function clover(x, y, s) {
  return at(x, y, s, os2('M32 34Q35 50 44 60', 3.4, '#1fd46e') + [0, 90, 180, 270].map(a => g(`rotate(${a + 45} 32 32)`, pa('M32 32Q22 26 22 18Q22 11 28 11Q31 11 32 14Q33 11 36 11Q42 11 42 18Q42 26 32 32Z', 'green'))).join('') +
    hl(22, 22, 3.6, 2, -45, 0.9) + hl(38, 18, 2.6, 1.4, 45, 0.7) + ci(32, 32, 3, 'lime', { sw: 2, g: 0 }));
}

export const BRANCH_ICONS = live({
  gear: () => boot('orange', 'dark', pa('M12 24H36V30H12Z', 'yellow', { sw: 2.4, t: 'v' })) + laces() + sp(56, 14, 5),
  stamina: () => heart('lime') + os2('M20 31H26L29 25L34 38L37 31H44', 3, '#fff'),
  power: () => pa(burst(32, 32, 29, 16, 9, -90), 'red', { t: 'd' }) + pa('M36 10L20 34H31L26 54L44 28H33Z', 'yellow', { sw: 2.8 }) + hl(28, 26, 1.6, 5, 30, 0.8),
  greed: () => coin(22, 44, 13) + coin(42, 30, 13) + sp(56, 54, 5) + sp(10, 14, 4),
  garden: () => pa('M28 14Q24 4 18 6Q22 10 26 16ZM32 14Q32 2 40 2Q38 8 34 16ZM36 16Q44 8 50 12Q44 16 38 18Z', 'green', { sw: 2.4 }) +
    pa('M20 18Q32 10 44 18Q46 26 38 42Q34 52 30 60Q26 50 22 40Q16 26 20 18Z', 'orange', { t: 'd' }) + ln('M24 28H30M28 38H34M30 47H33', 2.4, '#c2410a') + hl(24, 24, 2, 5, 10, 0.85),
  earth: () => pa('M8 46Q4 30 14 22Q22 8 38 10Q54 12 58 28Q62 44 50 54Q36 62 20 58Q10 54 8 46Z', 'dirt', { t: 'd' }) + pa('M20 22L30 16L38 22L34 30L24 30Z', 'gold', { sw: 2.4 }) +
    pa('M36 38L44 34L48 42L40 46Z', 'cyan', { sw: 2.2 }) + ci(22, 44, 3.4, 'pink', { sw: 2, g: 0 }) + hl(18, 24, 5, 2, -40, 0.6) + hl(28, 19, 2, 1, -30, 0.9),
  hunt: () => ci(32, 32, 25, 'red', { g: 0 }) + ci(32, 32, 17, 'white', { g: 0, sw: 2.8 }) + ci(32, 32, 9, 'red', { g: 0, sw: 2.6 }) + hl(19, 20, 6, 3, -40, 0.85) +
    os2('M32 2V14M32 50V62M2 32H14M50 32H62', 3, '#fff') + dot(32, 32, 2.6, '#fff'),
});

const HUD_ICONS_SVG = live({
  energy: () => pa('M38 3L11 36H28L22 61L53 24H35Z', 'yellow', { t: 'd' }) + hl(29, 20, 2, 7, 38, 0.95) + dot(22, 33, 1.4, '#fff'),
  wave: () => os2('M10 8V60', 3.6, '#ffb46a') + pa('M12 8Q24 4 34 10Q44 16 56 10V36Q44 42 34 36Q24 30 12 34Z', 'red', { t: 'd' }) + at(33, 22, 0.32, skull({ jaw: false, p: 0 })) + hl(20, 12, 4, 1.6, -15, 0.85) + ci(10, 7, 3.4, 'gold', { sw: 2.2, g: 0 }),
  combo: () => flame() + x2(30, 46, 0.5),
  boss: () => at(32, 38, 0.76, skull({ eye: 'angry', p: '#ff3d55' })) + at(32, 12, 0.62, crown(), 0, 32, 18),
  sound: () => pa('M6 24H16L30 10V54L16 40H6Z', 'cyan', { t: 'd' }) + hl(18, 22, 1.8, 6, 30, 0.85) + os2('M38 22Q44 32 38 42M46 14Q58 32 46 50', 3.4, '#fff'),
  mute: () => pa('M6 24H16L30 10V54L16 40H6Z', 'stone', { t: 'd' }) + hl(18, 22, 1.8, 6, 30, 0.85) + os2('M38 22L56 42M56 22L38 42', 4.4, '#ff3d55'),
});

const CASTLE_ICONS_SVG = live({
  castle: () => rr(12, 28, 40, 30, 3, 'white') + rr(6, 20, 14, 38, 3, 'white') + rr(44, 20, 14, 38, 3, 'white') + pa('M4 22L13 6L22 22Z', 'orange', { t: 'd' }) + pa('M42 22L51 6L60 22Z', 'orange', { t: 'd' }) +
    pa('M26 58V46Q32 38 38 46V58Z', 'dark', { t: 'd' }) + ln('M51 6V0', 2) + pa('M51 0L59 3L51 6Z', 'yellow', { sw: 1.6 }),
  castlehit: () => rr(12, 28, 40, 30, 3, 'white') + rr(6, 20, 14, 38, 3, 'white') + pa('M4 22L13 6L22 22Z', 'orange', { t: 'd' }) + ln('M30 30L36 40L31 48L38 58', 2.6, '#4a3d36') +
    pa(star(48, 18, 13), 'red', { sw: 2.2 }) + pa(star(48, 18, 6), 'yellow', { sw: 1.6 }),
});

export const POWER_ICONS = live({
  heart: () => heart('red') + sp(52, 12, 6) + sp(10, 50, 3.5),
  magnet: () => pa('M8 30Q8 6 32 6Q56 6 56 30V48H42V30Q42 20 32 20Q22 20 22 30V48H8Z', 'red', { t: 'd' }) + pa('M8 44H22V58H8ZM42 44H56V58H42Z', 'steel', { t: 'v' }) +
    hl(14, 20, 2.4, 7, 30, 0.9) + sp(32, 40, 5) + ln('M12 51H18M46 51H52', 1.6, '#5464a0', ' opacity=".6"'),
  freeze: () => pa('M10 20L30 8L54 18L54 44L32 58L10 46Z', 'ice', { t: 'd' }) + pa('M10 20L32 30L54 18', 'none', { sw: 2.6 }) + ln('M32 30V58', 2.6) +
    fl('M10 20L30 8L54 18L32 30Z', '#fff', 0.55) + flake(21, 39, 7, 2.6) + flake(43, 40, 6.5, 2.4) + hl(18, 17, 4, 1.6, -28, 0.95) + sp(58, 6, 5),
  mega: () => at(32, 35, 0.92, foot(1)) + pa(star(12, 14, 8), 'yellow', { sw: 2.4 }) + pa(star(54, 52, 7), 'yellow', { sw: 2.4 }) + sp(56, 10, 5),
  bomb: () => os2('M40 18Q44 8 52 10', 3.2, '#ffcf8a') + pa(burst(53, 9, 8, 3.4, 8, 10), 'yellow', { sw: 2 }) + rr(33, 14, 12, 9, 2, 'steel', { sw: 2.6, x: ' transform="rotate(40 39 18.5)"' }) +
    ci(28, 38, 21, 'dark') + hl(19, 29, 7, 3.6, -40, 0.75) + pa(star(28, 40, 6), 'yellow', { sw: 2, op: 0 }),
  clock: () => rr(26, 3, 12, 8, 3, 'red', { sw: 2.6 }) + pa('M10 16L16 10L20 14L14 20Z', 'red', { sw: 2.4 }) + ci(32, 37, 24, 'cyan', { g: 0 }) + ci(32, 37, 17.5, 'white', { g: 0, sw: 2.6, t: 'v' }) +
    ln('M32 24V27M45 37H42M32 50V47M19 37H22', 2.4) + ln('M32 37V27.5M32 37L39 41', 3.4) + dot(32, 37, 2.6) + hl(17, 25, 5, 2.4, -45, 0.9),
  zap: () => ci(20, 26, 11, 'white', { g: 0 }) + ci(34, 20, 14, 'white', { g: 0 }) + ci(46, 28, 10, 'white', { g: 0 }) + rr(12, 26, 42, 12, 6, 'white', { g: 0 }) +
    pa('M34 36L24 50H32L27 62L42 45H34L39 36Z', 'yellow', { sw: 2.4 }) + hl(28, 14, 5, 2.4, -30, 0.95) + sp(56, 50, 4.5),
  double: () => ci(32, 32, 27, 'gold', { g: 0 }) + `<circle cx="32" cy="32" r="20" fill="none" stroke="#e08a00" stroke-width="2.6" opacity=".7"/>` + x2(32, 33, 0.82) + hl(18, 17, 7, 3.4, -40, 0.95) + sp(55, 54, 4.5),
});

export const EVENT_ICONS = live({
  golden: () => at(30, 30, 0.9, skull({ c: 'gold', p: '#ff3d55' })) + coin(52, 52, 8) + sp(54, 10, 6) + sp(8, 50, 3.5),
  rain: () => coin(16, 46, 6) + coin(32, 54, 6) + coin(48, 46, 6) + pa(CLOUD, 'white', { t: 'v' }) + hl(22, 17, 6, 2.4, -15, 0.95) + ln('M16 41V40M48 41V40', 2) + sp(56, 56, 3.5),
  stampede: () => os2('M2 22H10M4 34H12M2 46H10', 3, '#fff') + at(24, 34, 0.42, skull({ eye: 'angry', p: '#ff3d55' })) + at(46, 30, 0.58, skull({ eye: 'angry', p: '#ff3d55' })) + ci(20, 56, 3, 'stone', { sw: 2, g: 0 }) + ci(36, 58, 2.4, 'stone', { sw: 2, g: 0 }),
  storm: () => os2('M14 44L10 54M26 46L22 56M50 44L46 54', 3, '#59f3ff') + pa(CLOUD, 'night', { t: 'v' }) + pa('M36 26L24 44H32L28 60L44 38H35L40 26Z', 'yellow', { sw: 2.8 }) + hl(22, 17, 6, 2.4, -15, 0.6),
  tremor: () => pa('M2 34L18 30L30 34L46 28L62 32V58H2Z', 'dirt', { t: 'v' }) + pa('M2 34L18 30L30 34L46 28L62 32V38L46 34L30 40L18 36L2 40Z', 'lime', { sw: 2.6 }) +
    fl('M22 36L30 42L24 46L32 52L28 58L22 52L26 48L18 42Z') + pa('M10 16L16 10L22 14L18 22Z', 'stone', { sw: 2.2 }) + pa('M42 12L48 8L52 14L46 18Z', 'stone', { sw: 2.2 }) + ln('M30 18V10M54 24L60 20M6 26L2 22', 2.6),
  meteor: () => pa('M58 4Q40 8 24 26L38 40Q56 24 60 6Z', 'lava', { t: 'd', sw: 2.8 }) + pa('M52 10Q40 16 30 28L36 34Q48 22 54 12Z', 'yellow', { ns: 1 }) + ci(24, 40, 15, 'violet') +
    ci(19, 38, 3.4, 'night', { sw: 2, g: 0 }) + ci(28, 46, 2.6, 'night', { sw: 2, g: 0 }) + ci(29, 34, 2, 'night', { sw: 1.8, g: 0 }) + sp(8, 10, 4) + ln('M6 58L12 54M18 60L20 56', 2.4),
  bloodmoon: () => ci(32, 30, 24, 'red') + ci(24, 34, 4.6, 'rose', { sw: 2.2, g: 0 }) + ci(40, 22, 3.4, 'rose', { sw: 2, g: 0 }) + ci(40, 40, 2.6, 'rose', { sw: 1.8, g: 0 }) +
    pa('M2 60Q8 46 18 50Q24 42 32 48Q40 42 46 50Q56 46 62 60Z', 'night', { t: 'v' }) + sp(56, 8, 4) + sp(8, 10, 3),
  freeze: () => flake(32, 32, 27, 5) + sp(54, 54, 5) + sp(10, 54, 3.5),
  rage: () => flame() + pa('M20 40L30 43Q30 49 25 49Q20 49 20 44Z', NV, { ns: 1 }) + pa('M44 40L34 43Q34 49 39 49Q44 49 44 44Z', NV, { ns: 1 }) + ln('M18 36L29 39M46 36L35 39', 3) + ln('M26 55Q32 51 38 55', 3) + dot(25, 45, 1.5, '#ff3d55') + dot(39, 45, 1.5, '#ff3d55'),
  bonerain: () => bone(18, 16, 16, 35) + bone(44, 12, 14, -20) + bone(30, 36, 18, 70) + bone(50, 44, 14, 20) + bone(14, 50, 12, -40) + os2('M8 4V8M58 26V30M36 52V56', 2.4, '#fff'),
  gift: () => pa('M8 30H56V56Q56 60 52 60H12Q8 60 8 56Z', 'pink', { t: 'v' }) + pa('M5 20H59V32H5Z', 'pink', { t: 'v' }) + pa('M27 20H37V60H27Z', 'yellow', { t: 'v', sw: 2.6 }) +
    pa('M32 20Q18 4 12 12Q10 20 32 20Q54 20 52 12Q46 4 32 20Z', 'yellow', { sw: 2.6 }) + hl(14, 37, 2, 6, 10, 0.8) + hl(16, 23, 5, 1.2, 0, 0.9) + sp(57, 8, 5) + sp(6, 8, 3.5),
  wind: () => os2('M4 22H36Q46 22 46 14Q46 6 38 6Q32 6 32 12', 5, '#a8ecff') + os2('M4 34H50Q60 34 60 42Q60 50 52 50Q46 50 46 44', 5, '#3ef0c6') + os2('M8 46H32', 5, '#a8ecff') +
    pa('M14 58Q16 50 24 52Q22 58 14 58Z', 'lime', { sw: 2.2 }) + pa('M50 22Q52 16 58 18Q56 24 50 22Z', 'lime', { sw: 2 }),
  shrine: () => os2('M32 4V10M18 10L22 14M46 10L42 14M10 22H16M48 22H54', 3, '#ffd21f') + ci(32, 24, 10, 'cyan') + pa('M14 36H50V42H14Z', 'violet', { t: 'v' }) + pa('M18 42H46V58H18Z', 'violet', { t: 'd' }) +
    pa('M8 56H56V62H8Z', 'stone', { t: 'v' }) + pa(star(32, 50, 5), 'yellow', { sw: 2 }) + sp(56, 34, 4) + sp(8, 36, 3.5),
  mimic: () => mimic() + sp(57, 6, 5) + sp(6, 30, 3.5),
  king: () => at(32, 38, 0.74, skull({ eye: 'angry', p: '#ff3d55' })) + at(32, 12, 0.62, crown(), 0, 32, 18) + sp(57, 30, 4.5) + sp(6, 34, 3.5),
  lucky: () => clover(30, 28, 1) + sp(55, 9, 6, '#fff7a8') + sp(9, 55, 4, '#fff7a8') + sp(55, 48, 3.5),
});

const ENEMY_ICONS_SVG = live({
  skeleton: () => bone(32, 48, 44, 26) + bone(32, 48, 44, -26) + at(32, 28, 0.8, skull()),
  knight: () => pa('M42 8Q50 2 58 6Q54 12 48 14Z', 'red', { sw: 2.6 }) + at(32, 36, 0.86, skull({ p: '#ff3d55' })) +
    pa('M8 32Q8 6 32 6Q56 6 56 32V38H44V30H20V38H8Z', 'steel', { t: 'd' }) + ln('M32 6V30', 2.4, '#5464a0') + hl(18, 16, 5, 2.4, -40, 0.95) + dot(14, 34, 1.6, '#5464a0') + dot(50, 34, 1.6, '#5464a0'),
  big: () => at(32, 32, 1, skull({ eye: 'angry', p: '#ff8a1a', crack: true })) + pa('M8 18L18 14L20 20L10 24Z', 'rose', { sw: 2.2 }) + ln('M12 17L14 21M15 16L17 20', 1.4) + sp(56, 52, 4),
  boneling: () => at(32, 34, 0.62, skull({ p: '#ff4fae' })) + at(50, 12, 0.24, heart('pink')) + at(15, 14, 0.18, heart('pink')) + sp(52, 50, 4) + sp(10, 48, 3),
  mage: () => at(32, 38, 0.72, skull({ p: '#a84dff', eye: 'angry' })) + pa('M8 28Q32 20 56 28Q52 33 32 32Q12 33 8 28Z', 'purple', { t: 'v' }) + pa('M16 28Q22 12 28 6Q36 0 44 8Q38 8 40 16L46 28Q32 24 16 28Z', 'purple', { t: 'd' }) +
    pa(star(33, 19, 4.6), 'yellow', { sw: 1.8 }) + hl(24, 18, 1.6, 5, 30, 0.8) + sp(56, 46, 4.5, '#efc4ff'),
  hound: () => hound() + sp(52, 10, 4),
  king: () => pa('M6 60Q8 44 20 42H44Q56 44 58 60Z', 'red', { t: 'v' }) + pa('M14 50Q20 46 24 50Q28 46 32 50Q36 46 40 50Q44 46 50 50', 'none', { sw: 0 }) + ln('M12 52Q18 47 24 51Q30 46 32 50Q36 46 40 51Q46 47 52 52', 3, '#fff') +
    at(32, 38, 0.7, skull({ eye: 'angry', p: '#ff3d55' })) + at(32, 12, 0.62, crown(), 0, 32, 18),
  golden: () => at(32, 32, 0.96, skull({ c: 'gold', p: '#ff3d55' })) + sp(55, 52, 5.5) + sp(9, 10, 4) + sp(56, 12, 3),
  // v7 skeleton crew
  balloon: () => ln('M32 40L18 18M32 40L32 12M32 40L46 20', 1.6, '#5a4a6a') + ci(18, 14, 9, 'red') + ci(46, 16, 9, 'blue') + ci(32, 9, 8, 'yellow') + at(32, 46, 0.5, skull()) + sp(56, 50, 4),
  viking: () => pa('M10 30Q4 16 12 6Q14 18 20 24Z', 'white', { t: 'd' }) + pa('M54 30Q60 16 52 6Q50 18 44 24Z', 'white', { t: 'd' }) + at(32, 34, 0.72, skull({ eye: 'angry', p: '#ff8a1a' })) +
    pa('M14 30Q14 10 32 10Q50 10 50 30Z', 'steel', { t: 'd' }) + pa('M22 46Q32 64 42 46Q32 52 22 46Z', 'orange', { sw: 2.2 }) + ci(14, 48, 11, 'red', { g: 0 }) + ci(14, 48, 3.4, 'steel', { g: 0 }),
  priest: () => ln('M50 60L50 14', 3.4, '#8a5a2b') + ci(50, 11, 6.5, 'lime') + sp(50, 11, 3, '#fff') + pa('M10 60Q12 30 30 26Q46 30 46 60Z', 'mint', { t: 'd' }) +
    at(28, 26, 0.6, skull({ p: '#93e62e' })) + pa('M12 26Q14 4 28 4Q42 4 44 26Q36 14 28 14Q20 14 12 26Z', 'mint', { t: 'd' }),
  barrel: () => os2('M4 26H12M2 36H10M4 46H12', 2.6, '#ffd21f') + pa('M18 18Q14 36 18 54H50Q54 36 50 18Z', 'orange', { t: 'd' }) + ln('M18 28H50M18 44H50', 2.6, '#4a4550') +
    ci(50, 36, 12, 'dark', { g: 0 }) + at(50, 36, 0.42, skull()),
  pogo: () => ln('M32 36V60', 3.6, '#ff3d55') + ln('M26 50Q38 52 26 54Q38 56 26 58', 2, '#c7d0de') + ln('M20 38H44', 3, '#4a4550') + at(32, 22, 0.64, skull()) +
    pa('M14 20Q14 4 32 4Q50 4 50 20Z', 'orange', { t: 'd' }) + ci(25, 16, 4.4, 'cyan', { g: 0 }) + ci(39, 16, 4.4, 'cyan', { g: 0 }),
  ninja: () => pa('M44 34Q58 30 62 20Q56 36 46 42Z', 'red', { sw: 2.2 }) + ci(30, 32, 22, 'dark', { t: 'd' }) + rr(12, 26, 36, 11, 5, 'white') + dot(23, 31.5, 3.4) + dot(37, 31.5, 3.4) + hl(20, 18, 5, 2.4, -30, 0.5),
  drummer: () => rr(22, 2, 20, 18, 4, 'blue') + ci(32, 4, 4, 'red', { g: 0 }) + ln('M22 18H42', 2.6, '#ffc61a') + at(32, 30, 0.56, skull()) + pa('M12 44Q12 38 32 38Q52 38 52 44V56Q52 62 32 62Q12 62 12 56Z', 'red', { t: 'd' }) +
    pa('M12 44Q12 50 32 50Q52 50 52 44Q52 38 32 38Q12 38 12 44Z', 'white', { t: 'v' }) + ln('M8 30L18 42M56 30L46 42', 2.6, '#8a5a2b'),
  totem: () => at(32, 52, 0.46, skull()) + at(32, 32, 0.42, skull({ p: '#ff8a1a' })) + at(32, 13, 0.38, skull({ eye: 'angry', p: '#ff3d55' })) + ln('M14 26Q8 20 12 12M50 26Q56 20 52 12', 2.4),
  cannon: () => ci(18, 52, 8, 'orange', { g: 0 }) + ci(42, 52, 8, 'orange', { g: 0 }) + pa('M8 44L44 28L50 38L14 54Z', 'dark', { t: 'd' }) + ci(48, 33, 6, 'dark', { g: 0 }) + ln('M24 38L28 46M34 34L38 42', 2.4, '#ffc61a') +
    at(20, 20, 0.5, skull()) + pa('M8 18Q8 4 20 4Q32 4 32 18Z', 'blue', { t: 'd' }) + ci(20, 4, 3.4, 'yellow', { g: 0 }),
  frost: () => [[32, 4, 0], [16, 10, -30], [48, 10, 30]].map(([x, y, r]) => g(`rotate(${r} ${x} ${y + 10})`, pa(`M${x} ${y}L${x + 5} ${y + 12}L${x} ${y + 18}L${x - 5} ${y + 12}Z`, 'cyan', { sw: 2 }))).join('') +
    at(32, 38, 0.76, skull({ c: 'ice', p: '#22cdf0' })) + sp(56, 52, 4.5, '#c2faff') + sp(8, 50, 3.5, '#c2faff'),
  // v6 skeleton crew
  archer: () => ln('M50 6Q64 32 50 58', 4.4, '#8a5a2b') + ln('M50 6L50 58', 1.4, '#fff') + ln('M10 32H54', 2.4, '#8a5a2b') + pa('M54 28L62 32L54 36Z', 'steel', { sw: 1.8 }) + pa('M8 27L14 32L8 37L12 32Z', 'red', { sw: 1.6 }) +
    at(28, 34, 0.7, skull({ eye: 'angry', p: '#93e62e' })) + pa('M12 30Q12 8 28 8Q44 8 44 30Q36 18 28 18Q20 18 12 30Z', 'lime', { t: 'd' }),
  bomber: () => ci(40, 40, 18, 'dark', { t: 'd' }) + hl(32, 32, 4, 2.4, -40, 0.8) + ln('M48 24Q52 14 58 12', 3, '#8a5a2b') + pa(star(58, 10, 5), 'yellow', { sw: 1.6 }) +
    at(20, 28, 0.62, skull({ eye: 'angry', p: '#ff3d55' })) + pa('M6 22Q20 10 34 22L32 26Q20 18 8 26Z', 'red', { sw: 2 }),
  digger: () => ln('M48 10L36 46', 4, '#8a5a2b') + pa('M30 42L42 46L38 60L26 56Z', 'steel', { t: 'v', sw: 2.2 }) + at(26, 36, 0.72, skull({ p: '#ffd21f' })) +
    pa('M8 30Q8 10 26 10Q44 10 44 30Z', 'yellow', { t: 'd' }) + pa('M4 28H48V33H4Z', 'yellow', { t: 'v' }) + ci(26, 18, 4, 'white', { sw: 1.8 }) + os2('M26 10V4M18 12L14 8M34 12L38 8', 2, '#fff7a8'),
  rider: () => g('translate(0 8)', hound()) + at(30, 16, 0.42, skull({ eye: 'angry', p: '#ff3d55' })) + pa('M18 16Q10 22 8 32L20 24Z', 'red', { sw: 1.8 }) + ln('M40 10L58 2', 3, '#d8dde6'),
  hopper: () => os2('M20 44L44 47L20 51L44 54L20 57L44 60', 3, '#b4c4ea') + at(32, 26, 0.68, skull({ eye: 'angry', p: '#93e62e' })) + ln('M6 40Q4 34 8 30M58 40Q60 34 56 30', 2.6),
  shroom: () => shroom(),
  ghost: () => ghost() + os2('M58 22Q61 28 58 34M6 22Q3 28 6 34', 2.4, '#fff'),
  bat: () => bat() + sp(56, 50, 4) + sp(8, 50, 3),
  mole: () => mole(),
  beetle: () => beetle(),
  pumpkin: () => pumpkinB() + pa('M16 37L23 27L28 37Z', 'yellow', { sw: 2.2 }) + pa('M48 37L41 27L36 37Z', 'yellow', { sw: 2.2 }) + pa('M30 41L32 37.5L34 41Z', 'yellow', { sw: 1.8 }) +
    pa('M15 44Q32 52 49 44Q47 54 38 56L36 51.5L32 55L28 51.5L26 56Q17 54 15 44Z', 'yellow', { sw: 2.2 }),
  slime: () => slimeB() + `<ellipse cx="24" cy="42" rx="3.4" ry="4.6" fill="${NV}" stroke="none"/><ellipse cx="40" cy="42" rx="3.4" ry="4.6" fill="${NV}" stroke="none"/>` + dot(23, 40.4, 1.3, '#fff') + dot(39, 40.4, 1.3, '#fff') + ln('M28 50Q32 53 36 50', 2.4) + ci(46, 22, 3, 'lime', { sw: 2 }) + sp(54, 10, 4),
  hand: () => hand(),
  mimic: () => mimic(),
  brute: () => pa('M14 22Q4 18 4 6Q12 12 18 14Z', 'white', { t: 'd' }) + pa('M50 22Q60 18 60 6Q52 12 46 14Z', 'white', { t: 'd' }) + at(32, 38, 0.8, skull({ eye: 'angry', p: '#ff3d55' })) +
    pa('M10 32Q10 10 32 10Q54 10 54 32Z', 'dark', { t: 'd' }) + pa('M8 28H56V34H8Z', 'gold', { t: 'v', sw: 2.6 }) + dot(16, 31, 1.3) + dot(32, 31, 1.3) + dot(48, 31, 1.3) + hl(20, 17, 5, 2, -30, 0.7) + hl(9, 10, 1.2, 3, 30, 0.9) + hl(55, 10, 1.2, 3, -30, 0.9),
});

export const MOD_ICONS = live({
  swarm: () => [[16, 15], [46, 13], [31, 32], [13, 48], [50, 46], [31, 55]].map(([x, y], i) => at(x, y, 0.34, skull({ p: i % 2 ? '#ff3d55' : '#59f3ff', eye: i % 2 ? 'angry' : 0 }))).join(''),
  giants: () => at(26, 36, 0.8, skull({ eye: 'angry', p: '#ff8a1a' })) + arrowUp(52, 22, 0.5),
  speedy: () => os2('M4 22H16M2 34H14M6 46H16', 3.4, '#ffd21f') + at(38, 34, 0.8, skull({ eye: 'angry', p: '#ff3d55' })),
  gold: () => coin(20, 48, 10) + coin(42, 48, 10) + coin(31, 30, 11) + sp(54, 12, 5.5) + sp(10, 16, 4),
  armored: () => pa('M32 4L56 12V30Q56 50 32 60Q8 50 8 30V12Z', 'blue', { t: 'd' }) + pa('M32 11L49 17V30Q49 45 32 53Z', 'cyan', { ns: 1, op: 0.5 }) + pa(star(32, 31, 11), 'yellow', { sw: 2.6 }) + hl(17, 18, 2.4, 6, 20, 0.9),
  chaos: () => g('rotate(-14 22 40)', rr(8, 26, 28, 28, 7, 'white', { t: 'd' }) + dot(15, 33, 2.6) + dot(22, 40, 2.6) + dot(29, 47, 2.6) + hl(14, 30, 4, 1.4, 0, 0.9)) +
    g('rotate(18 44 22)', rr(32, 10, 24, 24, 6, 'red', { t: 'd' }) + dot(38, 16, 2.4, '#fff') + dot(50, 16, 2.4, '#fff') + dot(38, 28, 2.4, '#fff') + dot(50, 28, 2.4, '#fff') + hl(38, 13, 3, 1.2, 0, 0.9)) + sp(56, 52, 4.5) + sp(8, 10, 3.5),
});

// ---------- v8: rendered 3D icons (blender/icons3d.py -> tools/icons3d_pack.py -> icons3d.js) ----------
// Where a Blender render exists it replaces the SVG drawing; everything else keeps its SVG.
const img3d = u => `<img class="i3d" src="${u}" alt="" draggable="false">`;
function with3D(svg, extra = [], pre = '') {
  const o = {};
  for (const k of [...Object.keys(svg), ...extra]) Object.defineProperty(o, k, { enumerable: true, get: () => (I3D[pre + k] ? img3d(I3D[pre + k]) : svg[k] || '') });
  return Object.freeze(o);
}
export const ICONS = with3D(ICONS_SVG, ['crush', 'archers', 'catapult']);
export const HUD_ICONS = with3D(HUD_ICONS_SVG, ['coin']);
export const CASTLE_ICONS = with3D(CASTLE_ICONS_SVG, ['walls']);
export const ENEMY_ICONS = with3D(ENEMY_ICONS_SVG, ['halfbones', 'magma', 'twin', 'titan', 'spook', 'stilts', 'trick', 'ruby', 'emerald', 'sapphire', 'amethyst', 'diamond', 'grappler', 'tyrant', 'warden', 'ringer', 'umbrella', 'rocket', 'shadow', 'shrinker', 'lodestone'], 'e_');   // rendered from the game's own models (tools/enemy-icons.js)
export const coin3d = () => I3D.coin;
