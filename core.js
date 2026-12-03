'use strict';
/* Crows Player — mobile companion. Game content comes from data.js (player-safe: Rules + Characters booklets, item cards, pregens). */
const D = window.CROWS_DATA;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const strip = s => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const norm = s => strip(s).toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
const uid = () => Math.random().toString(36).slice(2, 9);
function rnd(n) { const a = new Uint32Array(1); crypto.getRandomValues(a); return 1 + (a[0] % n); }
const signed = n => (n >= 0 ? '+' : '−') + Math.abs(n);

/* ---------------- dice ---------------- */
function rollExpr(expr) {
  const e = String(expr).replace(/\s+/g, '').toLowerCase();
  if (!/^[0-9d+\-]+$/.test(e)) return null;
  let total = 0; const parts = [];
  for (const m of e.matchAll(/([+-]?)(\d*)d(\d+)|([+-]?)(\d+)/g)) {
    if (m[3]) { const n = +(m[2] || 1), f = +m[3], sg = m[1] === '-' ? -1 : 1; const rs = []; for (let i = 0; i < Math.min(n, 100); i++) rs.push(rnd(f)); total += sg * rs.reduce((a, b) => a + b, 0); parts.push(`${m[1] || ''}${n}d${f}[${rs.join(',')}]`); }
    else if (m[5]) { const v = +m[5] * (m[4] === '-' ? -1 : 1); total += v; parts.push((v < 0 ? '' : '+') + v); }
  }
  return { total, text: parts.join(' ') };
}
const TIER_LBL = { 1: '≤11', 2: '12–16', 3: '17+' };
function tierOf(total) { return total <= 11 ? 1 : total <= 16 ? 2 : 3; }
function netEdges(e, b) {
  e = Math.min(e, 2); b = Math.min(b, 2);
  if (e && b) { if (e === 2 && b === 1) return { add: 2, shift: 0, txt: 'edge' }; if (b === 2 && e === 1) return { add: -2, shift: 0, txt: 'bane' }; return { add: 0, shift: 0, txt: 'edges and banes cancel' }; }
  if (e === 2) return { add: 0, shift: 1, txt: 'double edge' }; if (e === 1) return { add: 2, shift: 0, txt: 'edge' };
  if (b === 2) return { add: 0, shift: -1, txt: 'double bane' }; if (b === 1) return { add: -2, shift: 0, txt: 'bane' };
  return { add: 0, shift: 0, txt: '' };
}
// one test: returns everything needed to show it and to upgrade it with Effort later
function doTest({ mod = 0, edges = 0, banes = 0, bonus = 0, label = 'Test', charKey = '' }) {
  const a = rnd(10), b = rnd(10), nat = a + b, ne = netEdges(edges, banes);
  const total = nat + mod + bonus + ne.add;
  let tier = Math.max(1, Math.min(3, tierOf(total) + ne.shift));
  const crit = nat >= 19, doom = nat <= 3;
  if (crit) tier = 3; if (doom) tier = 1;
  return { a, b, nat, mod, bonus, ne, total, tier, crit, doom, label, charKey, effort: false };
}
function testLine(r) {
  return `[${r.a}, ${r.b}]${r.mod ? ` ${signed(r.mod)}${r.charKey ? ' ' + r.charKey : ''}` : ''}${r.bonus ? ` ${signed(r.bonus)}` : ''}${r.ne.add ? ` ${r.ne.add > 0 ? '+2 edge' : '−2 bane'}` : ''} = <b>${r.total}</b>${r.ne.shift ? ` · ${r.ne.txt}` : ''}${r.effort ? ' · +1 tier (Effort)' : ''}`;
}
function tierBadge(r) { return `<span class="tierlbl t${r.tier}">Tier ${r.tier}</span>${r.crit ? ' <span class="crit">CRIT</span>' : ''}${r.doom ? ' <span class="doom">DOOM</span>' : ''}`; }

