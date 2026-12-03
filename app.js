'use strict';
/* Crows Player — screens. Requires core.js. */

/* ---------------- state & saves ---------------- */
const KEY = 'crowsPlayer.v1';          // never change: this is where players' saves live
const BACKUP_KEY = 'crowsPlayer.backup';
const SAVE_VERSION = 1;
const DEFAULT = () => ({ v: SAVE_VERSION, chars: [], active: null, log: [], lastExport: 0, roll: { edges: 0, banes: 0, bonus: 0, ch: 'A' } });
function migrate(s) { s.v = SAVE_VERSION; return s; }  // only ever ADD fields here
function load() {
  let raw = null, s = null;
  try { raw = localStorage.getItem(KEY); s = JSON.parse(raw || 'null'); } catch (e) { s = null; }
  const d = DEFAULT();
  if (!s) { if (raw) try { localStorage.setItem(KEY + '.unreadable-' + Date.now(), raw); } catch (e) { } return d; }
  if ((s.v || 0) < SAVE_VERSION) { try { localStorage.setItem(BACKUP_KEY, raw); } catch (e) { } s = migrate(s); }
  for (const k in d) if (s[k] === undefined) s[k] = d[k];
  s.chars.forEach(fixChar);
  return s;
}
let S = load();
let saveT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save — storage is full or blocked.'); } }, 120); }
function newChar() {
  return { id: uid(), name: 'New crow', feature: '', background: '', A: 0, M: 0, S: 0, staMax: 5, sta: 5, speed: 5, effortMax: 2, effort: 2, effortBonus: 0,
    txp: 0, xpSpent: 0, lvlSeen: 1, exp: [], traits: [], inv: [], wounds: [], conds: [], cruelty: 0, miasma: [], coins: 0, extraBelt: 0,
    npc: '', village: '', notes: '', dead: false, created: Date.now(), source: 'manual' };
}
function fixChar(c) { const d = newChar(); for (const k in d) if (c[k] === undefined) c[k] = d[k]; return c; }
function CH() { return S.chars.find(c => c.id === S.active) || null; }

/* ---------------- log & toast ---------------- */
function toast(html, ms = 3000) { const t = document.createElement('div'); t.className = 'tt'; t.innerHTML = html; t.onclick = () => t.remove(); $('#toast').appendChild(t); setTimeout(() => t.remove(), ms); while ($('#toast').children.length > 3) $('#toast').firstChild.remove(); }
function addLog(html) { const c = CH(); S.log.unshift({ t: Date.now(), h: html, who: c ? c.name : '' }); S.log = S.log.slice(0, 80); save(); }

/* ---------------- bottom sheet ---------------- */
function openSheet(html, onBind) { $('#sheetBody').innerHTML = html; $('#sheet').hidden = false; $('#scrim').hidden = false; $('#sheet').scrollTop = 0; if (onBind) onBind($('#sheetBody')); }
function closeSheet() { $('#sheet').hidden = true; $('#scrim').hidden = true; }
function openRule(id) { const h = HEAD[id]; if (!h) return; openSheet(`<p class="muted sm">${esc(D.books[h.book].title)} · p.${h.b.page}</p><div class="content">${blocksHTML(sectionBlocks(h.book, h.i))}</div><a class="btn block" href="#/c/rules/book/${h.book}/${id}">Open in the book</a>`); }
function openItem(id) { const c = ITEM[id]; if (!c) return; openSheet(itemCardHTML(c) + (CH() ? `<button class="btn block primary" style="margin-top:12px" data-additem="${c.id}">+ Add to my gear</button>` : '')); }
function openTable(gid) { const t = TBL[gid]; if (!t) return; const bl = D.books[t.book].blocks.filter(b => b.group === gid); openSheet(`<h3>${esc(t.name)}</h3><div class="content">${bl.map(tableHTML).join('')}</div>`); }

/* ---------------- inventory model ---------------- */
const SLOT_TYPES = { hand: ['Hands', 2], belt: ['Belt', 4], magic: ['Magic items', 3], pack: ['Backpack', 10] };
function cap(c, t) { return t === 'belt' ? 4 + (+c.extraBelt || 0) : SLOT_TYPES[t][1]; }
function cardOf(e) { return e.card || ITEM[e.iid] || { name: e.name || '?', body: [] }; }
function occupied(c, t, exceptId) { const o = {}; c.inv.forEach(e => { if (e.slot && e.slot.t === t && e.id !== exceptId) for (let k = 0; k < slotsOf(cardOf(e)); k++) o[e.slot.i + k] = e; }); return o; }
function fits(c, t, i, size, exceptId) { if (i < 0 || i + size > cap(c, t)) return false; const o = occupied(c, t, exceptId); for (let k = 0; k < size; k++) if (o[i + k]) return false; return true; }
function firstFit(c, t, size, exceptId) { for (let i = 0; i + size <= cap(c, t); i++) if (fits(c, t, i, size, exceptId)) return i; return -1; }
function addEntry(c, card, qty = 1, prefer) {
  const e = { id: uid(), qty: Math.max(1, qty), slot: null };
  if (card.id && ITEM[card.id]) e.iid = card.id; else e.card = card;
  const ud = udOf(card); if (ud) { e.ud = ud.n; e.udMax = ud.n; }
  if (isArmor(card) || isShield(card)) { e.ad = adOf(card); e.adMax = e.ad; }
  // merge into an existing stack first
  const same = c.inv.find(x => x.slot && x.slot.t !== 'hand' && (x.iid ? x.iid === e.iid : x.card && e.card && x.card.name === e.card.name) && x.qty < stackOf(card) && !x.ud);
  if (same && !ud) { const room = stackOf(card) - same.qty; const add = Math.min(room, e.qty); same.qty += add; e.qty -= add; if (!e.qty) return same; }
  // split anything bigger than one stack
  while (e.qty > stackOf(card)) { const extra = Math.min(stackOf(card), e.qty - stackOf(card)); e.qty -= extra; addEntry(c, card, extra, prefer); }
  c.inv.push(e); autoPlace(c, e, prefer); return e;
}
function autoPlace(c, e, prefer) {
  const card = cardOf(e), size = slotsOf(card);
  const order = prefer ? [prefer] : isShield(card) ? ['hand', 'pack', 'belt'] : isWeapon(card) && size === 1 ? ['hand', 'belt', 'pack'] : isWeapon(card) ? ['hand', 'pack'] : /^(Torch|Lantern|Candle)$/.test(card.name) ? ['belt', 'pack'] : card.cat === 'Spellbook' ? ['belt', 'pack'] : ['pack', 'belt'];
  for (const t of [...order, 'pack', 'belt']) {
    if (t === 'hand' && e.qty > 1) continue;
    const i = firstFit(c, t, size, e.id); if (i >= 0) { e.slot = { t, i }; if (isArmor(card) && t === 'pack' && !c.inv.some(x => x.worn)) e.worn = true; return true; }
  }
  e.slot = null; return false;
}
function woundAt(c, i) { return c.wounds.find(w => w.slot === i); }
function speedNow(c) { const o = occupied(c, 'pack'); const pen = c.wounds.filter(w => o[w.slot]).length; return Math.max(0, (+c.speed || 5) - pen); }
function adSources(c) { return c.inv.filter(e => ((e.worn && isArmor(cardOf(e))) || (isShield(cardOf(e)) && e.slot && e.slot.t === 'hand'))); }
function adNow(c) { return adSources(c).reduce((a, e) => a + (+e.ad || 0), 0); }
function adMaxNow(c) { return adSources(c).reduce((a, e) => a + (+e.adMax || 0), 0); }
function addWound(c, kind = 'normal') {
  const o = occupied(c, 'pack');
  const free = [...Array(10).keys()].filter(i => !woundAt(c, i));
  if (!free.length) return false;
  const pick = free.find(i => !o[i]) ?? free[0];
  c.wounds.push({ slot: pick, kind });
  if (c.wounds.length >= 10) { c.dead = true; }
  return true;
}
function removeWound(c, pref) {
  if (!c.wounds.length) return;
  const o = occupied(c, 'pack');
  let w = (pref && c.wounds.find(x => x.kind === pref)) || c.wounds.find(x => o[x.slot] && x.kind === 'normal') || c.wounds.find(x => x.kind === 'normal') || c.wounds[0];
  c.wounds = c.wounds.filter(x => x !== w);
}
function takeDamage(c, n, piercing) {
  const parts = [];
  if (!piercing) for (const e of adSources(c).sort((a, b) => isShield(cardOf(b)) - isShield(cardOf(a)))) { if (!n) break; const a = Math.min(+e.ad || 0, n); if (a) { e.ad -= a; n -= a; parts.push(`${cardOf(e).name} AD −${a}`); } }
  const s = Math.min(+c.sta || 0, n); c.sta -= s; n -= s; if (s) parts.push(`Stamina −${s}`);
  let w = 0; while (n > 0 && addWound(c)) { n--; w++; }
  if (w) parts.push(`<b>${w} wound${w > 1 ? 's' : ''}</b>`);
  return parts.join(', ') || 'no effect';
}

/* ---------------- routing ---------------- */
const V = {};
let backTo = null;
function setTitle(t, back) { $('#title').textContent = t; backTo = back || null; $('#back').hidden = !back; }
function route() {
  closeSheet();
  const h = decodeURIComponent(location.hash.slice(2) || '');
  const [a, ...rest] = h.split('/');
  const c = CH();
  let tab = null;
  if (a === 'c' && c) { tab = rest[0] || 'sheet'; (V[tab] || V.sheet)(rest.slice(1)); }
  else if (a === 'new') V.newChoice();
  else if (a === 'build') V.build();
  else if (a === 'pregens') V.pregens(rest);
  else if (a === 'edit' && c) V.edit();
  else V.home();
  document.body.classList.toggle('notabs', !tab);
  $('#tabs').hidden = !tab;
  $$('#tabs a').forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
  window.scrollTo(0, 0);
}

/* ---------------- home: pick or create ---------------- */
V.home = () => {
  setTitle('Crows');
  if (!S.chars.length) {
    $('#main').innerHTML = `<h1>Welcome, crow</h1><p class="muted">Your character sheet, gear, dice and the rules, made for your phone. Everything saves on this device.</p>
      <a class="btn primary block" href="#/new" style="margin-top:16px">+ Create a character</a>
      <p class="sm muted" style="margin-top:18px">Have a save file from another device? <label class="rlinkish" style="color:var(--link)">Import it<input type="file" id="impHome" accept=".json,application/json" hidden></label></p>`;
    bindImport($('#impHome')); return;
  }
  const lv = c => levelOf(c.txp);
  $('#main').innerHTML = `<h1>Your crows</h1>
    ${S.chars.map(c => `<div class="charcard ${c.dead ? 'dead' : ''}" data-pick="${c.id}"><div class="av">${esc((c.name || '?')[0].toUpperCase())}</div><div class="sp"><b>${esc(c.name)}</b>${c.id === S.active ? ' <span class="badge">active</span>' : ''}${c.dead ? ' <span class="badge">dead</span>' : ''}<div class="sm muted">${esc(c.background || 'No background')} · Level ${lv(c)} · ${(+c.txp || 0).toLocaleString()} TXP</div></div><span class="faint">›</span></div>`).join('')}
    <a class="btn primary block" href="#/new" style="margin-top:6px">+ Create new</a>`;
  $$('[data-pick]').forEach(x => x.onclick = () => { S.active = x.dataset.pick; save(); location.hash = '#/c/sheet'; });
};
V.newChoice = () => {
  setTitle('New character', S.chars.length ? '#/' : null);
  $('#main').innerHTML = `<h1>Create a character</h1><p class="muted">Pick how to start. You can edit anything afterwards.</p>
    <a class="choice" href="#/build"><b>🎲 Guided builder</b><span class="muted sm">Roll a background, set characteristics, name your crow, and get your starting gear placed in your slots.</span></a>
    <a class="choice" href="#/pregens"><b>📄 Pregenerated</b><span class="muted sm">Pick one of the 18 ready-made crows (level 4, 7 or 10) with stats, traits and gear.</span></a>
    <a class="choice" href="#" id="manual"><b>✎ Manual entry</b><span class="muted sm">Start blank and copy in a paper sheet.</span></a>`;
  $('#manual').onclick = e => { e.preventDefault(); const c = newChar(); c.name = ''; S.chars.push(c); S.active = c.id; save(); location.hash = '#/edit'; };
};