/* ---------------- indexes ---------------- */
const ITEM = {}, ITEM_BY_NAME = {}, TBL = {}, HEAD = {};
D.items.forEach(c => { ITEM[c.id] = c; ITEM_BY_NAME[norm(c.name)] = ITEM_BY_NAME[norm(c.name)] || c; });
D.tables.forEach(t => { TBL[t.gid] = t; });
const CHAPTERS = {};
for (const [key, bk] of Object.entries(D.books)) {
  const ch = []; let cur = { start: 0, title: bk.title };
  bk.blocks.forEach((b, i) => { if (b.t === 'h') { HEAD[b.id] = { book: key, i, b }; if (b.lvl === 1) { if (i > 0) { cur.end = i; ch.push(cur); } cur = { start: i, title: b.text, id: b.id }; } } });
  cur.end = bk.blocks.length; ch.push(cur); CHAPTERS[key] = ch;
}
function sectionBlocks(book, i) { const bl = D.books[book].blocks, h = bl[i]; const out = [h]; for (let j = i + 1; j < bl.length; j++) { if (bl[j].t === 'h' && bl[j].lvl <= h.lvl) break; out.push(bl[j]); } return out; }
const CONDS = {};
(() => {
  let on = false, cur = null;
  for (const b of D.books.rules.blocks) {
    if (b.t === 'h' && b.lvl === 1) { on = b.text === 'Conditions'; cur = null; continue; }
    if (!on) continue;
    if (b.t === 'h') { cur = b.text.toLowerCase(); CONDS[cur] = { id: b.id, text: '' }; } else if (cur && b.t === 'p') CONDS[cur].text += strip(b.text) + ' ';
  }
})();
const COND_NAMES = ['blessed', 'grabbed', 'prone', 'vulnerable', 'weakened', 'unconscious'];

const EXPERTISES = {
  General: [['Alchemy', 'Make and know about potions, poisons, and bombs'], ['Athletics', 'Climb, jump, and swim'], ['Blacksmithing', 'Make and know about metal tools, armor, and weapons'], ['Enchanting', 'Make and know about magic items'], ['Endurance', 'Stay in strenuous physical or mental activity for a long time'], ['Gymnastics', 'Move across unsteady or narrow surfaces; tumble'], ['Handle Pet', 'Interact with pets'], ['Historical Lore', 'Know about significant past events'], ['Lift', 'Pick up, carry, and throw heavy objects'], ['Magic Lore', 'Know about magical places, spells, items, and phenomena'], ['Monster Lore', 'Know monster ecology, strengths, and weaknesses'], ['Nature Lore', 'Know about natural flora, fauna, and weather'], ['Navigate', 'Travel without getting lost'], ['Religious Lore', 'Know about religious mythology and practices'], ['Search', 'Search an environment for important details and items'], ['Stealth', 'Hide and sneak'], ['Thievery', 'Disable mechanical devices, open locks, pick pockets, sleight of hand']],
  Weapon: [['Bashing', 'Attack with bashing weapons'], ['Bow', 'Attack with bow weapons'], ['Chopping', 'Attack with chopping weapons'], ['Slashing', 'Attack with slashing weapons'], ['Stabbing', 'Attack with stabbing weapons'], ['Unarmed', 'Attack with natural weapons']],
  Spellcasting: [['Alteration', 'Cast alteration spells'], ['Benefaction', 'Cast benefaction spells'], ['Conjuration', 'Cast conjuration spells'], ['Elemental', 'Cast elemental spells'], ['Illusion', 'Cast illusion spells'], ['Necromancy', 'Cast necromancy spells']],
};
const EXP_DESC = {}; for (const g of Object.values(EXPERTISES)) for (const [n, d] of g) EXP_DESC[n] = d;
const ALL_EXP = Object.keys(EXP_DESC);

/* ---------------- weapon qualities (Characters booklet) ---------------- */
const QUAL = {};
(() => {
  const bl = D.books.chars.blocks; const i = bl.findIndex(b => b.t === 'h' && b.text === 'Weapon Qualities'); if (i < 0) return;
  let last = null;
  for (let j = i + 1; j < bl.length && bl[j].t !== 'h'; j++) {
    const b = bl[j]; if (b.t !== 'p') continue;
    const m = b.text.match(/^•\s*<b>([^<:]+?)(?:\s+X)?:<\/b>\s*(.*)$/);
    if (m) { last = m[1].trim(); QUAL[last.toLowerCase()] = strip(m[2]); } else if (last && !/^A weapon/.test(b.text)) QUAL[last.toLowerCase()] += ' ' + strip(b.text);
  }
})();

/* ---------------- text formatting & rule links ---------------- */
const TNAME_RE = new RegExp('\\b(' + D.tables.map(t => t.name).filter(n => n.length >= 9).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'g');
const TBL_BY_NAME = {}; D.tables.forEach(t => TBL_BY_NAME[t.name] = t);
const RULE_TERMS = [
  [/\bLight\s+\d+\/\d+/, 'rules-light'], [/\b(?:bright light|dim light|darkness)\b/i, 'rules-light'],
  [/\bP dam\b/, 'rules-piercing-damage'], [/\bAD\b/, 'rules-armor-defense'], [/\bUD\b/, 'rules-equipment-usage-dice'], [/\busage dice\b/i, 'rules-usage-dice'],
  [/\b(?:Useless|Refuel|Activate)\b/, 'rules-equipment-usage-dice'],
  [/\b[Mm]aneuvers?\b/, 'rules-maneuvers'], [/\b[Rr]eactions?\b/, 'rules-reactions'], [/\b[Aa]ctions?\b/, 'rules-actions'],
  [/\b(?:Melee|Ranged) \d+(?:\/Ranged \d+)?/, 'rules-making-attacks'], [/\bAttack\b/, 'rules-making-attacks'],
  [/\bRRs?\b/, 'rules-resistance-rolls'], [/\b(?:double edge|double bane|edges?|banes?)\b/, 'rules-edges-and-banes'],
  [/\b(?:crits?|dooms?)\b/, 'rules-crits-and-dooms'], [/\bEffort\b/, 'rules-effort-expertise'], [/\bexpertises?\b/, 'rules-effort-expertise'],
  [/\bwounds?\b/, 'rules-wounds'], [/\bStamina\b/, 'rules-stamina'],
  [/\b(?:[Vv]ertical )?(?:[Pp]ush|[Ss]lide) \d+/, 'rules-forced-movement'], [/\bteleport(?:s|ed|ing)?\b/i, 'rules-teleporting'],
  [/\bdifficult terrain\b/i, 'rules-difficult-terrain'], [/\bopportunity attacks?\b/i, 'rules-opportunity-attack'],
  [/\bcounters?\b/, 'rules-counter'], [/\bflank(?:s|ing)?\b/, 'rules-flanking'], [/\bhigh ground\b/, 'rules-high-ground'],
  [/\bcover\b/, 'rules-cover'], [/\bline of effect\b/i, 'rules-line-of-effect'], [/\b(?:hidden|hide|sneak)\b/, 'rules-hide-and-sneak'],
  [/\b(?:Aura|Cube) \d+|\bLine \d+ ?× ?\d+/, 'rules-area-of-effect'], [/\bmagic item slots?\b|\bwearable\b/i, 'rules-magic-item-slots'],
  [/\bsummon(?:s|ed)?\b/i, 'rules-summoned-creatures'], [/\bbacklash(?:es)?\b/i, 'rules-magic-backlashes'],
  [/\b(?:blessed|grabbed|prone|vulnerable|unconscious|weakened)\b/i, 'COND'],
];
const RULE_RE = new RegExp(RULE_TERMS.map(t => '(?:' + t[0].source + ')').join('|'), 'g');
const RULE_TIP = {};
function ruleTip(id) {
  if (RULE_TIP[id] != null) return RULE_TIP[id];
  const h = HEAD[id]; let t = '';
  if (h) { const bl = D.books[h.book].blocks; for (let j = h.i + 1; j < bl.length && t.length < 240; j++) { if (bl[j].t === 'h' && t) break; if (bl[j].t === 'p') t += strip(bl[j].text) + ' '; } }
  return RULE_TIP[id] = t.trim().slice(0, 260) + (t.length > 260 ? '…' : '');
}
function ruleIdFor(m) { for (const [re, id] of RULE_TERMS) if (new RegExp('^(?:' + re.source + ')$', re.flags.replace('g', '')).test(m)) return id === 'COND' ? 'rules-' + m.toLowerCase() : id; return null; }
function rlink(text, id, tip) { return HEAD[id] ? `<span class="rlink" data-h="${id}" title="${esc(tip ?? ruleTip(id))}">${text}</span>` : text; }
const WEAPON_TYPES = ['bashing', 'bow', 'chopping', 'slashing', 'stabbing', 'unarmed'];
function qualityLinks(inner) {
  const parts = inner.split(/(,\s*)/); let any = false;
  const out = parts.map(p => {
    const key = p.trim().replace(/\s+(?:\d+|X)$/, '').toLowerCase();
    if (!key || /^,/.test(p)) return p;
    if (WEAPON_TYPES.includes(key) && HEAD['chars-weapon-types']) { any = true; return rlink(p, 'chars-weapon-types', 'Weapon type: decides which weapon expertise applies.'); }
    if (QUAL[key] && HEAD['chars-weapon-qualities']) { any = true; return rlink(p, 'chars-weapon-qualities', QUAL[key]); }
    return p;
  });
  return any ? out.join('') : null;
}
function mapText(html, fn) {
  const parts = String(html).split(/(<[^>]+>)/); let depth = 0;
  for (let i = 0; i < parts.length; i++) { const p = parts[i]; if (p.startsWith('<')) { if (/^<span\b/.test(p)) depth++; else if (p === '</span>' && depth) depth--; continue; } if (!depth && p) parts[i] = fn(p); }
  return parts.join('');
}
function ruleLinkHTML(html) {
  let s = String(html).replace(/<i>([^<]+)<\/i>/g, (m, inner) => { const q = qualityLinks(inner); return q ? `<i>${q}</i>` : m; });
  return mapText(s, t => t.replace(RULE_RE, m => { const id = ruleIdFor(m); return id ? rlink(m, id) : m; }));
}
function fmt(html, opts = {}) {
  if (!html) return '';
  let first = true;
  let s = String(html).replace(/<g>\s*(\d)\s*<\/g>/g, (m, n) => { const o = (first ? '' : '<br>') + `<span class="g g${n}">${TIER_LBL[n] || n}</span>`; first = false; return o; });
  if (!opts.noTables) s = mapText(s, t => t.replace(TNAME_RE, m => TBL_BY_NAME[m] && TBL_BY_NAME[m].gid !== opts.selfTable ? `<span class="tlink" data-t="${TBL_BY_NAME[m].gid}">${m}</span>` : m));
  s = s.replace(/<b>([^<]{3,48})<\/b>/g, (m, inner) => { const k = norm(inner).replace(/^(a|an|the|\d+)\s+/, '').replace(/[.,:;]$/, ''); const it = ITEM_BY_NAME[k] || ITEM_BY_NAME[k.replace(/s$/, '')]; return it ? `<b><span class="ilink" data-i="${it.id}">${inner}</span></b>` : m; });
  if (opts.rules !== false) s = ruleLinkHTML(s);
  return s;
}
function isHeaderRow(r) { return r[0].startsWith('<b>') && r.every(c => c === '' || c.startsWith('<b>')); }
function parseRange(c) { const s = strip(c).replace(/[–—]/g, '-').replace(/\s/g, '').replace(/orlower|orless/i, ''); const m = s.match(/^(-?\d+)(?:-(-?\d*))?(\+)?$/); if (!m) return null; const a = +m[1]; if (m[3]) return [a, 999]; return [a, m[2] ? +m[2] : a]; }
function tableHTML(b) {
  const g = b.group, t = g ? TBL[g] : null;
  return `<table${g ? ` data-g="${g}"` : ''}>` + b.rows.map((r, ri) => {
    if (ri === 0 && isHeaderRow(r)) return '<tr>' + r.map((c, ci) => ci === 0 && t && !b.cont ? `<th><button class="rollbtn" data-g="${g}">🎲 ${esc(strip(c).replace(/\+$/, '').trim())}</button></th>` : `<th>${fmt(c, { rules: false })}</th>`).join('') + '</tr>';
    let attr = ''; if (t) { const rg = parseRange(r[0]); if (rg) attr = t.two ? ` data-lo="${rg[0]}" data-b="${strip(r[1])}"` : ` data-lo="${rg[0]}" data-hi="${rg[1]}"`; }
    return `<tr${attr}>` + r.map(c => `<td>${fmt(c, { selfTable: g, rules: false })}</td>`).join('') + '</tr>';
  }).join('') + '</table>';
}
function tierHTML(b) { return `<div class="tiers">${b.roll ? `<div class="rollh">${esc(b.roll)}</div>` : ''}${b.cells.map((c, i) => `<div class="c c${i + 1}"><span class="h">${TIER_LBL[i + 1]}</span>${fmt(c, { rules: false })}</div>`).join('')}</div>`; }
function blocksHTML(blocks) {
  return blocks.map(b => b.t === 'h' ? `<h${Math.min(5, b.lvl + 1)} id="${b.id}">${esc(b.text)}<span class="pg">p.${b.page}</span></h${Math.min(5, b.lvl + 1)}>` : b.t === 'p' ? `<p>${fmt(b.text, { rules: false })}</p>` : b.t === 'tier' ? tierHTML(b) : tableHTML(b)).join('');
}
function rollTable(gid, mod = 0) {
  const t = TBL[gid]; if (!t) return null;
  let res, label;
  if (t.two) { const a = rnd(6), b = rnd(6); res = t.rows.find(r => r.r[0] === a && strip(r.c[0]) === String(b)); label = `d6 ${a} / d6 ${b}`; }
  else {
    const f = +t.die.replace(/^\d*d/, ''); const n = rnd(f); const v = n + mod;
    const lo = Math.min(...t.rows.map(r => r.r[0]));
    res = t.rows.find(r => v >= r.r[0] && v <= r.r[1]) || (v < lo ? t.rows[0] : t.rows[t.rows.length - 1]);
    label = `${t.die} ${n}${mod ? ` ${signed(mod)} = ${v}` : ''}`;
  }
  $$(`table[data-g="${gid}"] tr`).forEach(tr => tr.classList.remove('hit'));
  if (res) { const tr = $(t.two ? `table[data-g="${gid}"] tr[data-lo="${res.r[0]}"][data-b="${strip(res.c[0])}"]` : `table[data-g="${gid}"] tr[data-lo="${res.r[0]}"]`); if (tr) { tr.classList.add('hit'); tr.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }
  const cells = res ? res.c.filter(c => strip(c) !== '' && !(t.two && c === res.c[0])) : [];
  return { t, res, label, html: `<b>${esc(t.name)}</b> <span class="faint">(${label})</span><br>${cells.map(c => fmt(c, { selfTable: gid, rules: false })).join(' — ')}` };
}

/* ---------------- item cards ---------------- */
function slotsOf(c) { const m = (c.extra || '').match(/Occupies\s+(\d+)/i); return m ? +m[1] : 1; }
function stackOf(c) { return Math.max(1, parseInt(c.stack) || 1); }
function cardText(c) { return strip((c.body || []).map(x => x[0] === 'p' ? x[1] : (x[2] || []).join(' ')).join(' ')); }
function udOf(c) { const m = cardText(c).match(/\bUD:?\s*(\d+)\s*\(([^)]*)\)/); return m ? { n: +m[1], how: m[2] } : null; }
function isWeapon(c) { return c.cat === 'Weapon' || (/\bAttack\b/.test(cardText(c)) && /(Melee|Ranged) \d/.test(cardText(c)) && c.cat !== 'Spellbook'); }
function isShield(c) { return /shield/i.test(c.name); }
function isArmor(c) { return c.cat === 'Armor' && !isShield(c); }
function adOf(c) { const m = cardText(c).match(/\bAD:?\s*(\d+)/); return m ? +m[1] : 0; }
function weaponInfo(c) {
  const ps = (c.body || []).filter(x => x[0] === 'p').map(x => x[1]); const all = ps.join(' ');
  const range = (all.match(/<i>((?:Melee|Ranged)[^<]*)<\/i>/) || [])[1] || '';
  const attack = strip((all.match(/<b>Attack<\/b>\s*([^<]*)/) || [])[1] || '');
  const t = (c.body || []).find(x => x[0] === 'tiers');
  const quals = ps.map(p => (p.match(/<i>([^<]*)<\/i>\s*$/) || [])[1]).filter(q => q && !/^(Melee|Ranged)/.test(q)).pop() || '';
  const col = k => t ? strip(t[2][t[1].findIndex(h => h.replace(/\s/g, '') === k)] || '') : '';
  const type = (quals.split(/,\s*/).map(q => q.trim()).find(q => WEAPON_TYPES.includes(q.toLowerCase())) || '');
  return { range, attack, t2: col('12-16'), t3: col('17+'), quals, type: type ? type[0].toUpperCase() + type.slice(1).toLowerCase() : '' };
}
function spellTiers(c) { const t = (c.body || []).find(x => x[0] === 'tiers'); return t ? t[2] : []; }
const CRAFT = {};
function craftKey(n) { let k = norm(String(n).replace(/&amp;/g, '&')).replace(/\*/g, '').replace(/\s*\([^)]*\)/g, '').trim(); const m = k.match(/^(.*), (strong|greater)$/); if (m) k = m[2] + ' ' + m[1]; return k; }
(D.craft || []).forEach(r => {
  const k = craftKey(r.name); const vm = k.match(/^(fine|masterwork) (.*)$/);
  if (r.src === 'Upgraded Armor' || /armor|shield/i.test(r.name)) r.exp = r.exp || 'Blacksmithing';
  if (vm) { const base = CRAFT[vm[2]] ||= { variants: [] }; base.variants = base.variants || []; base.variants.push(Object.assign({ q: vm[1][0].toUpperCase() + vm[1].slice(1) }, r)); }
  else { const cur = CRAFT[k]; CRAFT[k] = Object.assign({ variants: cur ? cur.variants || [] : [] }, r); }
});
const CRAFT_NS = {}; for (const [k, v] of Object.entries(CRAFT)) CRAFT_NS[k.replace(/\s+/g, '')] = v;
const dash = v => !v || v === '-';
function craftFor(c) {
  if (c.cat === 'Spellbook') return null;
  const k = craftKey(c.name);
  let r = CRAFT[k] || CRAFT_NS[k.replace(/\s+/g, '')] || CRAFT[k + ' vial'];
  if (!r && (c.cat === 'Weapon' || /Quiver|Crossbow Bolts/.test(c.name))) { const bow = /\bBow\b/.test(JSON.stringify(c.body)) && !/Quiver|Bolts/.test(c.name); r = { exp: 'Blacksmithing', cx: '1', mat: bow ? '1 hickory log' : '1 iron bar', goal: '5', rule: true, variants: [] }; }
  return r || null;
}
function craftLine(r) {
  if (!r) return ''; const can = !dash(r.cx) || !dash(r.mat);
  const v = (r.variants || []).map(x => `<div>${esc(x.q)} (${esc(x.price)}): ${dash(x.cx) ? 'buy only' : `complexity ${esc(x.cx)} · ${esc(x.mat)} · goal ${esc(x.goal)}`}</div>`).join('');
  return `<div class="craft">${can ? `<b>⚒ Craft:</b> ${esc(dash(r.exp) ? '—' : r.exp)} · complexity ${esc(r.cx)} · ${esc(r.mat)} · goal ${esc(r.goal)}` : 'Not craftable — buy or find it'}${v}</div>`;
}
function itemExtra(c) { return c.rank != null ? [c.disc, c.cast, 'Rank ' + c.rank].filter(Boolean).join(' · ') : (c.extra || ''); }
function itemCardHTML(c) {
  const fo = { noTables: true };
  const body = (c.body || []).map(x => {
    if (x[0] === 'p') return `<p>${fmt(x[1], fo)}</p>`;
    const hd = x[1], cells = x[2];
    return `<div class="tiers" style="grid-template-columns:repeat(${hd.length},1fr)">${hd.map((hh, i) => `<div class="c c${hd.length === 2 ? i + 2 : i + 1}"><span class="h">${esc(hh)}</span>${fmt(cells[i] || '', fo)}</div>`).join('')}</div>`;
  }).join('');
  const ex = c.rank != null ? [c.disc ? rlink(esc(c.disc), 'rules-discipline') : '', c.cast ? rlink(esc(c.cast), 'rules-casting-time') : '', rlink('Rank ' + c.rank, 'rules-rank')].filter(Boolean).join(' · ') : esc(itemExtra(c));
  return `<div class="icard ${c.magic ? 'magic' : ''}"><div class="in">${esc(c.name)}${c.stack ? `<span class="stk">${rlink('Stack ' + esc(c.stack), 'rules-inventory-slots', 'How many of this item fit in one inventory slot.')}</span>` : ''}</div>
    ${ex ? `<div class="ex">${ex}</div>` : ''}${body}<div class="pr">${c.cat ? esc(c.cat) + ' · ' : ''}${esc(c.price || '—')}</div>${craftLine(craftFor(c))}</div>`;
}
function findItem(name) {
  let k = norm(name).replace(/\s+book\s+r\s*\d.*$/, '').replace(/^(an?|the|extra)\s+/, '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
  if (ITEM_BY_NAME[k]) return ITEM_BY_NAME[k];
  const sing = k.replace(/s$/, ''); if (ITEM_BY_NAME[sing]) return ITEM_BY_NAME[sing];
  const words = k.split(/\s+/).map(w => w.replace(/s$/, ''));
  return D.items.find(c => { const nw = norm(c.name).split(/\s+/).map(w => w.replace(/s$/, '')); return words.every(w => nw.includes(w)); }) || null;
}

/* ---------------- backgrounds & traits (parsed from the Characters booklet) ---------------- */
const BACKGROUNDS = [];
(() => {
  const bl = D.books.chars.blocks; let i = bl.findIndex(b => b.id === 'chars-backgrounds-2'); if (i < 0) return;
  let cur = null;
  for (let j = i + 1; j < bl.length; j++) {
    const b = bl[j];
    if (b.t === 'h' && b.lvl <= 2) break;
    if (b.t === 'h' && b.lvl === 3) { cur = { name: b.text, id: b.id, desc: '' }; BACKGROUNDS.push(cur); continue; }
    if (!cur || b.t !== 'p') continue;
    const t = strip(b.text); const m = t.match(/^(Characteristic at 2|Stamina|Trait|Expertises|Equipment):\s*(.*)$/);
    if (m) cur[{ 'Characteristic at 2': 'at2', Stamina: 'stamina', Trait: 'trait', Expertises: 'exp', Equipment: 'equip' }[m[1]]] = m[2].trim();
    else if (!cur.desc) cur.desc = t;
  }
})();
const BG_BY_NAME = {}; BACKGROUNDS.forEach(b => BG_BY_NAME[b.name] = b);
const TREES = [], TRAITS = {}, TRAIT_BY_NAME = {};
(() => {
  const bl = D.books.chars.blocks; const i = bl.findIndex(b => b.id === 'chars-trait-trees'); if (i < 0) return;
  let tree = null, tr = null, chain = -1;
  for (let j = i + 1; j < bl.length; j++) {
    const b = bl[j];
    if (b.t === 'h' && b.lvl <= 2) break;
    if (b.t === 'h' && b.lvl === 3) { tree = { name: b.text, id: b.id, desc: '', chains: [] }; TREES.push(tree); tr = null; chain = -1; continue; }
    if (!tree) continue;
    if (b.t === 'h' && b.lvl >= 4) { tr = { id: b.id, name: b.text, tree: tree.name, cost: 0, starting: false, html: '' }; continue; }
    if (b.t === 'p' && tr && !tr.cost) {
      const m = strip(b.text).match(/^XP Cost:\s*([\d,]+)\s*(\(Starting\))?/);
      if (m) { tr.cost = +m[1].replace(/,/g, ''); tr.starting = !!m[2]; if (tr.starting || chain < 0) { chain++; tree.chains[chain] = []; } tr.chain = chain; tr.pos = tree.chains[chain].length; tree.chains[chain].push(tr); TRAITS[tr.id] = tr; TRAIT_BY_NAME[norm(tr.name)] = tr; continue; }
    }
    if (tr && tr.cost) tr.html += b.t === 'p' ? `<p>${b.text}</p>` : b.t === 'tier' ? tierHTML(b) : b.t === 'table' ? tableHTML(b) : '';
    else if (!tr && b.t === 'p') tree.desc += strip(b.text) + ' ';
  }
})();
function traitByLabel(label) {
  const s = String(label).replace(/^[^:]*:\s*/, ''); const k = norm(s);
  return TRAIT_BY_NAME[k] || Object.values(TRAITS).find(t => norm(t.name).replace(/[^a-z]/g, '') === k.replace(/[^a-z]/g, '')) || Object.values(TRAITS).find(t => { const a = norm(t.name).replace(/[^a-z]/g, ''), b = k.replace(/[^a-z]/g, ''); return a.length > 5 && (a.replace(/ie|ei/g, '') === b.replace(/ie|ei/g, '')); }) || null;
}

/* ---------------- levels ---------------- */
const LEVELS = [[0, 2, false], [100, 2, false], [500, 2, false], [1250, 3, false], [2250, 3, true], [3500, 3, false], [5000, 4, true], [8000, 4, false], [15000, 4, true], [30000, 5, true]];
function levelOf(txp) { txp = +txp || 0; if (txp >= 30000) return 10 + Math.floor((txp - 30000) / 30000); let l = 1; LEVELS.forEach((x, i) => { if (txp >= x[0]) l = i + 1; }); return l; }
function nextLevelAt(txp) { const l = levelOf(txp); return l < 10 ? LEVELS[l][0] : 30000 * (l - 8); }
function effortForLevel(l) { return l >= 10 ? 5 : LEVELS[l - 1][1]; }
function charIncreaseAt(l) { return l >= 10 || (LEVELS[l - 1] && LEVELS[l - 1][2]); }