/* ---------------- guided builder ---------------- */
let DR = null; // draft
function freshDraft() { return { step: 0, bg: null, rolls: [], extraRolls: 0, at2: '', pattern: '10', hi: '', name: '', feature: '', npc: '', village: '', gc: null, gcRoll: '' }; }
const STEPS = ['Background', 'Characteristics', 'Name', 'Equipment', 'Village'];
function parseEquip(bg) {
  let s = (bg.equip || '').replace(/repair take,\s*shape/i, 'repair, take shape');
  const out = []; let spells = false; let coins = 0;
  for (let p of s.split(/,\s*/)) {
    p = p.trim(); if (!p) continue;
    if (/^spellbooks?:/i.test(p)) { spells = true; p = p.replace(/^spellbooks?:\s*/i, ''); }
    const cm = p.match(/^(\d+)\s+(?:extra\s+)?gold coins$/i); if (cm) { coins += +cm[1]; continue; }
    const qm = p.match(/\((\d+)\)\s*$/); const qty = qm ? +qm[1] : 1;
    const alias = p.replace(/^gluepot$/i, 'glue pot').replace(/^quill and ink ?pot$/i, 'quill & inkpot');
    const it = /\(pet\)/i.test(p) ? null : findItem(alias.replace(/\(\d+\)/, ''));
    out.push({ label: p, item: it, qty, custom: it ? null : { name: p.replace(/^./, x => x.toUpperCase()), body: [['p', /\(pet\)/i.test(p) ? 'A pet. See Pets in the Characters booklet.' : 'Starting equipment (no card in the playtest files).']], stack: '1' } });
  }
  return { list: out, coins };
}
const STANDARD_KIT = [['Coin Purse', 1], ['Knife', 1], ['Rope', 1], ['Ration', 6]];
V.build = () => {
  if (!DR) DR = freshDraft();
  setTitle('Guided builder', '#/new');
  const st = DR.step; const bg = DR.bg ? BG_BY_NAME[DR.bg] : null;
  let body = '';
  if (st === 0) {
    body = `<h2>1. Roll for background</h2><p class="sm muted">Roll 2d6: the first die picks the row group, the second the background.</p>
      <div class="row"><button class="btn primary" id="bgRoll">🎲 Roll 2d6</button><span class="sm muted">New crow after a death? Extra rolls = dead crow’s level:</span><input type="number" min="0" id="bgExtra" value="${DR.extraRolls}" style="width:70px"></div>
      ${DR.rolls.length ? `<div class="result">${DR.rolls.map(r => `<button class="btn sm ${DR.bg === r.name ? 'on' : ''}" data-bg="${esc(r.name)}">${r.a}, ${r.b} → ${esc(r.name)}</button>`).join(' ')}<div class="sm muted" style="margin-top:6px">${DR.rolls.length > 1 ? 'Pick any one of your results.' : ''}</div></div>` : ''}
      <details style="margin-top:10px"><summary>Or choose a background yourself</summary><select id="bgPick"><option value="">— choose —</option>${BACKGROUNDS.map(b => `<option ${DR.bg === b.name ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></details>
      ${bg ? bgCardHTML(bg) : ''}`;
  } else if (st === 1) {
    const opts = bg.at2 === 'Any' ? ['Agility', 'Mind', 'Strength'] : bg.at2.split(/\s+or\s+/);
    if (!DR.at2 || !opts.includes(DR.at2)) DR.at2 = opts[0];
    const others = ['Agility', 'Mind', 'Strength'].filter(x => x !== DR.at2);
    if (!others.includes(DR.hi)) DR.hi = others[0];
    const vals = buildStats();
    body = `<h2>2. Characteristics</h2><p class="sm muted">Your background sets one characteristic to 2${opts.length > 1 ? ' — you pick which' : ''}. The other two are either 1 and 0, or −1 and 2.</p>
      <div class="lbl">Characteristic at 2</div><div class="chips" style="margin:6px 0 12px">${opts.map(o => `<span class="chip ${DR.at2 === o ? 'on' : ''}" data-at2="${o}">${o}</span>`).join('')}</div>
      <div class="lbl">The other two</div><div class="chips" style="margin:6px 0 12px"><span class="chip ${DR.pattern === '10' ? 'on' : ''}" data-pat="10">1 and 0</span><span class="chip ${DR.pattern === '-12' ? 'on' : ''}" data-pat="-12">−1 and 2</span></div>
      <div class="lbl">Which gets the ${DR.pattern === '10' ? '1' : '2'}?</div><div class="chips" style="margin:6px 0 12px">${others.map(o => `<span class="chip ${DR.hi === o ? 'on' : ''}" data-hi="${o}">${o}</span>`).join('')}</div>
      <div class="grid3">${[['A', 'Agility'], ['M', 'Mind'], ['S', 'Strength']].map(([k, n]) => `<div class="stat"><div class="v">${signed(vals[k])}</div><div class="k">${n}</div></div>`).join('')}</div>
      <p class="sm muted" style="margin-top:10px">Stamina ${esc(bg.stamina)} · speed 5 · Effort 2.</p>`;
  } else if (st === 2) {
    body = `<h2>3. Name &amp; distinguishing feature</h2><p class="sm muted">One thing that makes them stand out: a tattoo, a smell, a voice, a habit…</p>
      <div class="col"><input id="dName" placeholder="Name" value="${esc(DR.name)}"><input id="dFeat" placeholder="Distinguishing feature" value="${esc(DR.feature)}"></div>`;
  } else if (st === 3) {
    const eq = parseEquip(bg);
    if (DR.gc == null) { const r = rollExpr('3d6'); DR.gc = r.total; DR.gcRoll = r.text; }
    body = `<h2>4. Starting equipment</h2><p class="sm muted">Everyone gets an empty coin purse, a knife, a rope, six rations and 3d6 gc. Your background adds the rest. Gear is placed into your slots automatically; you can move it after.</p>
      <div class="card"><div class="lbl">Every crow</div><div class="sm">Coin purse · knife · rope · 6 rations · <b>${DR.gc + eq.coins} gc</b> <span class="faint">(3d6: ${esc(DR.gcRoll)}${eq.coins ? ` + ${eq.coins}` : ''})</span> <button class="btn sm" id="reGc">↻</button></div></div>
      <div class="card"><div class="lbl">From ${esc(bg.name)}</div><div class="list">${eq.list.map(x => `<div class="li sm">${x.item ? `<span class="ilink" data-i="${x.item.id}">${esc(x.item.name)}</span>` : esc(x.label)}${x.qty > 1 ? ` ×${x.qty}` : ''}${x.item ? ` <span class="faint">${esc(x.item.cat || '')}</span>` : ' <span class="faint">(custom card)</span>'}</div>`).join('')}</div></div>`;
  } else if (st === 4) {
    body = `<h2>5. Village</h2><p class="sm muted">Make an NPC connection who lives in your village. First campaign? Name the village together with the other players.</p>
      <div class="col"><input id="dNpc" placeholder="NPC connection (who, and how you know them)" value="${esc(DR.npc)}"><input id="dVil" placeholder="Village name" value="${esc(DR.village)}"></div>
      <div class="card" style="margin-top:14px"><b>${esc(DR.name || 'Your crow')}</b> — ${esc(bg.name)}<div class="sm muted">${(() => { const v = buildStats(); return `A ${signed(v.A)} · M ${signed(v.M)} · S ${signed(v.S)} · Stamina ${esc(bg.stamina)} · Trait: ${esc(bg.trait)}`; })()}</div></div>`;
  }
  $('#main').innerHTML = `<div class="steps">${STEPS.map((s, i) => `<span class="${i <= st ? 'on' : ''}"></span>`).join('')}</div><div class="sm muted">Step ${st + 1} of ${STEPS.length}: ${STEPS[st]}</div>${body}
    <div class="row" style="margin-top:18px">${st ? '<button class="btn" id="bPrev">Back</button>' : ''}<span class="sp"></span>${st < 4 ? `<button class="btn primary" id="bNext" ${!bg ? 'disabled' : ''}>Next</button>` : '<button class="btn primary" id="bDone">Create crow</button>'}</div>`;
  const on = (id, f) => { const el = $('#' + id); if (el) el.onclick = f; };
  on('bgRoll', () => { const n = 1 + (+$('#bgExtra').value || 0); DR.extraRolls = n - 1; DR.rolls = []; const T = D.tables.find(t => t.name === 'Backgrounds'); for (let i = 0; i < n; i++) { const a = rnd(6), b = rnd(6); const row = T.rows.find(r => r.r[0] === a && strip(r.c[0]) === String(b)); DR.rolls.push({ a, b, name: strip(row ? row.c[1] : '') }); } DR.bg = DR.rolls.length === 1 ? DR.rolls[0].name : DR.bg; V.build(); });
  $$('[data-bg]').forEach(b => b.onclick = () => { DR.bg = b.dataset.bg; V.build(); });
  if ($('#bgPick')) $('#bgPick').onchange = e => { DR.bg = e.target.value || null; V.build(); };
  $$('[data-at2]').forEach(b => b.onclick = () => { DR.at2 = b.dataset.at2; V.build(); });
  $$('[data-pat]').forEach(b => b.onclick = () => { DR.pattern = b.dataset.pat; V.build(); });
  $$('[data-hi]').forEach(b => b.onclick = () => { DR.hi = b.dataset.hi; V.build(); });
  if ($('#dName')) { $('#dName').oninput = e => DR.name = e.target.value; $('#dFeat').oninput = e => DR.feature = e.target.value; }
  if ($('#dNpc')) { $('#dNpc').oninput = e => DR.npc = e.target.value; $('#dVil').oninput = e => DR.village = e.target.value; }
  on('reGc', () => { DR.gc = null; V.build(); });
  on('bPrev', () => { DR.step--; V.build(); window.scrollTo(0, 0); });
  on('bNext', () => { if (!bg) return; DR.step++; V.build(); window.scrollTo(0, 0); });
  on('bDone', () => { const c = createFromDraft(); DR = null; toast(`${esc(c.name)} is ready. Check your gear placement on the Gear tab.`, 3000); location.hash = '#/c/sheet'; });
};
function bgCardHTML(bg) {
  return `<div class="card" style="margin-top:12px"><h3>${esc(bg.name)}</h3><p class="sm muted">${esc(bg.desc)}</p><div class="kv sm">
    <span class="lbl">At 2</span><span>${esc(bg.at2)}</span><span class="lbl">Stamina</span><span>${esc(bg.stamina)}</span>
    <span class="lbl">Trait</span><span>${(() => { const t = traitByLabel(bg.trait); return t ? `<span class="rlink" data-trait="${t.id}">${esc(bg.trait)}</span>` : esc(bg.trait); })()}</span>
    <span class="lbl">Expertises</span><span>${esc(bg.exp)}</span><span class="lbl">Equipment</span><span>${esc(bg.equip)}</span></div></div>`;
}
function buildStats() {
  const v = { Agility: 0, Mind: 0, Strength: 0 }; v[DR.at2] = 2;
  const others = ['Agility', 'Mind', 'Strength'].filter(x => x !== DR.at2);
  const [hiV, loV] = DR.pattern === '10' ? [1, 0] : [2, -1];
  others.forEach(o => v[o] = o === DR.hi ? hiV : loV);
  return { A: v.Agility, M: v.Mind, S: v.Strength };
}
function createFromDraft() {
  const bg = BG_BY_NAME[DR.bg]; const c = newChar(); const v = buildStats();
  Object.assign(c, { name: DR.name.trim() || bg.name, feature: DR.feature, background: bg.name, A: v.A, M: v.M, S: v.S, npc: DR.npc, village: DR.village, source: 'builder' });
  c.staMax = c.sta = parseInt(bg.stamina) || 5;
  c.exp = bg.exp.split(/,\s*/).map(x => x.trim()).filter(Boolean);
  const t = traitByLabel(bg.trait); c.traits = [t ? { id: t.id } : { name: bg.trait, html: '' }];
  const eq = parseEquip(bg); c.coins = (DR.gc || 0) + eq.coins;
  for (const x of eq.list) addEntry(c, x.item || x.custom, x.qty);
  for (const [n, q] of STANDARD_KIT) { const it = findItem(n); if (it) addEntry(c, it, q); }
  S.chars.push(c); S.active = c.id; save(); return c;
}

/* ---------------- pregens ---------------- */
V.pregens = ([lvl]) => {
  lvl = +(lvl || 4); setTitle('Pregenerated crows', '#/new');
  const L = D.pregens.filter(p => p.level === lvl);
  $('#main').innerHTML = `<div class="chips" style="margin-bottom:12px">${[4, 7, 10].map(l => `<a class="chip ${l === lvl ? 'on' : ''}" href="#/pregens/${l}">Level ${l}</a>`).join('')}</div>
    ${L.map(p => `<div class="card"><div class="row"><b>${esc(p.desc)}</b><span class="sp"></span><span class="badge">L${p.level}</span></div>
      <div class="sm muted">A ${esc(p.agi)} · M ${esc(p.mind)} · S ${esc(p.str)} · Stamina ${esc(p.stamina)} · Effort ${esc(p.effort)} · AD ${esc(p.ad)}</div>
      <div class="sm" style="margin-top:4px">${esc([p.gen, p.weap, p.magic].filter(x => x && x !== '-').join(', '))}</div>
      <button class="btn primary block" style="margin-top:10px" data-pg="${p.id}">Use this crow</button></div>`).join('')}`;
  $$('[data-pg]').forEach(b => b.onclick = () => { const c = createFromPregen(D.pregens.find(p => p.id === b.dataset.pg)); toast(`${esc(c.name)} loaded. Rename them in More → Edit.`); location.hash = '#/c/sheet'; });
};
function createFromPregen(p) {
  const c = newChar(); const n = s => parseInt(String(s).replace(/[^\d-]/g, '')) || 0;
  Object.assign(c, { name: p.desc, background: `Pregen ${p.num} (level ${p.level})`, A: n(p.agi), M: n(p.mind), S: n(p.str), speed: n(p.speed) || 5, effortMax: n(p.effort) || 2, txp: n(p.txp), source: 'pregen' });
  c.effort = c.effortMax; c.staMax = c.sta = n(p.stamina) || 5; c.lvlSeen = levelOf(c.txp);
  c.exp = [p.gen, p.weap, p.magic].filter(x => x && x !== '-').join(', ').split(/,\s*/).map(x => x.trim()).filter(x => x && x !== '-');
  const blob = p.traits.join(' ');
  const found = Object.values(TRAITS).filter(t => blob.includes(t.name + ':'));
  c.traits = found.length ? found.map(t => ({ id: t.id })) : p.traits.map(x => ({ name: x.split(':')[0], html: esc(x) }));
  const spent = found.reduce((a, t) => a + t.cost, 0); c.xpSpent = Math.min(c.txp, Math.max(0, spent - 500));
  const groups = [];
  for (const cd of p.cards) { const g = groups.find(x => x.name === cd.name && x.extra === cd.extra); if (g) g.qty++; else groups.push({ ...cd, qty: 1 }); }
  for (const g of groups) { const it = findItem(g.name); addEntry(c, it || { name: g.name, stack: g.stack, extra: g.extra, body: g.body, price: g.price, magic: false }, g.qty); }
  S.chars.push(c); S.active = c.id; save(); return c;
}

/* ---------------- edit ---------------- */
V.edit = () => {
  const c = CH(); setTitle('Edit character', c.name ? '#/c/more' : null);
  const num = (k, l, min) => `<label class="col sm"><span class="lbl">${l}</span><input type="number" data-e="${k}" value="${esc(c[k])}" ${min != null ? `min="${min}"` : ''}></label>`;
  $('#main').innerHTML = `<div class="card"><div class="col">
      <label class="col sm"><span class="lbl">Name</span><input data-e="name" value="${esc(c.name)}" placeholder="Name"></label>
      <label class="col sm"><span class="lbl">Background</span><input data-e="background" list="bgList" value="${esc(c.background)}"></label>
      <label class="col sm"><span class="lbl">Distinguishing feature</span><input data-e="feature" value="${esc(c.feature)}"></label></div>
      <datalist id="bgList">${BACKGROUNDS.map(b => `<option value="${esc(b.name)}">`).join('')}</datalist></div>
    <div class="card"><h3>Characteristics</h3><div class="grid3">${num('A', 'Agility')}${num('M', 'Mind')}${num('S', 'Strength')}</div></div>
    <div class="card"><h3>Numbers</h3><div class="grid2">${num('staMax', 'Max Stamina', 0)}${num('sta', 'Current Stamina', 0)}${num('speed', 'Base speed', 0)}${num('effortMax', 'Max Effort', 0)}${num('txp', 'Total XP (TXP)', 0)}${num('xpSpent', 'XP spent', 0)}${num('coins', 'Gold (gc)', 0)}${num('extraBelt', 'Extra belt slots', 0)}</div>
      <p class="sm muted">Level ${levelOf(c.txp)} from TXP · suggested max Effort ${effortForLevel(levelOf(c.txp))}.</p></div>
    <div class="card"><h3>Expertises</h3>${Object.entries(EXPERTISES).map(([g, l]) => `<div class="lbl" style="margin-top:8px">${g}</div><div class="chips" style="margin-top:4px">${l.map(([n]) => `<span class="chip ${c.exp.includes(n) ? 'on' : ''}" data-exp="${n}">${n}</span>`).join('')}</div>`).join('')}</div>
    <div class="card"><h3>Traits</h3><div class="list">${c.traits.map((t, i) => { const T = t.id ? TRAITS[t.id] : null; return `<div class="li row"><span class="sp">${esc(T ? T.name : t.name)} <span class="faint sm">${esc(T ? T.tree : 'custom')}</span></span><button class="btn sm bad" data-rmtrait="${i}">Remove</button></div>`; }).join('') || '<p class="muted sm">None yet.</p>'}</div>
      <div class="row" style="margin-top:8px"><a class="btn sm" href="#/c/traits">Browse trait trees</a><input id="ctName" placeholder="Custom trait name" style="flex:1"><button class="btn sm" id="ctAdd">Add</button></div></div>
    <div class="card"><h3>Village</h3><div class="col"><input data-e="village" placeholder="Village" value="${esc(c.village)}"><input data-e="npc" placeholder="NPC connection" value="${esc(c.npc)}"></div></div>
    <label class="row card"><input type="checkbox" data-e="dead" ${c.dead ? 'checked' : ''}> This crow is dead</label>
    <a class="btn primary block" href="#/c/sheet">Done</a>`;
  $$('[data-e]').forEach(el => el.onchange = el.oninput = () => { const k = el.dataset.e; c[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? 0 : +el.value) : el.value; if (k === 'name') setTitle('Edit character', '#/c/more'); save(); });
  $$('[data-exp]').forEach(ch => ch.onclick = () => { const n = ch.dataset.exp; c.exp = c.exp.includes(n) ? c.exp.filter(x => x !== n) : [...c.exp, n]; ch.classList.toggle('on'); save(); });
  $$('[data-rmtrait]').forEach(b => b.onclick = () => { c.traits.splice(+b.dataset.rmtrait, 1); save(); V.edit(); });
  $('#ctAdd').onclick = () => { const n = $('#ctName').value.trim(); if (!n) return; c.traits.push({ name: n, html: '' }); save(); V.edit(); };
};

/* ---------------- sheet ---------------- */
function traitName(t) { return t.id && TRAITS[t.id] ? TRAITS[t.id].name : t.name; }
V.sheet = () => {
  const c = CH(); setTitle(c.name || 'Character');
  const lvl = levelOf(c.txp); const sp = speedNow(c), ad = adNow(c), adm = adMaxNow(c);
  const pct = c.staMax ? Math.round(c.sta / c.staMax * 100) : 0;
  const lvUp = lvl > (c.lvlSeen || 1);
  $('#main').innerHTML = `${c.dead ? '<div class="dead-banner">☠ This crow is dead. <a href="#/new">Make a new one</a> — you get extra background rolls equal to their level.</div>' : ''}
    ${lvUp ? `<div class="notice"><b>Level ${lvl}!</b> After your next rest: +2 max Stamina and a new expertise${effortForLevel(lvl) > c.effortMax ? `, max Effort ${effortForLevel(lvl)}` : ''}${charIncreaseAt(lvl) ? ', +1 to a characteristic (max 4)' : ''}. <button class="btn sm" id="lvApply">Apply Stamina &amp; Effort</button> <button class="btn sm" id="lvOk">Got it</button></div>` : ''}
    <div class="card"><div class="hero"><div class="av">${esc((c.name || '?')[0].toUpperCase())}</div><div class="sp"><b style="font-size:1.15rem">${esc(c.name)}</b><div class="sm muted">${esc(c.background || '—')} · Level ${lvl}</div>${c.feature ? `<div class="sm">${esc(c.feature)}</div>` : ''}</div></div></div>
    <div class="grid3" style="margin-bottom:12px">${[['A', 'Agility'], ['M', 'Mind'], ['S', 'Strength']].map(([k, n]) => `<div class="stat" data-quick="${k}"><div class="v">${signed(+c[k] || 0)}</div><div class="k">${n}</div><div class="xs faint">tap to test</div></div>`).join('')}</div>
    <div class="card"><div class="row"><span class="lbl">Stamina</span><span class="sp"></span><span class="sm muted">AD ${ad}/${adm} · Speed ${sp}${sp < c.speed ? ` <span style="color:var(--warn)">(−${c.speed - sp} wounds)</span>` : ''}</span></div>
      <div class="track" style="margin-top:6px"><button class="btn" data-sta="-1">−</button><div class="v sp">${c.sta}<span class="muted" style="font-size:1rem"> / ${c.staMax}</span></div><button class="btn" data-sta="1">+</button></div>
      <div class="bar ${pct <= 25 ? 'crit' : pct <= 50 ? 'low' : ''}"><div style="width:${pct}%"></div></div>
      <div class="dmgrow" style="margin-top:12px"><input type="number" inputmode="numeric" id="dmgN" placeholder="#"><button class="btn bad" data-hit="n">Damage</button><button class="btn bad" data-hit="p" title="Ignores AD">Piercing</button><button class="btn good" data-hit="h">Heal</button></div>
      <p class="xs faint" style="margin:6px 0 0">Damage hits AD (shield in hand, then worn armor), then Stamina, then becomes wounds in your backpack.</p></div>
    <div class="card"><div class="row"><span class="lbl">Wounds</span><span class="sp"></span><b>${c.wounds.length}/10</b></div>
      <div class="row" style="margin-top:6px"><button class="btn sm bad" id="wAdd">+ Wound</button><button class="btn sm" id="wRm">− Wound</button><button class="btn sm" data-wk="exhaustion">+ Exhaustion</button><button class="btn sm" data-wk="starvation">+ Starvation</button><a class="btn sm" href="#/c/gear">See slots</a></div>
      ${c.wounds.some(w => w.kind !== 'normal') ? `<div class="xs muted" style="margin-top:6px">${c.wounds.filter(w => w.kind !== 'normal').map(w => w.kind).join(', ')} — removed all at once by a finished rest / eating a ration.</div>` : ''}</div>
    <div class="card"><div class="row"><span class="lbl">Effort</span><span class="sp"></span><span class="sm muted">${c.effort + (c.effortBonus || 0)}/${c.effortMax}${c.effortBonus ? ` +${c.effortBonus} bonus` : ''}</span></div>
      <div class="pips" style="margin-top:8px">${Array.from({ length: c.effortMax }, (_, i) => `<span class="pip ${i < c.effort ? 'full' : ''}" data-pip="${i}"></span>`).join('')}${Array.from({ length: c.effortBonus || 0 }, () => `<span class="pip bonus full" data-bonus="1" title="Good Night’s Rest bonus"></span>`).join('')}</div>
      <p class="xs faint" style="margin:6px 0 0">Spend 1 after a non-doom test with a matching expertise to improve it by a tier.</p></div>
    <div class="card"><span class="lbl">Conditions</span><div class="chips" style="margin-top:6px">${COND_NAMES.map(k => `<span class="chip ${c.conds.includes(k) ? 'on' : ''}" data-cond="${k}">${k}</span>`).join('')}</div>
      ${c.conds.length ? `<div class="sm" style="margin-top:8px">${c.conds.map(k => `<p><b>${k[0].toUpperCase() + k.slice(1)}:</b> ${esc(CONDS[k]?.text || '')}</p>`).join('')}</div>` : ''}</div>
    <div class="card"><div class="row"><span class="lbl">Miasma cruelty</span><span class="sp"></span><button class="btn sm" data-cru="-1">−</button><b style="min-width:24px;text-align:center">${c.cruelty}</b><button class="btn sm" data-cru="1">+</button></div>
      ${c.miasma.length ? `<div class="list sm" style="margin-top:6px">${c.miasma.map((m, i) => `<div class="li row"><span class="sp">${m}</span><button class="iconbtn" data-rmmia="${i}">✕</button></div>`).join('')}</div>` : '<p class="xs faint" style="margin:6px 0 0">−1 to Miasma RRs per level. Cleared by a rest outside the Miasma.</p>'}</div>
    <div class="card"><span class="lbl">Expertises</span><div class="chips" style="margin-top:6px">${c.exp.map(e => `<span class="chip" data-expinfo="${esc(e)}">${esc(e)}</span>`).join('') || '<span class="muted sm">None</span>'}</div></div>
    <div class="card"><div class="row"><span class="lbl">Traits</span><span class="sp"></span><a class="sm" href="#/c/traits">XP: ${(+c.txp - +c.xpSpent).toLocaleString()} to spend ›</a></div><div class="list">${c.traits.map((t, i) => `<div class="li" data-traitinfo="${i}"><b>${esc(traitName(t))}</b> <span class="faint sm">${esc(t.id && TRAITS[t.id] ? TRAITS[t.id].tree : '')}</span></div>`).join('') || '<p class="muted sm">None</p>'}</div></div>
    <div class="grid2"><button class="btn primary" id="restBtn">⛺ Rest</button><button class="btn" id="miaBtn">🌫 Miasma RR</button></div>`;
  const re = () => { save(); V.sheet(); };
  $$('[data-sta]').forEach(b => b.onclick = () => { c.sta = Math.max(0, Math.min(c.staMax, c.sta + +b.dataset.sta)); re(); });
  $$('[data-hit]').forEach(b => b.onclick = () => {
    const n = +$('#dmgN').value || 0; if (!n) { toast('Enter an amount first.'); return; }
    if (b.dataset.hit === 'h') { c.sta = Math.min(c.staMax, c.sta + n); toast(`Healed ${n}.`); }
    else { let m = n; if (c.conds.includes('vulnerable')) { const x = rnd(6); m += x; toast(`Vulnerable: +${x} damage`); } const r = takeDamage(c, m, b.dataset.hit === 'p'); addLog(`Took ${m}${b.dataset.hit === 'p' ? ' P' : ''} dam → ${r}`); toast(`Took ${m}${b.dataset.hit === 'p' ? ' P' : ''}: ${r}`); if (c.dead) toast('☠ All 10 backpack slots hold wounds. Your crow is dead.', 8000); }
    re();
  });
  $('#wAdd').onclick = () => { addWound(c); re(); }; $('#wRm').onclick = () => { removeWound(c); re(); };
  $$('[data-wk]').forEach(b => b.onclick = () => { addWound(c, b.dataset.wk); re(); });
  $$('[data-pip]').forEach(p => p.onclick = () => { const i = +p.dataset.pip; c.effort = i < c.effort ? i : i + 1; re(); });
  $$('[data-bonus]').forEach(p => p.onclick = () => { c.effortBonus = Math.max(0, (c.effortBonus || 0) - 1); re(); });
  $$('[data-cond]').forEach(ch => ch.onclick = () => { const k = ch.dataset.cond; c.conds = c.conds.includes(k) ? c.conds.filter(x => x !== k) : [...c.conds, k]; re(); });
  $$('[data-cru]').forEach(b => b.onclick = () => { c.cruelty = Math.max(0, c.cruelty + +b.dataset.cru); re(); });
  $$('[data-rmmia]').forEach(b => b.onclick = () => { c.miasma.splice(+b.dataset.rmmia, 1); re(); });
  $$('[data-expinfo]').forEach(ch => ch.onclick = () => openSheet(`<h3>${esc(ch.dataset.expinfo)}</h3><p>${esc(EXP_DESC[ch.dataset.expinfo] || 'Custom expertise.')}</p><p class="sm muted">After a non-doom test this expertise applies to, spend 1 Effort to improve the result by one tier. Experts can skip amateur-level tests entirely.</p><button class="btn block" data-rule="rules-effort-expertise">Effort &amp; expertise rules</button>`));
  $$('[data-traitinfo]').forEach(li => li.onclick = () => { const t = c.traits[+li.dataset.traitinfo]; const T = t.id && TRAITS[t.id]; openSheet(T ? traitSheetHTML(T) : `<h3>${esc(t.name)}</h3>${t.html || '<p class="muted">Custom trait.</p>'}`); });
  $$('[data-quick]').forEach(s => s.onclick = () => { S.roll.ch = s.dataset.quick; save(); quickTest(s.dataset.quick); });
  $('#restBtn').onclick = () => restSheet(c);
  $('#miaBtn').onclick = () => miasmaRR(c);
  if ($('#lvApply')) $('#lvApply').onclick = () => { const gained = lvl - (c.lvlSeen || 1); c.staMax += 2 * gained; c.sta += 2 * gained; c.effortMax = Math.max(c.effortMax, effortForLevel(lvl)); c.lvlSeen = lvl; toast(`+${2 * gained} max Stamina. Pick ${gained > 1 ? gained + ' new expertises' : 'a new expertise'} in More → Edit${charIncreaseAt(lvl) ? ', and raise a characteristic' : ''}.`, 7000); re(); };
  if ($('#lvOk')) $('#lvOk').onclick = () => { c.lvlSeen = lvl; re(); };
};
function traitSheetHTML(T) {
  const c = CH(); const owned = c && c.traits.some(t => t.id === T.id);
  return `<div class="sm muted">${esc(T.tree)} · ${T.cost.toLocaleString()} XP${T.starting ? ' · starting trait' : ''}</div><h3 style="margin-top:4px">${esc(T.name)}</h3><div>${fmt(T.html, { rules: true })}</div>${owned ? '<span class="badge">You have this trait</span>' : ''}`;
}
function quickTest(k) {
  const c = CH(); const r = doTest({ mod: +c[k] || 0, edges: S.roll.edges, banes: S.roll.banes, bonus: S.roll.bonus, label: { A: 'Agility', M: 'Mind', S: 'Strength' }[k] + ' test', charKey: k });
  showTestSheet(r, null);
}
function showTestSheet(r, extraHTML, expName) {
  const c = CH(); const canEff = !r.doom && r.tier < 3 && !r.effort && c && (c.effort + (c.effortBonus || 0)) > 0;
  addLog(`<b>${esc(r.label)}</b>: ${testLine(r)} → ${tierBadge(r)}`);
  openSheet(`<div class="lbl">${esc(r.label)}</div><div class="result" style="text-align:center"><div class="big">${r.total}</div><div style="margin:6px 0">${tierBadge(r)}</div><div class="sm muted">${testLine(r)}</div></div>
    ${extraHTML ? `<div class="result" id="tExtra">${extraHTML(r)}</div>` : `<p class="sm muted" style="margin-top:10px">${r.tier === 1 ? 'Tier 1: you don’t do it, and the Ref may add a setback.' : r.tier === 2 ? 'Tier 2: partial success, or success at a cost.' : 'Tier 3: you do it without complication.'}${r.crit ? ' Crit: plus a bit extra!' : ''}${r.doom ? ' Doom: a major setback.' : ''}</p>`}
    ${canEff ? `<button class="btn block" id="spendEff" style="margin-top:10px">Spend 1 Effort${expName ? ` (${esc(expName)})` : ' (matching expertise)'} → tier ${r.tier + 1}</button>` : ''}
    <div class="grid2" style="margin-top:10px"><button class="btn" id="tAgain">Roll again</button><button class="btn" id="tClose">Done</button></div>`, root => {
    $('#tClose', root).onclick = closeSheet;
    $('#tAgain', root).onclick = () => { const r2 = doTest({ mod: r.mod, bonus: r.bonus, edges: S.roll.edges, banes: S.roll.banes, label: r.label, charKey: r.charKey }); r2.onAgain = r.onAgain; if (r.onAgain) r.onAgain(r2); else showTestSheet(r2, extraHTML, expName); };
    const se = $('#spendEff', root); if (se) se.onclick = () => { if (c.effortBonus) c.effortBonus--; else c.effort--; r.tier++; r.effort = true; save(); if (r.onEffort) r.onEffort(r); else showTestSheet(r, extraHTML, expName); };
  });
}

/* ---------------- rest & miasma ---------------- */
function restSheet(c) {
  openSheet(`<h3>Rest</h3><p class="sm muted">6 uninterrupted hours (4 asleep) and 1 ration. One rest activity.</p>
    <div class="col">
      <label class="row"><input type="checkbox" id="rMia" checked> Resting outdoors in the Miasma (no Effort back)</label>
      <label class="row"><input type="checkbox" id="rAte" checked> Ate a ration${findRations(c) ? ` <span class="faint sm">(removes 1 from your gear)</span>` : ''}</label>
      <label class="row"><input type="checkbox" id="rGood"> Good Night’s Rest activity (+1 Effort, even in the Miasma)</label>
      <label class="row"><input type="checkbox" id="rTend"> Someone tended my wounds (lose 2 wounds)</label>
    </div>
    <p class="sm" style="margin:10px 0 4px">Finishing the rest will: restore all Stamina, remove 1 wound (2 if tended) and all exhaustion wounds, refill usage dice marked “Rest” (spellbooks etc.), clear blessed/vulnerable/weakened${'' }.</p>
    <button class="btn primary block" id="rDo">Finish rest</button>`, root => {
    $('#rDo', root).onclick = () => {
      const mia = $('#rMia', root).checked, ate = $('#rAte', root).checked, good = $('#rGood', root).checked, tend = $('#rTend', root).checked;
      c.sta = c.staMax;
      c.wounds = c.wounds.filter(w => w.kind !== 'exhaustion');
      removeWound(c, 'normal'); if (tend) removeWound(c, 'normal');
      if (ate) { c.wounds = c.wounds.filter(w => w.kind !== 'starvation'); const r = findRations(c); if (r) { r.qty--; if (r.qty <= 0) c.inv = c.inv.filter(x => x !== r); } }
      if (!mia) { c.effort = c.effortMax; c.cruelty = 0; c.miasma = []; }
      c.effortBonus = good ? 1 : 0;
      let ud = 0; c.inv.forEach(e => { const u = udOf(cardOf(e)); if (u && /Rest/i.test(u.how) && e.udMax) { e.ud = e.udMax; ud++; } });
      c.conds = c.conds.filter(k => !['blessed', 'vulnerable', 'weakened'].includes(k));
      if (c.wounds.length < 10) c.dead = c.dead && false;
      save(); addLog(`<b>Rest</b>${mia ? ' (Miasma)' : ''}: Stamina full, wounds ${c.wounds.length}, Effort ${c.effort}${c.effortBonus ? '+1' : ''}${ud ? `, ${ud} item${ud > 1 ? 's' : ''} recharged` : ''}.`);
      toast(`Rested. ${mia ? 'In the Miasma: make your Miasma RR.' : 'Effort and cruelty reset.'}`);
      V.sheet(); if (mia) setTimeout(() => miasmaRR(c), 300);
    };
  });
}
function findRations(c) { return c.inv.find(e => /ration/i.test(cardOf(e).name) && e.qty > 0); }
function miasmaRR(c) {
  const r = doTest({ mod: +c.M || 0, bonus: -(c.cruelty || 0), label: 'Miasma RR (Mind)', charKey: 'M' });
  let extra = '';
  if (r.tier === 1) {
    c.cruelty++; const T = D.tables.find(t => t.name === 'Miasma Effects'); const res = rollTable(T.gid, c.cruelty);
    const txt = res.res ? res.res.c.filter(x => strip(x)).map(x => strip(x)).join(' — ') : '';
    c.miasma.push(esc(txt)); extra = `Cruelty → <b>${c.cruelty}</b>.<br>${res.html}`;
  } else if (r.tier === 3) { c.cruelty = 0; c.miasma = []; extra = 'You shake it off: all cruelty removed (or improve another human’s result by a tier instead).'; }
  else extra = 'No effect.';
  save();
  showTestSheet(r, () => extra);
  addLog(`<b>Miasma</b>: ${strip(extra).slice(0, 160)}`);
}

/* ---------------- gear ---------------- */
V.gear = () => {
  const c = CH(); setTitle(`${c.name} · Gear`);
  const slotHTML = (t, i) => {
    const o = occupied(c, t)[i]; const w = t === 'pack' ? woundAt(c, i) : null;
    if (!o) return `<div class="slot ${w ? 'wound' : ''}" data-slot="${t}|${i}">${t === 'pack' ? `<span class="n">${i + 1}</span>` : ''}${w ? `<span class="wd">${w.kind === 'normal' ? 'WOUND' : w.kind.toUpperCase()}</span>` : '<span class="faint xs">empty</span>'}</div>`;
    const cd = cardOf(o), first = o.slot.i === i;
    return `<div class="slot full ${first ? '' : 'cont'} ${cd.magic ? 'magic' : ''} ${o.worn ? 'worn' : ''} ${w ? 'wound' : ''}" data-entry="${o.id}" data-slotn="${i}">${t === 'pack' ? `<span class="n">${i + 1}</span>` : ''}<span class="nm">${first ? esc(cd.name) : '↳ ' + esc(cd.name)}</span>
      <span class="q">${first ? [o.qty > 1 ? '×' + o.qty : '', o.ud != null ? `UD ${o.ud}/${o.udMax}` : '', o.ad != null ? `AD ${o.ad}/${o.adMax}` : '', o.worn ? 'worn' : ''].filter(Boolean).join(' · ') : ''}</span>${w ? `<span class="wd">${w.kind === 'normal' ? 'WOUND' : w.kind.toUpperCase()}</span>` : ''}</div>`;
  };
  const sec = (t, cols) => `<div class="row" style="margin:14px 0 6px"><span class="lbl">${SLOT_TYPES[t][0]}</span><span class="sp"></span>${t === 'pack' ? '<button class="btn sm" id="drawPack">Draw from pack (d10)</button>' : ''}</div><div class="slots c${cols}">${Array.from({ length: cap(c, t) }, (_, i) => slotHTML(t, i)).join('')}</div>`;
  const ground = c.inv.filter(e => !e.slot);
  $('#main').innerHTML = `<div class="card"><div class="row"><span class="lbl">Coins</span><span class="sp"></span><button class="btn sm" data-coin="-10">−10</button><button class="btn sm" data-coin="-1">−1</button><b style="min-width:64px;text-align:center">${c.coins} gc</b><button class="btn sm" data-coin="1">+1</button><button class="btn sm" data-coin="10">+10</button></div>
      <div class="row sm muted" style="margin-top:6px">AD ${adNow(c)}/${adMaxNow(c)} · Speed ${speedNow(c)} · ${c.inv.length} cards</div></div>
    ${sec('hand', 2)}${sec('belt', Math.min(cap(c, 'belt'), 5))}${sec('magic', 3)}${sec('pack', 5)}
    <p class="xs faint">Outfit and backpack take no slots. Tap a slot to use, move or remove an item; tap an empty backpack slot to add or remove a wound there. Each wound in a slot that also holds an item costs 1 speed.</p>
    ${ground.length ? `<div class="card ground" style="margin-top:12px"><div class="lbl">Not carried (no room)</div><div class="list">${ground.map(e => `<div class="li" data-entry="${e.id}"><span class="sp">${esc(cardOf(e).name)}${e.qty > 1 ? ' ×' + e.qty : ''}</span><span class="faint">›</span></div>`).join('')}</div></div>` : ''}
    <button class="btn primary block" id="addItem" style="margin-top:14px">+ Add item</button>`;
  $$('[data-coin]').forEach(b => b.onclick = () => { c.coins = Math.max(0, c.coins + +b.dataset.coin); save(); V.gear(); });
  $$('[data-entry]').forEach(el => el.onclick = () => entrySheet(c.inv.find(e => e.id === el.dataset.entry)));
  $$('[data-slot]').forEach(el => el.onclick = () => { const [t, i] = el.dataset.slot.split('|'); emptySlotSheet(t, +i); });
  $('#addItem').onclick = () => addItemSheet();
  if ($('#drawPack')) $('#drawPack').onclick = drawFromPack;
};
function emptySlotSheet(t, i) {
  const c = CH(); const w = t === 'pack' ? woundAt(c, i) : null;
  openSheet(`<h3>${SLOT_TYPES[t][0]}${t === 'pack' ? ` slot ${i + 1}` : ''}</h3>
    ${t === 'pack' ? (w ? `<button class="btn block" id="wRm">Remove the ${w.kind === 'normal' ? '' : w.kind + ' '}wound here</button>` : `<div class="grid2"><button class="btn bad" data-wadd="normal">Wound here</button><button class="btn" data-wadd="exhaustion">Exhaustion here</button></div>`) : ''}
    <button class="btn primary block" id="addHere" style="margin-top:10px">+ Add an item here</button>
    ${c.inv.filter(e => e.slot && !(e.slot.t === t)).length ? `<div class="lbl" style="margin-top:14px">Or move something here</div><div class="list">${c.inv.filter(e => fitsMove(c, e, t, i)).map(e => `<div class="li row" data-mv="${e.id}"><span class="sp">${esc(cardOf(e).name)}</span><span class="faint sm">${SLOT_TYPES[e.slot ? e.slot.t : 'pack'][0]}</span></div>`).join('') || '<p class="muted sm">Nothing else fits here.</p>'}</div>` : ''}`, root => {
    const w2 = $('#wRm', root); if (w2) w2.onclick = () => { c.wounds = c.wounds.filter(x => x.slot !== i); save(); closeSheet(); V.gear(); };
    $$('[data-wadd]', root).forEach(b => b.onclick = () => { c.wounds.push({ slot: i, kind: b.dataset.wadd }); if (c.wounds.length >= 10) c.dead = true; save(); closeSheet(); V.gear(); });
    $('#addHere', root).onclick = () => addItemSheet({ t, i });
    $$('[data-mv]', root).forEach(li => li.onclick = () => { const e = c.inv.find(x => x.id === li.dataset.mv); moveEntry(c, e, t, i); closeSheet(); V.gear(); });
  });
}
function fitsMove(c, e, t, i) { if (t === 'hand' && e.qty > 1) return slotsOf(cardOf(e)) <= cap(c, t) && fits(c, t, i, slotsOf(cardOf(e)), e.id); return fits(c, t, i, slotsOf(cardOf(e)), e.id); }
function moveEntry(c, e, t, i) {
  if (t === 'hand' && e.qty > 1) { e.qty--; const n = { ...JSON.parse(JSON.stringify(e)), id: uid(), qty: 1, slot: { t, i } }; c.inv.push(n); }
  else { e.slot = { t, i }; if (t !== 'pack') e.worn = false; }
  save();
}
function entrySheet(e) {
  if (!e) return; const c = CH(); const cd = cardOf(e);
  const inHand = e.slot && e.slot.t === 'hand';
  const actions = [];
  if (isWeapon(cd)) actions.push(`<button class="btn primary" data-act="attack">⚔ Attack${inHand ? '' : ' (not in hand!)'}</button>`);
  if (cd.cat === 'Spellbook') actions.push(`<button class="btn primary" data-act="cast">✨ Cast${inHand ? '' : ' (not in hand!)'}</button>`);
  if (e.ud != null && cd.cat !== 'Spellbook') actions.push(`<button class="btn" data-act="ud">🎲 Roll UD (${e.ud}/${e.udMax})</button>`);
  if (isArmor(cd) && e.slot && e.slot.t === 'pack') actions.push(`<button class="btn ${e.worn ? 'on' : ''}" data-act="wear">${e.worn ? 'Worn ✓' : 'Wear this armor'}</button>`);
  const where = e.slot ? `${SLOT_TYPES[e.slot.t][0]}${e.slot.t === 'pack' ? ' ' + (e.slot.i + 1) + (slotsOf(cd) > 1 ? '–' + (e.slot.i + slotsOf(cd)) : '') : ''}` : 'not carried';
  const dests = ['hand', 'belt', 'magic', 'pack'].map(t => { const opts = []; for (let i = 0; i < cap(c, t); i++) if (fitsMove(c, e, t, i)) opts.push(i); return [t, opts]; }).filter(x => x[1].length);
  openSheet(`<div class="row"><span class="badge">${esc(where)}</span><span class="sp"></span>${e.qty > 1 || stackOf(cd) > 1 ? `<button class="btn sm" data-q="-1">−</button><b>×${e.qty}</b><button class="btn sm" data-q="1">+</button>` : ''}</div>
    ${actions.length ? `<div class="grid2" style="margin:10px 0">${actions.join('')}</div>` : ''}
    ${e.ad != null ? `<div class="card"><div class="row"><span class="lbl">AD</span><span class="sp"></span><button class="btn sm" data-ad="-1">−</button><b>${e.ad}/${e.adMax}</b><button class="btn sm" data-ad="1">+</button><button class="btn sm" data-ad="full">Repair</button></div></div>` : ''}
    ${e.ud != null ? `<div class="card"><div class="row"><span class="lbl">Usage dice</span><span class="sp"></span><button class="btn sm" data-udx="-1">−</button><b>${e.ud}/${e.udMax}</b><button class="btn sm" data-udx="1">+</button><button class="btn sm" data-udx="full">Refill</button></div><div class="xs faint">${esc((udOf(cd) || {}).how || '')}</div></div>` : ''}
    ${itemCardHTML(cd)}
    <div class="lbl" style="margin-top:14px">Move to</div>
    <div class="col" style="margin-top:6px">${dests.map(([t, opts]) => `<div class="row"><span class="sm" style="min-width:90px">${SLOT_TYPES[t][0]}</span>${opts.map(i => `<button class="btn sm" data-to="${t}|${i}">${t === 'pack' ? i + 1 : t === 'hand' ? ['L', 'R'][i] : i + 1}</button>`).join('')}</div>`).join('') || '<p class="muted sm">No free space anywhere.</p>'}</div>
    <div class="grid2" style="margin-top:12px"><button class="btn" data-act="drop">Drop (keep nearby)</button><button class="btn bad" data-act="del">Remove card</button></div>`, root => {
    const re = () => { save(); entrySheet(c.inv.find(x => x.id === e.id)); };
    $$('[data-q]', root).forEach(b => b.onclick = () => { e.qty = Math.max(1, Math.min(stackOf(cd), e.qty + +b.dataset.q)); re(); });
    $$('[data-ad]', root).forEach(b => b.onclick = () => { e.ad = b.dataset.ad === 'full' ? e.adMax : Math.max(0, Math.min(e.adMax, e.ad + +b.dataset.ad)); re(); });
    $$('[data-udx]', root).forEach(b => b.onclick = () => { e.ud = b.dataset.udx === 'full' ? e.udMax : Math.max(0, Math.min(e.udMax, e.ud + +b.dataset.udx)); re(); });
    $$('[data-to]', root).forEach(b => b.onclick = () => { const [t, i] = b.dataset.to.split('|'); moveEntry(c, e, t, +i); closeSheet(); if (location.hash.includes('gear')) V.gear(); });
    $$('[data-act]', root).forEach(b => b.onclick = () => {
      const a = b.dataset.act;
      if (a === 'attack') attackRoll(e); else if (a === 'cast') castSpell(e);
      else if (a === 'ud') { const r = rollUD(e); toast(r); addLog(`${esc(cd.name)}: ${r}`); re(); }
      else if (a === 'wear') { c.inv.forEach(x => { if (x !== e && isArmor(cardOf(x))) x.worn = false; }); e.worn = !e.worn; re(); }
      else if (a === 'drop') { e.slot = null; e.worn = false; save(); closeSheet(); V.gear(); }
      else if (a === 'del') { if (confirm(`Remove ${cd.name}?`)) { c.inv = c.inv.filter(x => x !== e); save(); closeSheet(); V.gear(); } }
    });
  });
}
function rollUD(e) {
  if (!e.ud) return 'No usage dice left.';
  const rs = []; for (let i = 0; i < e.ud; i++) rs.push(rnd(6));
  const lost = rs.filter(x => x <= 2).length; e.ud -= lost; save();
  return `UD [${rs.join(', ')}] → ${lost ? `<b>−${lost}</b>` : 'no loss'}, ${e.ud ? e.ud + ' left' : '<b>empty</b>'}`;
}
function addItemSheet(target) {
  openSheet(`<h3>Add an item</h3><input id="aiQ" placeholder="Search items and spellbooks…" autocomplete="off"><div id="aiRes" class="hits" style="margin-top:8px"></div>
    <details style="margin-top:10px"><summary>Custom item (no card)</summary><div class="col"><input id="cuN" placeholder="Name"><div class="row"><span class="sm">Slots</span><input id="cuS" type="number" value="1" min="1" style="width:80px"><span class="sm">Stack</span><input id="cuK" type="number" value="1" min="1" style="width:80px"></div><textarea id="cuT" placeholder="What it does (optional)" style="min-height:70px"></textarea><button class="btn" id="cuAdd">Add custom item</button></div></details>`, root => {
    const draw = () => {
      const q = norm($('#aiQ', root).value);
      const L = D.items.filter(c => !q || norm(c.name).includes(q) || (c.cat || '').toLowerCase().includes(q)).slice(0, 40);
      $('#aiRes', root).innerHTML = L.map(c => `<a href="#" data-pick="${c.id}"><b>${esc(c.name)}</b> <span class="s">${esc(c.cat || '')}${c.rank != null ? ' · rank ' + c.rank : ''} · ${esc(c.price || '')}</span></a>`).join('') || '<p class="muted">No matches.</p>';
      $$('[data-pick]', root).forEach(a => a.onclick = ev => { ev.preventDefault(); const c = CH(); const e = addEntry(c, ITEM[a.dataset.pick], 1, target ? target.t : null); if (target && fits(c, target.t, target.i, slotsOf(cardOf(e)), e.id)) e.slot = { t: target.t, i: target.i }; save(); toast(`Added ${esc(cardOf(e).name)}${e.slot ? '' : ' — no room, it’s listed under “Not carried”'}.`); closeSheet(); V.gear(); });
    };
    $('#aiQ', root).oninput = draw; draw(); setTimeout(() => $('#aiQ', root).focus(), 50);
    $('#cuAdd', root).onclick = () => { const n = $('#cuN', root).value.trim(); if (!n) return; const s = Math.max(1, +$('#cuS', root).value || 1); const card = { name: n, stack: String(Math.max(1, +$('#cuK', root).value || 1)), extra: s > 1 ? `(Occupies ${s} Slots)` : '', body: $('#cuT', root).value ? [['p', esc($('#cuT', root).value)]] : [] }; const c = CH(); const e = addEntry(c, card, 1, target ? target.t : null); if (target && fits(c, target.t, target.i, s, e.id)) e.slot = { t: target.t, i: target.i }; save(); closeSheet(); V.gear(); };
  });
}
function drawFromPack() {
  const c = CH(); const items = c.inv.filter(e => e.slot && e.slot.t === 'pack');
  if (!items.length) { toast('Nothing in your backpack.'); return; }
  openSheet(`<h3>Draw from pack</h3><p class="sm muted">In combat this is a maneuver: name the item, roll a d10. If the roll is at least one of its slot numbers, you pull it out.</p><div class="list">${items.map(e => `<div class="li row" data-draw="${e.id}"><span class="sp">${esc(cardOf(e).name)}</span><span class="badge">slot ${e.slot.i + 1}${slotsOf(cardOf(e)) > 1 ? '–' + (e.slot.i + slotsOf(cardOf(e))) : ''}</span></div>`).join('')}</div>`, root => {
    $$('[data-draw]', root).forEach(li => li.onclick = () => {
      const e = c.inv.find(x => x.id === li.dataset.draw); const d = rnd(10); const ok = d >= e.slot.i + 1;
      const hand = ok ? firstFit(c, 'hand', slotsOf(cardOf(e)), e.id) : -1;
      let msg = `d10 = <b>${d}</b> vs slot ${e.slot.i + 1}: ${ok ? '<span style="color:var(--good)">you get it</span>' : '<span style="color:var(--bad)">not this time</span> — you can rearrange your pack instead'}.`;
      if (ok && hand >= 0) { moveEntry(c, e, 'hand', hand); msg += ' It’s in your hand.'; } else if (ok) msg += ' Your hands are full: swap or drop something first (Gear tab).';
      addLog(`<b>Draw from pack</b> (${esc(cardOf(e).name)}): ${msg}`); save(); openSheet(`<div class="result">${msg}</div><button class="btn block" style="margin-top:10px" onclick="closeSheet();V.gear()">OK</button>`);
    });
  });
}

/* ---------------- attacks & spells ---------------- */
function bestChar(c, letters) { return letters.reduce((b, k) => (+c[k] || 0) > (+c[b] || 0) ? k : b, letters[0]); }
function dmgText(s, c, k) { return strip(s).replace(/(\d+)\s*\+\s*(?:A or S|S or A|A|S|M)\b/g, (m, n) => `${+n + (+c[k] || 0)}`).replace(/\b(A or S|S or A)\b/g, `${k}(${signed(+c[k] || 0)})`); }
function attackRoll(e) {
  const c = CH(); const cd = cardOf(e); const w = weaponInfo(cd);
  const letters = (w.attack.match(/\+\s*([ASM](?:\s*or\s*[ASM])?)/) || [, 'S'])[1].split(/\s*or\s*/);
  const k = bestChar(c, letters);
  const hasExp = w.type && c.exp.includes(w.type);
  const r = doTest({ mod: +c[k] || 0, edges: S.roll.edges, banes: S.roll.banes, bonus: S.roll.bonus, label: `${cd.name} attack`, charKey: k });
  const extra = rr => rr.tier === 1 ? (rr.doom ? `<b>Miss — doom.</b> A melee target can counter with tier 3 damage. Ranged: you hit an adjacent ally (tier 3 damage).` : `<b>Miss.</b> Melee: the target can counter. Ranged: if the target is next to your allies, roll any die — odd hits one of them (tier 2 damage).`)
    : `<b>Hit:</b> ${esc(dmgText(rr.tier === 2 ? w.t2 : w.t3, c, k))}${/\bdam\b/.test(rr.tier === 2 ? w.t2 : w.t3) ? '' : ' dam'}${rr.crit ? '<br><span class="crit">Crit:</span> you get another action.' : ''}<div class="xs faint">${esc(w.range)} · ${esc(w.quals)}</div>`;
  r.onEffort = rr => showTestSheet(rr, extra, w.type);
  showTestSheet(r, extra, hasExp ? w.type : null);
  if (!hasExp) setTimeout(() => { const se = $('#spendEff'); if (se) se.remove(); }, 0);
}
function castSpell(e) {
  const c = CH(); const cd = cardOf(e); const rank = cd.rank || 0;
  if (e.ud != null && e.ud <= 0) { toast('This spellbook has no UD left. It recharges when you finish a rest.'); return; }
  const tiers = spellTiers(cd); const hasExp = cd.disc && c.exp.includes(cd.disc);
  const r = doTest({ mod: +c.M || 0, edges: S.roll.edges, banes: S.roll.banes, bonus: S.roll.bonus, label: `Cast ${cd.name}`, charKey: 'M' });
  let udMsg = '';
  if (e.ud != null) udMsg = r.crit ? 'Crit: no need to roll the book’s UD.' : rollUD(e);
  let back = '';
  const Btab = D.tables.find(t => t.name === 'Backlashes');
  if (r.doom) back = '<div class="notice"><b>Doom: BACKLASH!</b><br>' + rollTable(Btab.gid, rank).html + '</div>';
  else if (r.tier === 1) { const d = rnd(10); back = `<div class="${d + rank >= 8 ? 'notice' : ''}"><b>Chaos roll</b>: d10 ${d} + rank ${rank} = ${d + rank} → ${d + rank >= 8 ? '<b>BACKLASH!</b><br>' + rollTable(Btab.gid, rank).html : 'no backlash'}</div>`; }
  const extra = rr => `<b>${TIER_LBL[rr.tier]}:</b> ${fmt(tiers[rr.tier - 1] || '(see card)', { noTables: true })}<div class="xs faint" style="margin-top:4px">You may take a lower tier if you prefer.</div>${back ? '<div style="margin-top:8px">' + back + '</div>' : ''}<div class="sm" style="margin-top:8px">Spellbook ${udMsg}</div>`;
  save(); addLog(`<b>${esc(cd.name)}</b>: ${udMsg}${back ? ' · ' + strip(back).slice(0, 120) : ''}`);
  r.onEffort = rr => showTestSheet(rr, extra, cd.disc);
  showTestSheet(r, extra, hasExp ? cd.disc : null);
  if (!hasExp) setTimeout(() => { const se = $('#spendEff'); if (se) se.remove(); }, 0);
}

/* ---------------- roll tab ---------------- */
V.roll = () => {
  const c = CH(); setTitle(`${c.name} · Roll`); const R = S.roll;
  const hands = c.inv.filter(e => e.slot && e.slot.t === 'hand');
  const weapons = hands.filter(e => isWeapon(cardOf(e))), spells = hands.filter(e => cardOf(e).cat === 'Spellbook');
  $('#main').innerHTML = `<div class="card"><h3>Test</h3>
      <div class="lbl">Characteristic</div><div class="grid3" style="margin:6px 0 10px">${[['A', 'Agility'], ['M', 'Mind'], ['S', 'Strength']].map(([k, n]) => `<div class="stat ${R.ch === k ? 'on' : ''}" data-ch="${k}" style="${R.ch === k ? 'border-color:var(--accent);background:#3a2b2a' : ''}"><div class="v">${signed(+c[k] || 0)}</div><div class="k">${n}</div></div>`).join('')}</div>
      <div class="lbl">Edges &amp; banes</div><div class="chips" style="margin:6px 0 10px">${[0, 1, 2].map(n => `<span class="chip ${R.edges === n ? 'on' : ''}" data-ed="${n}">${['No edge', 'Edge +2', 'Double edge'][n]}</span>`).join('')}</div>
      <div class="chips" style="margin:0 0 10px">${[0, 1, 2].map(n => `<span class="chip ${R.banes === n ? 'on' : ''}" data-ba="${n}">${['No bane', 'Bane −2', 'Double bane'][n]}</span>`).join('')}</div>
      <div class="row"><span class="lbl">Other bonus</span><button class="btn sm" data-bo="-1">−</button><b style="min-width:30px;text-align:center">${signed(R.bonus)}</b><button class="btn sm" data-bo="1">+</button><span class="xs faint">assists, gear</span></div>
      <button class="btn primary block" id="rollTest" style="margin-top:12px">Roll 2d10 ${signed(+c[R.ch] || 0)}</button></div>
    ${weapons.length || spells.length ? `<div class="card"><h3>In your hands</h3><div class="col">${weapons.map(e => `<button class="btn" data-atk="${e.id}">⚔ ${esc(cardOf(e).name)} <span class="faint sm">${esc(weaponInfo(cardOf(e)).attack)}</span></button>`).join('')}${spells.map(e => `<button class="btn" data-cast="${e.id}">✨ ${esc(cardOf(e).name)} <span class="faint sm">UD ${e.ud ?? '–'}/${e.udMax ?? '–'}</span></button>`).join('')}</div></div>` : `<p class="sm muted">Put a weapon or spellbook in your hands (Gear tab) to attack or cast from here.</p>`}
    <div class="card"><h3>Dice</h3><div class="dicegrid">${['1d6', '2d6', '3d6', '1d10', '2d10', '1d100', '4d6', '1d20'].map(x => `<button class="btn" data-dice="${x}">${x}</button>`).join('')}</div><div id="diceOut"></div></div>
    <div class="card"><h3>Recent rolls</h3>${S.log.slice(0, 15).map(l => `<div class="logitem"><div class="when">${new Date(l.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${l.who ? ' · ' + esc(l.who) : ''}</div>${l.h}</div>`).join('') || '<p class="muted sm">Nothing yet.</p>'}</div>`;
  const re = () => { save(); V.roll(); };
  $$('[data-ch]').forEach(x => x.onclick = () => { R.ch = x.dataset.ch; re(); });
  $$('[data-ed]').forEach(x => x.onclick = () => { R.edges = +x.dataset.ed; re(); });
  $$('[data-ba]').forEach(x => x.onclick = () => { R.banes = +x.dataset.ba; re(); });
  $$('[data-bo]').forEach(x => x.onclick = () => { R.bonus += +x.dataset.bo; re(); });
  $('#rollTest').onclick = () => quickTest(R.ch);
  $$('[data-atk]').forEach(b => b.onclick = () => attackRoll(c.inv.find(e => e.id === b.dataset.atk)));
  $$('[data-cast]').forEach(b => b.onclick = () => castSpell(c.inv.find(e => e.id === b.dataset.cast)));
  $$('[data-dice]').forEach(b => b.onclick = () => { const r = rollExpr(b.dataset.dice); const h = `<b>${b.dataset.dice}</b>: ${r.text} = <b>${r.total}</b>`; addLog(h); $('#diceOut').innerHTML = `<div class="result" style="text-align:center"><div class="big">${r.total}</div><div class="sm muted">${r.text}</div></div>`; });
};

/* ---------------- traits & XP ---------------- */
V.traits = ([treeId]) => {
  const c = CH(); setTitle('Traits & XP', '#/c/more');
  const have = new Set(c.traits.map(t => t.id).filter(Boolean)); const avail = (+c.txp || 0) - (+c.xpSpent || 0);
  const canBuy = T => !have.has(T.id) && (T.starting || TREES.find(t => t.name === T.tree).chains[T.chain].slice(0, T.pos).every(x => have.has(x.id)));
  const lvl = levelOf(c.txp);
  const top = `<div class="card"><div class="grid3"><div class="stat"><div class="v">${(+c.txp || 0).toLocaleString()}</div><div class="k">Total XP</div></div><div class="stat"><div class="v">${avail.toLocaleString()}</div><div class="k">To spend</div></div><div class="stat"><div class="v">${lvl}</div><div class="k">Level</div></div></div>
    <p class="xs faint" style="margin:8px 0 0">Next level at ${nextLevelAt(c.txp).toLocaleString()} TXP. Spend XP only when you finish a rest. Starting traits cost 500; each next trait in a line costs 500 more.</p>
    <div class="row" style="margin-top:8px"><input type="number" id="xpAdd" placeholder="XP gained" inputmode="numeric" style="flex:1"><button class="btn primary" id="xpGo">Add XP</button></div></div>`;
  if (!treeId) {
    $('#main').innerHTML = top + `<div class="lbl" style="margin:12px 0 6px">Trait trees</div>` + TREES.map(t => { const n = t.chains.flat().filter(x => have.has(x.id)).length; return `<a class="charcard" href="#/c/traits/${t.id}"><div class="sp"><b>${esc(t.name)}</b>${n ? ` <span class="badge">${n} owned</span>` : ''}<div class="sm muted">${esc(t.desc.trim())}</div></div><span class="faint">›</span></a>`; }).join('');
  } else {
    const t = TREES.find(x => x.id === treeId);
    $('#main').innerHTML = top + `<h2>${esc(t.name)}</h2><p class="sm muted">${esc(t.desc)}</p>` + t.chains.map((ch, ci) => `<div class="card"><div class="lbl">Line ${ci + 1}</div>${ch.map(T => { const own = have.has(T.id), ok = canBuy(T); return `<div class="trait ${own ? 'owned' : ok ? '' : 'locked'}"><div class="row"><b>${esc(T.name)}</b><span class="sp"></span><span class="badge">${T.cost.toLocaleString()} XP</span></div><div class="sm">${fmt(T.html, { rules: true })}</div>${own ? '<span class="badge" style="color:var(--good)">Owned</span>' : ok ? `<button class="btn sm ${avail >= T.cost ? 'primary' : ''}" data-buy="${T.id}">${avail >= T.cost ? 'Buy' : `Need ${(T.cost - avail).toLocaleString()} more XP`}</button>` : '<span class="xs faint">Buy the trait above it first.</span>'}</div>`; }).join('')}</div>`).join('');
  }
  $('#xpGo').onclick = () => { const n = +$('#xpAdd').value || 0; if (!n) return; c.txp = (+c.txp || 0) + n; save(); toast(`+${n} XP${levelOf(c.txp) > lvl ? ` — level ${levelOf(c.txp)}!` : ''}`); V.traits([treeId]); };
  $$('[data-buy]').forEach(b => b.onclick = () => { const T = TRAITS[b.dataset.buy]; const av = (+c.txp || 0) - (+c.xpSpent || 0); if (av < T.cost) { toast('Not enough XP.'); return; } if (!confirm(`Spend ${T.cost} XP on ${T.name}?`)) return; c.xpSpent = (+c.xpSpent || 0) + T.cost; c.traits.push({ id: T.id }); save(); toast(`Learned ${esc(T.name)}.`); V.traits([treeId]); });
};

/* ---------------- rules tab ---------------- */
let IDX = null;
function buildIndex() {
  IDX = [];
  for (const [key, bk] of Object.entries(D.books)) bk.blocks.forEach((b, i) => {
    if (b.t !== 'h') return; let txt = '';
    for (let j = i + 1; j < bk.blocks.length && txt.length < 1200; j++) { const x = bk.blocks[j]; if (x.t === 'h') break; txt += ' ' + strip(x.t === 'table' ? x.rows.map(r => r.join(' ')).join(' ') : x.t === 'tier' ? x.cells.join(' ') : x.text); }
    IDX.push({ type: bk.title, title: b.text, text: (b.text + ' ' + txt).toLowerCase(), snip: txt.trim().slice(0, 110), act: ['rule', b.id], w: 2 + (5 - Math.min(b.lvl, 5)) * 0.4 });
  });
  D.items.forEach(c => IDX.push({ type: c.cat === 'Spellbook' ? 'Spell' : 'Item', title: c.name, text: (c.name + ' ' + (c.cat || '') + ' ' + cardText(c)).toLowerCase(), snip: `${c.cat || ''} · ${c.price || ''}`, act: ['item', c.id], w: 3.5 }));
  D.tables.forEach(t => IDX.push({ type: 'Table', title: t.name, text: (t.name + ' table').toLowerCase(), snip: 'Roll ' + t.die, act: ['table', t.gid], w: 4 }));
}
function search(q) {
  if (!IDX) buildIndex(); q = q.toLowerCase().trim(); if (!q) return [];
  const toks = q.split(/\s+/); const out = [];
  for (const e of IDX) { if (!toks.every(t => e.text.includes(t))) continue; const tl = e.title.toLowerCase(); let s = e.w; if (tl === q) s += 100; else if (tl.startsWith(q)) s += 60; else if (tl.includes(q)) s += 35; s += toks.filter(t => tl.includes(t)).length * 8; out.push([s, e]); }
  return out.sort((a, b) => b[0] - a[0]).slice(0, 40).map(x => x[1]);
}
V.rules = ([sub, ...rest]) => {
  const c = CH(); setTitle('Rules', sub ? '#/c/rules' : null);
  if (sub === 'book') return V.book(rest);
  if (sub === 'cheat') return V.cheat();
  if (sub === 'items') return V.items(rest);
  $('#main').innerHTML = `<input id="rq" type="search" placeholder="Search rules, items, spells…" autocomplete="off"><div id="rres" class="hits"></div>
    <div id="rhome"><div class="grid2" style="margin-top:12px">
      <a class="btn" href="#/c/rules/cheat">📋 Cheat sheet</a><a class="btn" href="#/c/rules/items/spells">✨ Spells</a>
      <a class="btn" href="#/c/rules/items/items">🎒 Items</a><a class="btn" href="#/c/rules/book/rules">📕 Rules book</a>
      <a class="btn" href="#/c/rules/book/chars">📗 Characters book</a><a class="btn" href="#/c/traits">🌳 Trait trees</a></div>
      <div class="card" style="margin-top:12px"><h3>Conditions</h3>${COND_NAMES.map(k => `<p class="sm"><b>${k[0].toUpperCase() + k.slice(1)}:</b> ${esc(CONDS[k]?.text || '')}</p>`).join('')}</div></div>`;
  $('#rq').oninput = () => {
    const R = search($('#rq').value); $('#rhome').hidden = !!$('#rq').value.trim();
    $('#rres').innerHTML = R.map((e, i) => `<a href="#" data-ri="${i}"><span class="badge">${esc(e.type)}</span> <b>${esc(e.title)}</b><div class="s">${esc(e.snip)}</div></a>`).join('') || ($('#rq').value.trim() ? '<p class="muted">No results.</p>' : '');
    $$('[data-ri]').forEach(a => a.onclick = ev => { ev.preventDefault(); const e = R[+a.dataset.ri]; e.act[0] === 'rule' ? openRule(e.act[1]) : e.act[0] === 'item' ? openItem(e.act[1]) : openTable(e.act[1]); });
  };
};
V.book = ([key, hid]) => {
  const bk = D.books[key]; setTitle(bk.title, '#/c/rules');
  const i = hid && HEAD[hid] ? HEAD[hid].i : 0;
  const ch = CHAPTERS[key].find(x => i >= x.start && i < x.end) || CHAPTERS[key][0];
  const idx = CHAPTERS[key].indexOf(ch);
  $('#main').innerHTML = `<select id="chSel">${CHAPTERS[key].map((x, j) => `<option value="${x.id || ''}" ${j === idx ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select>
    <div class="content">${blocksHTML(bk.blocks.slice(ch.start, ch.end))}</div>
    <div class="grid2" style="margin-top:16px">${idx > 0 ? `<a class="btn" href="#/c/rules/book/${key}/${CHAPTERS[key][idx - 1].id || ''}">‹ Previous</a>` : '<span></span>'}${CHAPTERS[key][idx + 1] ? `<a class="btn" href="#/c/rules/book/${key}/${CHAPTERS[key][idx + 1].id}">Next ›</a>` : ''}</div>`;
  $('#chSel').onchange = e => { location.hash = `#/c/rules/book/${key}/${e.target.value}`; };
  if (hid && i !== ch.start) requestAnimationFrame(() => { const el = document.getElementById(hid); if (el) { el.scrollIntoView(); window.scrollBy(0, -70); } });
};
V.items = ([kind]) => {
  const spells = kind === 'spells'; setTitle(spells ? 'Spells' : 'Items', '#/c/rules');
  const cats = spells ? ['All', 'Alteration', 'Benefaction', 'Conjuration', 'Elemental', 'Illusion', 'Necromancy'] : ['All', ...new Set(D.items.filter(c => c.cat !== 'Spellbook').map(c => c.cat))];
  const st = V.items[kind] ||= { f: 'All', q: '' };
  const draw = () => {
    let L = D.items.filter(c => spells ? c.cat === 'Spellbook' : c.cat !== 'Spellbook');
    if (st.f !== 'All') L = L.filter(c => spells ? c.disc === st.f : c.cat === st.f);
    if (st.q) { const q = st.q.toLowerCase(); L = L.filter(c => (c.name + ' ' + cardText(c)).toLowerCase().includes(q)); }
    if (spells) L = [...L].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
    $('#ilist').innerHTML = L.map(c => `<a href="#" data-it="${c.id}"><b>${esc(c.name)}</b> <span class="s">${spells ? `Rank ${c.rank} · ${esc(c.disc || '')} · ${esc(c.cast || '')}` : `${esc(c.cat || '')} · ${esc(c.price || '')}`}</span></a>`).join('') || '<p class="muted">No matches.</p>';
    $$('[data-it]').forEach(a => a.onclick = ev => { ev.preventDefault(); openItem(a.dataset.it); });
  };
  $('#main').innerHTML = `<input id="iq" type="search" placeholder="Filter…" value="${esc(st.q)}"><div class="chips" style="margin:10px 0">${cats.map(x => `<span class="chip ${st.f === x ? 'on' : ''}" data-f="${esc(x)}">${esc(x)}</span>`).join('')}</div><div id="ilist" class="hits"></div>`;
  $('#iq').oninput = e => { st.q = e.target.value; draw(); };
  $$('[data-f]').forEach(ch => ch.onclick = () => { st.f = ch.dataset.f; $$('[data-f]').forEach(x => x.classList.toggle('on', x === ch)); draw(); });
  draw();
};
V.cheat = () => {
  setTitle('Cheat sheet', '#/c/rules');
  const L = (id, t) => HEAD[id] ? `<span class="rlink" data-h="${id}">${t}</span>` : t;
  $('#main').innerHTML = `<div class="cheat">
    <div class="card"><h3>${L('rules-tests', 'Tests')}</h3><ul><li>Roll <b>2d10 + characteristic</b>.</li><li><span class="g g1">≤11</span> fail · <span class="g g2">12–16</span> partial or at a cost · <span class="g g3">17+</span> success.</li><li><b>Crit</b> natural 19–20: tier 3 + extra (attacks: another action). <b>Doom</b> natural 2–3: tier 1 + setback.</li><li>No retry unless the situation really changes.</li></ul></div>
    <div class="card"><h3>${L('rules-edges-and-banes', 'Edges & banes')}</h3><ul><li>Edge +2, bane −2. Two or more: double — no number, shift a tier instead.</li><li>Edge and bane cancel. Double edge + bane = edge. Double bane + edge = bane.</li></ul></div>
    <div class="card"><h3>${L('rules-effort-expertise', 'Effort & expertise')}</h3><ul><li>After a non-doom test your expertise applies to: spend 1 Effort → +1 tier.</li><li>One expertise and 1 Effort per test. Effort comes back on a rest outside the Miasma.</li><li><b>Assist</b> first: tier 1 −1 · tier 2 +1 · tier 3 +2.</li></ul></div>
    <div class="card"><h3>${L('rules-combat', 'Your turn')}</h3><ul><li>Each round a d10: 6+ means the PCs act first (Group A).</li><li><b>Fast turn</b>: a maneuver <i>or</i> an action. <b>Slow turn</b>: maneuver + action, or two maneuvers.</li><li><b>Maneuvers</b>: move, shift 1, draw from belt/pack, pick up, stand up, grab, escape grab, knockback, command pet.</li><li><b>Actions</b>: attack, flee (2× speed), ready, taunt.</li><li><b>Reaction</b> (1/round): counter a missed melee attack on you; opportunity attack when a foe leaves your reach.</li></ul></div>
    <div class="card"><h3>${L('rules-making-attacks', 'Attacks')}</h3><ul><li>Tier 1 is a miss: melee targets can counter you; ranged misses next to allies may hit them (odd die).</li><li>Edge: flanking, high ground, prone target in melee, hidden. Bane: ranged vs adjacent, cover, dim light (darkness: double bane).</li></ul></div>
    <div class="card"><h3>${L('rules-damage-and-death', 'Damage')}</h3><ul><li>AD first, then Stamina, then 1 wound per point. Each wound fills a backpack slot.</li><li>Wound + item in a slot: −1 speed. All 10 backpack slots wounded: dead.</li><li><b>P</b> damage ignores AD.</li></ul></div>
    <div class="card"><h3>${L('rules-resting', 'Resting')}</h3><ul><li>6 hours (4 asleep) + 1 ration: all Stamina, −1 wound, Effort back (not in the Miasma).</li><li>One activity: craft, Good Night’s Rest, harvest, identify item, repair armor, seclude camp, tend wounds.</li><li>No rest for a day: exhaustion wound. No food: starvation wound.</li></ul></div>
    <div class="card"><h3>${L('rules-light', 'Light')}</h3><ul><li>Light X/Y: X squares bright, then Y dim. Torch 5/5, lantern 10/10.</li><li>Dim light: bane to attack or search. Darkness: double bane.</li></ul></div>
    <div class="card"><h3>${L('rules-spellcasting', 'Spells')}</h3><ul><li>Casting is a Mind test; the book must be in your hand. Roll the book’s UD each cast (not on a crit). Books recharge on a rest.</li><li>Tier 1: chaos roll d10 + rank, 8+ = backlash. Doom = backlash.</li></ul></div>
    <div class="card"><h3>${L('rules-inventory-slots', 'Inventory')}</h3><ul><li>2 hands, 4 belt, 3 magic item, 10 backpack slots.</li><li>To use an item it must be in a hand (armor and wearable magic items excepted).</li><li>Combat: swap hands↔belt as a maneuver; draw from pack with a d10 ≥ the item’s slot number.</li></ul></div>
  </div>`;
};

/* ---------------- more ---------------- */
V.more = () => {
  const c = CH(); setTitle('More');
  $('#main').innerHTML = `<div class="col">
    <a class="btn block" href="#/edit">✎ Edit ${esc(c.name)}</a>
    <a class="btn block" href="#/c/traits">🌳 Traits &amp; XP</a>
    <a class="btn block" href="#/c/notes">📝 Village &amp; notes</a>
    <a class="btn block" href="#/">👥 Switch character</a>
    <a class="btn block primary" href="#/new">+ Create new character</a></div>
    <div class="card" style="margin-top:14px"><h3>Saves</h3><p class="sm">Everything saves automatically on this phone, in this browser. Updates to the app never erase it. Export a backup now and then, or to move to another device. ${S.lastExport ? `Last backup: ${new Date(S.lastExport).toLocaleDateString()}.` : 'No backup yet.'}</p>
      <div class="grid2"><button class="btn" id="expAll">Export all</button><label class="btn">Import<input type="file" id="imp" accept=".json,application/json" hidden></label></div>
      <div class="grid2" style="margin-top:8px"><button class="btn" id="expOne">Export ${esc(c.name)}</button><button class="btn" id="dup">Duplicate</button></div>
      ${localStorage.getItem(BACKUP_KEY) ? '<button class="btn block" id="restoreBk" style="margin-top:8px">Restore automatic backup</button>' : ''}
      <button class="btn bad block" id="delChar" style="margin-top:8px">Delete ${esc(c.name)}</button></div>
    <div class="card"><h3>Install</h3><p class="sm">iPhone: Share → <b>Add to Home Screen</b>. Android: menu → <b>Install app</b>. It then works offline, and iPhone keeps your saves safe from Safari’s 7-day cleanup.</p></div>
    <p class="xs faint">Unofficial fan tool for the MCDM <i>Crows</i> public playtest 3. Game text belongs to MCDM.</p>`;
  const dl = (obj, name) => { const b = new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  $('#expAll').onclick = () => { S.lastExport = Date.now(); save(); dl(S, `crows-player-${new Date().toISOString().slice(0, 10)}.json`); };
  $('#expOne').onclick = () => dl({ crowsCharacter: c }, `${(c.name || 'crow').replace(/[^\w-]+/g, '_')}.json`);
  $('#dup').onclick = () => { const n = JSON.parse(JSON.stringify(c)); n.id = uid(); n.name += ' (copy)'; S.chars.push(n); S.active = n.id; save(); toast('Duplicated.'); location.hash = '#/c/sheet'; };
  $('#delChar').onclick = () => { if (!confirm(`Delete ${c.name} from this phone? Export first if you might want them back.`)) return; S.chars = S.chars.filter(x => x !== c); S.active = S.chars[0]?.id || null; save(); location.hash = '#/'; };
  bindImport($('#imp'));
  if ($('#restoreBk')) $('#restoreBk').onclick = () => { if (!confirm('Replace everything with the automatic backup?')) return; localStorage.setItem(KEY, localStorage.getItem(BACKUP_KEY)); S = load(); route(); };
};
function bindImport(inp) {
  if (!inp) return;
  inp.onchange = e => { const f = e.target.files[0]; if (!f) return; f.text().then(t => {
    try {
      const o = JSON.parse(t);
      if (o.crowsCharacter) { const n = fixChar(o.crowsCharacter); if (S.chars.some(x => x.id === n.id)) n.id = uid(); S.chars.push(n); S.active = n.id; save(); toast(`Imported ${esc(n.name)}.`); location.hash = '#/c/sheet'; route(); return; }
      if (Array.isArray(o.chars)) { if (S.chars.length && !confirm('Replace all characters on this phone with the file’s?')) return; localStorage.setItem(KEY, JSON.stringify(o)); S = load(); toast('Save file imported.'); location.hash = S.active ? '#/c/sheet' : '#/'; route(); return; }
      throw 0;
    } catch (err) { toast('That file isn’t a Crows Player save.'); }
  }); };
}
V.notes = () => {
  const c = CH(); setTitle('Village & notes', '#/c/more');
  $('#main').innerHTML = `<div class="card col"><label class="col sm"><span class="lbl">Village</span><input data-n="village" value="${esc(c.village)}"></label><label class="col sm"><span class="lbl">NPC connection</span><input data-n="npc" value="${esc(c.npc)}"></label></div>
    <div class="card"><span class="lbl">Notes</span><textarea data-n="notes" style="min-height:300px;margin-top:6px" placeholder="Clues, debts, rumors, maps…">${esc(c.notes)}</textarea></div>`;
  $$('[data-n]').forEach(el => el.oninput = () => { c[el.dataset.n] = el.value; save(); });
};

/* ---------------- global events ---------------- */
document.addEventListener('click', e => {
  const t = e.target;
  const rl = t.closest('.rlink[data-h],[data-rule]'); if (rl) { e.preventDefault(); openRule(rl.dataset.h || rl.dataset.rule); return; }
  const tr = t.closest('[data-trait]'); if (tr) { e.preventDefault(); openSheet(traitSheetHTML(TRAITS[tr.dataset.trait])); return; }
  const il = t.closest('.ilink'); if (il) { e.preventDefault(); openItem(il.dataset.i); return; }
  const tl = t.closest('.tlink'); if (tl) { e.preventDefault(); openTable(tl.dataset.t); return; }
  const rb = t.closest('.rollbtn[data-g]'); if (rb) { const r = rollTable(rb.dataset.g); addLog(r.html); toast(r.html, 6000); return; }
  const ai = t.closest('[data-additem]'); if (ai) { const c = CH(); const en = addEntry(c, ITEM[ai.dataset.additem], 1); save(); toast(`Added ${esc(cardOf(en).name)}${en.slot ? ` to your ${SLOT_TYPES[en.slot.t][0].toLowerCase()}` : ' — no room, see Gear'}.`); closeSheet(); return; }
});
$('#scrim').onclick = closeSheet; $('#sheetX').onclick = closeSheet;
$('#back').onclick = () => { if (backTo) location.hash = backTo; else history.back(); };
$('#diceBtn').onclick = () => openSheet(`<h3>Quick dice</h3><div class="dicegrid">${['1d6', '2d6', '1d10', '2d10', '1d100', '3d6', '4d6', '1d20'].map(x => `<button class="btn" data-qd="${x}">${x}</button>`).join('')}</div><div id="qdOut"></div>`, root => $$('[data-qd]', root).forEach(b => b.onclick = () => { const r = rollExpr(b.dataset.qd); addLog(`<b>${b.dataset.qd}</b>: ${r.text} = <b>${r.total}</b>`); $('#qdOut', root).innerHTML = `<div class="result" style="text-align:center"><div class="big">${r.total}</div><div class="sm muted">${b.dataset.qd}: ${r.text}</div></div>`; }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
window.addEventListener('hashchange', route);
if (!location.hash || location.hash === '#/') { if (S.active && CH()) location.hash = '#/c/sheet'; }
route();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
