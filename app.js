/* Fourfold: colour-coded four-quadrant to-do list.
   Plain JavaScript, no build step. Everything runs locally; Google Drive sync and
   Claude sorting are optional and only used when switched on in Settings. */
'use strict';

/* ---------- constants ---------- */
const TIERS = {
  red:   { name: 'Red',   short: 'Exec & ROI', dot: '#D1293D', tint: '#FDECEE', ink: '#A3192B' },
  blue:  { name: 'Blue',  short: 'Team',       dot: '#2D6BE0', tint: '#EAF1FD', ink: '#1F4FA8' },
  green: { name: 'Green', short: 'You',        dot: '#1F9D6B', tint: '#E7F6EF', ink: '#15704C' },
  gray:  { name: 'Grey',  short: 'Admin',      dot: '#8A909A', tint: '#F0F1F3', ink: '#4B5059' }
};
const TIER_KEYS = ['red', 'blue', 'green', 'gray'];
const QUADS = [
  { id: 'do',       n: 1, name: 'Do now',   sub: 'Urgent · high impact' },
  { id: 'plan',     n: 2, name: 'Plan',     sub: 'Not urgent · high impact' },
  { id: 'delegate', n: 3, name: 'Delegate', sub: 'Urgent · lower impact' },
  { id: 'later',    n: 4, name: 'Later',    sub: 'Not urgent · lower impact' }
];
const REASONS = [
  { id: 'didnt',       label: 'Didn’t get to it',    tip: 'You plan more than fits. Keep Do now to 3 or 4 tasks.' },
  { id: 'someone',     label: 'Someone else did it', tip: 'Others often pick these up. Delegate them when you capture them.' },
  { id: 'unimportant', label: 'Wasn’t important',    tip: 'Question these when you capture them, or park them straight in Later.' },
  { id: 'duplicate',   label: 'Duplicate',           tip: 'Check the Inbox before adding.' },
  { id: 'vague',       label: 'Too vague',           tip: 'Start each task with a verb and an outcome.' }
];
const LEARN_AT = 3;              // same reason this many times for a colour = pattern learned
const INBOX_AUTOSORT_H = 24;
const RED_STALE_DAYS = 3;
const CAL_STALE_DAYS = 8;
const DATA_KEY = 'fourfold.data.v1';
const LOCAL_KEY = 'fourfold.local.v1';
const DRIVE_FILE = 'fourfold-data.json';
const DEFAULT_MODEL = 'claude-haiku-5-5';
const DAY = 864e5;

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const now = () => Date.now();
const pad = (n) => String(n).padStart(2, '0');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const today0 = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
const toISO = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDate = (d) => DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
const hm = (min) => pad(Math.floor(min / 60)) + ':' + pad(min % 60);
const hmToMin = (s, dflt) => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ''); return m ? (+m[1]) * 60 + (+m[2]) : dflt; };
const dayDiff = (iso) => Math.round((fromISO(iso) - today0()) / DAY);
const rank = (t) => (t.tier === 'red' ? 0 : t.suggestRed ? 1 : { blue: 2, green: 3, gray: 4 }[t.tier]);

function dueLabel(iso) {
  if (!iso) return '';
  const diff = dayDiff(iso);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff < 0) return 'Overdue · ' + fmtDate(fromISO(iso));
  if (diff < 7) return DAYS[fromISO(iso).getDay()];
  return fmtDate(fromISO(iso));
}
function ago(ms) {
  const s = Math.round((now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}

/* ---------- storage ---------- */
function blank() {
  return {
    v: 1, tasks: [], inbox: [], log: [], meetings: [],
    settings: { calMode: 'hybrid', calImportedAt: null, calSource: '', workStart: '08:30', workEnd: '17:30', blockMin: 45, hybridStart: '08:00', updatedAt: 0 }
  };
}
function normalise(d) {
  const b = blank();
  if (!d || typeof d !== 'object') return b;
  return {
    v: 1,
    tasks: Array.isArray(d.tasks) ? d.tasks : [],
    inbox: Array.isArray(d.inbox) ? d.inbox : [],
    log: Array.isArray(d.log) ? d.log : [],
    meetings: Array.isArray(d.meetings) ? d.meetings : [],
    outlookBlocks: Array.isArray(d.outlookBlocks) ? d.outlookBlocks : [],
    feedBlocks: Array.isArray(d.feedBlocks) ? d.feedBlocks : [],
    paBlocks: Array.isArray(d.paBlocks) ? d.paBlocks : [],
    settings: Object.assign(b.settings, d.settings || {})
  };
}
function readJSON(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
function writeJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; } }

let S = normalise(readJSON(DATA_KEY));
let L = Object.assign({ paOn: false, paFolderId: null, paFileId: null, paHash: '', paState: '', paMsg: '', paLast: 0, ghToken: '', ghGistId: null, ghOwner: '', feedHash: '', feedGeneric: false, feedState: '', feedMsg: '', feedLast: 0, msClientId: '', msTenant: '', msConnected: false, outlookState: '', outlookMsg: '', outlookLast: 0, apiKey: '', model: DEFAULT_MODEL, gClientId: '', gConnected: false, gToken: null, gTokenExp: 0, gFileId: null, lastSync: 0, syncState: 'off', syncMsg: '' }, readJSON(LOCAL_KEY) || {});
const saveLocal = () => writeJSON(LOCAL_KEY, L);
function persist() { writeJSON(DATA_KEY, S); }
function commit() { persist(); scheduleSync(); if (typeof scheduleOutlook === 'function') { scheduleOutlook(); scheduleFeed(); schedulePA(); } render(); }

/* transient UI state */
const ui = { mode: 'single', draftTier: 'auto', draftQ: 'auto', filter: 'all', deletingId: null, toast: null, calRange: 'today', calNote: '', calNoteBad: false, editingId: null, showLink: false, claudeBusy: false };

/* ---------- task helpers ---------- */
const live = (arr) => arr.filter((x) => !x.deleted);
function visibleTasks() {
  const t0 = today0().getTime();
  return live(S.tasks).filter((t) => !t.done || (t.doneAt || 0) >= t0);
}
function getTask(id) { return S.tasks.find((t) => t.id === id); }
function patchTask(id, patch, touch = true) {
  const t = getTask(id);
  if (!t) return;
  Object.assign(t, patch, { updatedAt: now() });
  if (touch) t.touchedAt = now();
  commit();
}

/* ---------- parsing ---------- */
function detect(text) {
  const t = (text || '').toLowerCase();
  if (!t.trim()) return null;
  if (/@ceo\b|\bceo\b/.test(t)) return { tier: 'red', tag: 'CEO' };
  if (/@board\b|\bboard\b/.test(t)) return { tier: 'red', tag: 'Board' };
  if (/€|\$|£|\broi\b|\bclients?\b|\bcustomers?\b|\brevenue\b|\bpricing\b|\bmargin\b/.test(t)) return { tier: 'red', tag: 'ROI' };
  if (/@team\b|@[a-z]+/.test(t)) return { tier: 'blue', tag: 'Team' };
  if (/#me\b|\blearn|\bgym\b|\bcourse\b/.test(t)) return { tier: 'green', tag: 'You' };
  return null;
}
function parseDue(text) {
  const t = (text || '').toLowerCase();
  const d0 = today0();
  if (/\btoday\b|\btonight\b|\beod\b/.test(t)) return toISO(d0);
  if (/\btomorrow\b|\btmrw\b/.test(t)) return toISO(addDays(d0, 1));
  if (/\bnext week\b/.test(t)) { const delta = ((8 - d0.getDay()) % 7) || 7; return toISO(addDays(d0, delta)); }
  const dm = /\b(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\b/.exec(t);
  if (dm) {
    let y = dm[3] ? +dm[3] : d0.getFullYear(); if (y < 100) y += 2000;
    let d = new Date(y, +dm[2] - 1, +dm[1]);
    if (!dm[3] && d < d0) d = new Date(y + 1, +dm[2] - 1, +dm[1]);
    if (!isNaN(d)) return toISO(d);
  }
  const wd = /\b(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|sday|urday)?\b/.exec(t);
  if (wd) {
    const idx = DAYS_LONG.findIndex((n) => n.startsWith(wd[1].slice(0, 3)));
    const delta = (idx - d0.getDay() + 7) % 7;
    return toISO(addDays(d0, delta));
  }
  return null;
}
function cleanTitle(raw) {
  let t = raw
    .replace(/[@#][\w-]+/g, '')
    .replace(/\b(today|tonight|eod|tomorrow|tmrw|next week)\b/ig, '')
    .replace(/\b(on |by )?(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(day|nesday|sday|urday)?\b/ig, '')
    .replace(/\b(on |by )?\d{1,2}[\/.]\d{1,2}([\/.]\d{2,4})?\b/g, '')
    .replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').replace(/^[\s,.-]+|[\s,.-]+$/g, '');
  if (!t) t = raw.trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function isUrgent(due) { return !!due && dayDiff(due) <= 1; }
function autoQuadrant(tier, due) {
  const urgent = isUrgent(due);
  const high = tier === 'red' || tier === 'blue';
  if (urgent && high) return 'do';
  if (high || tier === 'green') return 'plan';
  if (urgent) return 'delegate';
  return 'later';
}
function infer(text, tierPick, qPick) {
  const det = detect(text);
  const due = parseDue(text);
  let tier, tag, suggestRed = false, suggestTag = '';
  if (tierPick && tierPick !== 'auto') {
    tier = tierPick; tag = det && det.tier === tier ? det.tag : TIERS[tier].short;
  } else if (det && det.tier === 'red') {
    tier = /@(?!ceo\b|board\b)[a-z]+/i.test(text) ? 'blue' : 'gray';
    tag = TIERS[tier].short; suggestRed = true; suggestTag = det.tag;
  } else {
    tier = det ? det.tier : 'gray'; tag = det ? det.tag : TIERS[tier].short;
  }
  const q = qPick && qPick !== 'auto' ? qPick : autoQuadrant(suggestRed ? 'red' : tier, due);
  return { tier, tag, due, q, suggestRed, suggestTag };
}
function newTask(fields) {
  const t = now();
  return Object.assign({ id: uid(), title: '', tier: 'gray', tag: 'Admin', q: 'later', due: null, who: '', follow: null, done: false, doneAt: null, suggestRed: false, suggestTag: '', createdAt: t, updatedAt: t, touchedAt: t, deleted: false }, fields);
}
function taskFromText(raw, tierPick, qPick) {
  const d = infer(raw, tierPick, qPick);
  return newTask({ title: cleanTitle(raw), tier: d.tier, tag: d.tag, q: d.q, due: d.due, suggestRed: d.suggestRed, suggestTag: d.suggestTag });
}
function splitDump(text) {
  const parts = (text || '').split(/\n|;|•/).map((x) => x.trim()).filter(Boolean);
  let out = [];
  parts.forEach((p) => p.split(/(?<=[.!?])\s+(?=[A-Z0-9@#"“'])/).forEach((x) => out.push(x)));
  if (out.length === 1 && out[0].includes(',')) {
    const bits = out[0].split(',').map((x) => x.trim()).filter(Boolean);
    if (bits.length > 1 && bits.every((b) => b.split(/\s+/).length <= 7)) out = bits;
  }
  return out.map((x) => x.replace(/^([-*–]|\d+[.)])\s*/, '').replace(/[.!?]+$/, '').trim()).filter((x) => x.length > 1);
}

/* ---------- actions ---------- */
function addFromDraft() {
  const input = $('#draft');
  const raw = input.value.trim();
  if (!raw) { input.focus(); return; }
  S.tasks.unshift(taskFromText(raw, ui.draftTier, ui.draftQ));
  input.value = ''; ui.draftTier = 'auto'; ui.draftQ = 'auto';
  commit(); renderAddCard(); input.focus();
}
function saveDump() {
  const box = $('#dump');
  const items = splitDump(box.value);
  if (!items.length) { box.focus(); return; }
  const t = now();
  items.forEach((text) => S.inbox.push({ id: uid(), text, at: t, updatedAt: t, deleted: false }));
  box.value = ''; updateDumpHint();
  showToast(items.length + (items.length === 1 ? ' item' : ' items') + ' saved to your Inbox.');
  commit();
}
function acceptInbox(id) {
  const it = S.inbox.find((x) => x.id === id);
  if (!it) return;
  S.tasks.unshift(taskFromText(it.text));
  it.deleted = true; it.updatedAt = now();
}
function autoSortInbox() {
  const cutoff = now() - INBOX_AUTOSORT_H * 3600e3;
  const old = live(S.inbox).filter((it) => it.at <= cutoff);
  if (!old.length) return false;
  old.forEach((it) => acceptInbox(it.id));
  return true;
}
function learnedReason(tier) {
  const counts = {};
  live(S.log).filter((l) => l.tier === tier).forEach((l) => { counts[l.reason] = (counts[l.reason] || 0) + 1; });
  let best = null;
  Object.keys(counts).forEach((k) => { if (counts[k] >= LEARN_AT && (!best || counts[k] > counts[best])) best = k; });
  return best;
}
function removeTask(id, reason, auto) {
  const t = getTask(id);
  if (!t) return;
  t.deleted = true; t.updatedAt = now();
  let logId = null;
  if (reason) {
    logId = uid();
    S.log.push({ id: logId, tier: t.tier, q: t.q, reason, at: now(), updatedAt: now(), deleted: false });
  }
  ui.deletingId = null;
  const label = reason ? REASONS.find((r) => r.id === reason).label : '';
  const text = auto ? `Removed. Logged as “${label}”, a learned pattern, so no question.`
    : reason ? `Removed. Logged as “${label}”.` : 'Removed.';
  showToast(text, () => {
    t.deleted = false; t.updatedAt = now();
    if (logId) { const l = S.log.find((x) => x.id === logId); if (l) { l.deleted = true; l.updatedAt = now(); } }
    commit();
  });
  commit();
}
function askDelete(id) {
  const t = getTask(id);
  if (!t) return;
  const pattern = learnedReason(t.tier);
  if (pattern) { removeTask(id, pattern, true); return; }
  ui.deletingId = ui.deletingId === id ? null : id;
  render();
}

/* ---------- toast ---------- */
let toastTimer = null;
function showToast(text, undoFn) {
  ui.toast = { text, undo: undoFn || null };
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>` + (undoFn ? '<button type="button" data-act="undo">Undo</button>' : '');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; ui.toast = null; }, undoFn ? 8000 : 4000);
}

/* ---------- rendering ---------- */
function tagHTML(t) {
  const c = TIERS[t.tier];
  return `<span class="tag" style="background:${c.tint};color:${c.ink}"><span class="dot sm" style="background:${c.dot}"></span>${esc(t.tag || c.short)}</span>`;
}
function taskHTML(t) {
  const c = TIERS[t.tier];
  const meta = [tagHTML(t)];
  if (t.suggestRed && !t.done) {
    meta.push(`<span class="suggest">Red? ${esc(t.suggestTag)}<button type="button" class="yes" data-act="red-yes" data-id="${t.id}">Confirm</button><button type="button" class="no" data-act="red-no" data-id="${t.id}">No</button></span>`);
  }
  if (t.due) meta.push(`<span${dayDiff(t.due) < 0 && !t.done ? ' class="alert"' : ''}>${esc(dueLabel(t.due))}</span>`);
  if (t.who) meta.push(`<span>Delegated to ${esc(t.who)}</span>`);
  if (t.follow && !t.done && dayDiff(t.follow) < 0) meta.push('<span class="alert">Follow-up overdue</span>');
  const staleDays = Math.floor((now() - (t.touchedAt || t.createdAt)) / DAY);
  if (t.tier === 'red' && !t.done && staleDays >= RED_STALE_DAYS) {
    meta.push(`<span class="alert">No update in ${staleDays} days <button type="button" class="link-btn" data-act="touch" data-id="${t.id}">Still on it</button></span>`);
  }
  const learned = learnedReason(t.tier);
  let reasons = '';
  if (ui.deletingId === t.id) {
    reasons = `<div class="reasons"><strong>Why remove it? Fourfold asks until it learns your pattern for ${esc(c.name.toLowerCase())} tasks.</strong><div class="opts">` +
      REASONS.map((r) => `<button type="button" data-act="reason" data-id="${t.id}" data-v="${r.id}">${esc(r.label)}</button>`).join('') +
      `<button type="button" class="plain" data-act="reason" data-id="${t.id}" data-v="">Skip, just remove</button>` +
      `<button type="button" class="plain muted" data-act="del-cancel">Keep it</button></div></div>`;
  }
  return `<div class="task${t.done ? ' done' : ''}${t.tier === 'red' && !t.done ? ' red-row' : ''}" draggable="true" data-drag="${t.id}">
    <div class="task-main">
      <input type="checkbox" data-act="toggle" data-id="${t.id}" ${t.done ? 'checked' : ''} aria-label="${t.done ? 'Reopen' : 'Complete'}: ${esc(t.title)}">
      <div class="task-body">
        <button type="button" class="task-title" data-act="edit" data-id="${t.id}">${esc(t.title)}</button>
        <div class="task-meta">${meta.join('')}</div>
      </div>
      <button type="button" class="del-btn" data-act="delete" data-id="${t.id}" aria-label="Remove: ${esc(t.title)}" title="${learned ? 'One tap: pattern learned' : 'Asks why while still learning'}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>
      </button>
    </div>${reasons}</div>`;
}
function renderQuadrants() {
  const all = visibleTasks();
  const shown = all.filter((t) => ui.filter === 'all' || t.tier === ui.filter);
  const sorter = (a, b) => (Number(a.done) - Number(b.done)) || (rank(a) - rank(b)) || ((a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0);
  let html = '';
  if (!live(S.tasks).length && !live(S.inbox).length) {
    html += `<div class="card welcome"><h2>Welcome to Fourfold</h2>
      <p class="sub">Add a task above, or switch to Brain dump and paste rough notes. Where a task sits says when you’ll do it; its colour says who it’s for.</p>
      <div class="row"><button type="button" class="btn small" data-act="examples">Load example tasks</button><button type="button" class="btn small" data-act="open-settings">Set up sync</button></div></div>`;
  }
  const exN = exampleCount();
  if (exN) {
    html += `<div class="card welcome" style="flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px">
      <span class="small">You’re looking at <strong>${exN} example ${exN === 1 ? 'item' : 'items'}</strong>. Remove them when you’re ready to start for real.</span>
      <button type="button" class="btn small primary" data-act="remove-examples">Remove example tasks</button></div>`;
  }
  html += QUADS.map((q) => {
    const list = shown.filter((t) => t.q === q.id).sort(sorter);
    const open = list.filter((t) => !t.done).length;
    return `<section class="quad" data-drop="${q.id}" aria-label="${q.name}">
      <div class="quad-head"><span class="quad-num">${q.n}</span><div class="grow"><h2>${q.name}</h2><p>${q.sub}</p></div><span class="count">${open} open</span></div>
      ${list.length ? list.map(taskHTML).join('') : `<p class="empty">${ui.filter === 'all' ? 'Nothing here.' : 'Nothing here for this colour.'}</p>`}
    </section>`;
  }).join('');
  $('#quadGrid').innerHTML = html;
}
function renderColours() {
  const open = live(S.tasks).filter((t) => !t.done);
  const total = open.length || 1;
  const red = open.filter((t) => t.tier === 'red');
  const stale = red.filter((t) => (now() - (t.touchedAt || t.createdAt)) / DAY >= RED_STALE_DAYS).length;
  const pending = open.filter((t) => t.suggestRed).length;
  const rows = [{ id: 'all', name: 'All', full: 'All colours', dot: '#15171C', count: open.length, pct: 100 }]
    .concat(TIER_KEYS.map((k) => { const n = open.filter((t) => t.tier === k).length; return { id: k, name: TIERS[k].name, full: TIERS[k].name + ' · ' + TIERS[k].short, dot: TIERS[k].dot, count: n, pct: Math.round(n / total * 100) }; }));
  $('#colours').innerHTML = `<div class="colours-head"><h3>Colours</h3><p class="sub">${red.length} of ${open.length} open tasks are red${stale ? `, ${stale} need attention` : ''}. Tap a colour to filter.</p></div>
    <div class="colour-list">${rows.map((r) => `<button type="button" class="filter-row" data-act="filter" data-v="${r.id}" aria-pressed="${ui.filter === r.id}" aria-label="Show ${esc(r.full)}">
      <span class="line"><span class="name"><span class="dot" style="background:${r.dot}"></span><span class="full-name">${esc(r.full)}</span></span><span class="muted">${r.count}<span class="full-name"> open</span></span></span>
      <span class="bar"><span style="width:${r.pct}%;background:${r.dot}"></span></span></button>`).join('')}</div>
    ${pending ? `<p class="warn-text">${pending} ${pending === 1 ? 'task is' : 'tasks are'} suggested as red and waiting for you to confirm.</p>` : ''}`;
}
function renderInbox() {
  const items = live(S.inbox);
  const card = $('#inboxCard');
  const navCount = $('#navInbox');
  if (navCount) navCount.textContent = items.length ? ' · ' + items.length : '';
  if (!items.length) { card.hidden = true; card.innerHTML = ''; return; }
  card.hidden = false;
  card.innerHTML = `<div class="row between"><div><h2>Inbox · ${items.length} to sort</h2>
      <p class="sub">Anything left for ${INBOX_AUTOSORT_H} hours sorts itself using the suggestion. Suggestions use simple rules on this device, so no AI tokens.</p></div>
      <div class="row"><button type="button" class="btn small primary" data-act="accept-all">Accept all now</button>
      <button type="button" class="btn small" data-act="claude-sort" ${ui.claudeBusy ? 'disabled' : ''} title="${L.apiKey ? 'One request for the whole inbox' : 'Add an API key in Settings first'}">${ui.claudeBusy ? 'Sorting…' : 'Sort with Claude · 1 request'}</button></div></div>` +
    items.map((it) => {
      const g = infer(it.text);
      const q = QUADS.find((x) => x.id === g.q).name;
      const left = Math.max(1, Math.ceil((it.at + INBOX_AUTOSORT_H * 3600e3 - now()) / 3600e3));
      const dot = g.suggestRed ? `<span class="dot sm dashed"></span>` : `<span class="dot sm" style="background:${TIERS[g.tier].dot}"></span>`;
      return `<div class="inbox-item"><span class="txt">${esc(it.text)}</span>
        <span class="meta">${dot}Suggests ${q} · ${g.suggestRed ? 'Red? (you confirm)' : TIERS[g.tier].name}${g.due ? ' · ' + esc(dueLabel(g.due)) : ''}</span>
        <span class="meta">Auto-sorts in ${left}h</span>
        <span class="row"><button type="button" class="btn small" data-act="inbox-accept" data-id="${it.id}">Accept</button>
        <button type="button" class="btn small" data-act="inbox-edit" data-id="${it.id}">Edit</button>
        <button type="button" class="btn small" data-act="inbox-discard" data-id="${it.id}" aria-label="Discard: ${esc(it.text)}">✕</button></span></div>`;
    }).join('');
}
function renderWaiting() {
  const list = live(S.tasks).filter((t) => !t.done && t.q === 'delegate');
  const overdue = list.filter((t) => t.follow && dayDiff(t.follow) < 0).length;
  const nextWeek = toISO(addDays(today0(), 7));
  $('#waitCard').innerHTML = `<div><h3>Waiting on</h3>${overdue ? `<p class="sub" style="color:var(--red-ink);font-weight:600">${overdue} ${overdue === 1 ? 'follow-up is' : 'follow-ups are'} overdue.</p>` : '<p class="sub">Delegated tasks. A follow-up date is optional.</p>'}</div>` +
    (list.length ? list.map((t) => {
      const name = t.who || 'Not assigned';
      let follow;
      if (t.follow) {
        const over = dayDiff(t.follow) < 0;
        follow = `<span class="follow${over ? ' over' : ''}">${over ? 'Follow-up overdue since ' : 'Follow up '}${esc(fmtDate(fromISO(t.follow)))}
          <button type="button" class="link-btn" data-act="follow-clear" data-id="${t.id}" aria-label="Clear follow-up for ${esc(t.title)}">Clear</button></span>`;
      } else {
        follow = `<button type="button" class="add-follow" data-act="follow-set" data-id="${t.id}" data-v="${nextWeek}">+ Follow up ${esc(fmtDate(fromISO(nextWeek)))}</button>`;
      }
      return `<div class="wait"><span class="avatar">${esc(name.charAt(0))}</span><div class="body"><span><strong>${esc(name)}</strong> · ${esc(t.title)}</span>${follow}</div></div>`;
    }).join('') : '<p class="empty" style="border:0;padding:0">Nothing delegated right now.</p>');
}
function renderLearning() {
  const logs = live(S.log);
  const items = TIER_KEYS.map((k) => {
    const mine = logs.filter((l) => l.tier === k);
    if (!mine.length) return '';
    const pat = learnedReason(k);
    const c = TIERS[k];
    if (pat) {
      const r = REASONS.find((x) => x.id === pat);
      return `<div class="insight"><span class="dot" style="background:${c.dot};margin-top:4px"></span><div><strong>${c.name}: usually “${esc(r.label)}”. Learned.</strong>Removing ${c.name.toLowerCase()} tasks is now one tap. ${esc(r.tip)}</div></div>`;
    }
    const counts = {};
    mine.forEach((l) => { counts[l.reason] = (counts[l.reason] || 0) + 1; });
    const topN = Math.max(...Object.values(counts));
    return `<div class="insight"><span class="dot" style="background:${c.dot};margin-top:4px"></span><div><strong>${c.name}: still learning</strong>Asks why until one reason comes up ${LEARN_AT} times (${topN} so far).</div></div>`;
  }).join('');
  $('#learnCard').innerHTML = `<div><h3>What you’re learning</h3><p class="sub">From ${logs.length} removed ${logs.length === 1 ? 'task' : 'tasks'}. Once a pattern is clear, Fourfold stops asking.</p></div>` +
    (items || '<p class="muted small" style="margin:0">Remove a task and tell Fourfold why. Patterns show up here.</p>');
}
function renderSyncChip() {
  const chip = $('#syncChip');
  chip.className = 'chip';
  if (!L.gConnected) { chip.textContent = 'Sync off'; return; }
  if (L.syncState === 'syncing') { chip.textContent = 'Syncing…'; return; }
  if (L.syncState === 'signin' || !driveToken()) { chip.classList.add('warn'); chip.textContent = 'Tap to reconnect Drive'; return; }
  if (L.syncState === 'error') { chip.classList.add('warn'); chip.textContent = 'Sync problem'; chip.title = L.syncMsg || ''; return; }
  chip.classList.add('ok'); chip.textContent = 'Synced · ' + (L.lastSync ? ago(L.lastSync) : 'Drive');
}
function renderAddCard() {
  document.querySelectorAll('[data-act=mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === ui.mode)));
  $('#singleBox').hidden = ui.mode !== 'single';
  $('#dumpBox').hidden = ui.mode !== 'dump';
  $('#tierPills').innerHTML = '<span class="label">Colour</span>' + [['auto', 'Auto', null]].concat(TIER_KEYS.map((k) => [k, TIERS[k].name, TIERS[k].dot]))
    .map(([id, label, dot]) => `<button type="button" class="pill" data-act="tier-pick" data-v="${id}" aria-pressed="${ui.draftTier === id}">${dot ? `<span class="dot" style="background:${dot}"></span>` : ''}${label}</button>`).join('');
  $('#quadPills').innerHTML = '<span class="label">Quadrant</span>' + [['auto', 'Auto']].concat(QUADS.map((q) => [q.id, q.name]))
    .map(([id, label]) => `<button type="button" class="pill" data-act="quad-pick" data-v="${id}" aria-pressed="${ui.draftQ === id}">${label}</button>`).join('');
  updatePreview();
}
function updatePreview() {
  const raw = $('#draft').value.trim();
  const el = $('#preview');
  if (!raw) { el.innerHTML = '<span class="dot" style="background:#D5D8DE"></span>Type a task to see where it lands.'; return; }
  const d = infer(raw, ui.draftTier, ui.draftQ);
  const q = QUADS.find((x) => x.id === d.q).name;
  const dot = d.suggestRed ? '<span class="dot dashed"></span>' : `<span class="dot" style="background:${TIERS[d.tier].dot}"></span>`;
  el.innerHTML = `${dot}Lands in ${q} · ${TIERS[d.tier].name}${d.suggestRed ? ' · red suggested, you confirm' : ''}${d.due ? ' · ' + esc(dueLabel(d.due)) : ''}`;
}
function updateDumpHint() {
  const n = splitDump($('#dump').value).length;
  $('#dumpHint').textContent = n ? `${n} ${n === 1 ? 'to-do' : 'to-dos'} found. They wait in the Inbox and sort themselves after ${INBOX_AUTOSORT_H} hours.` : 'No structure needed. Just get it out of your head.';
}
function render() {
  $('#todayLabel').textContent = today0().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  renderInbox(); renderQuadrants(); renderColours(); renderCalendar(); renderWaiting(); renderLearning(); renderSyncChip();
}

/* ---------- calendar: planning ---------- */
function calStatus() {
  const st = S.settings;
  if (st.calMode !== 'smart') return 'none';
  if (!st.calImportedAt || now() - st.calImportedAt > CAL_STALE_DAYS * DAY) return 'stale';
  return 'connected';
}
function planDays(range = ui.calRange) {
  const d0 = today0();
  const days = [d0];
  if (range === 'week') { let d = d0; while (days.length < 5) { d = addDays(d, 1); if (d.getDay() !== 0 && d.getDay() !== 6) days.push(d); } }
  return days;
}
function assignTasks(days) {
  const open = live(S.tasks).filter((t) => !t.done);
  const byRank = (a, b) => rank(a) - rank(b);
  const slots = days.map((d) => ({ d, tasks: [] }));
  const idxFor = (iso) => {
    if (!iso) return -1;
    const diff = dayDiff(iso);
    if (diff <= 0) return 0;
    let found = -1;
    slots.forEach((s, i) => { if (s.d <= fromISO(iso)) found = i; });
    return found === -1 ? 0 : found;
  };
  open.filter((t) => t.q === 'do').sort(byRank).forEach((t) => slots[0].tasks.push(t));
  const lastISO = toISO(days[days.length - 1]);
  const plan = open.filter((t) => t.q === 'plan').sort(byRank);
  let rr = 1;
  plan.forEach((t) => {
    if (t.due && t.due <= lastISO) { slots[idxFor(t.due)].tasks.push(t); return; }
    if (slots.length > 1) { slots[rr].tasks.push(t); rr = rr + 1 >= slots.length ? 1 : rr + 1; }
  });
  return slots;
}
function busyMinutes(day, list = S.meetings) {
  const s = day.getTime(), e = addDays(day, 1).getTime();
  return list.filter((m) => m.e > s && m.s < e)
    .map((m) => [Math.max(0, Math.round((m.s - s) / 6e4)), Math.min(1440, Math.round((m.e - s) / 6e4))])
    .sort((a, b) => a[0] - b[0]);
}
function buildEvents(range) {
  const st = S.settings;
  const mode = st.calMode === 'smart' ? 'smart' : 'hybrid';
  const block = Math.max(15, +st.blockMin || 45);
  const out = [];
  let carry = [];
  const slots = assignTasks(planDays(range || ui.calRange));
  slots.forEach((slot, si) => {
    if (mode === 'hybrid') {
      if (!slot.tasks.length) return;
      out.push({ kind: 'allday', d: slot.d, s: -1, title: `Fourfold: ${slot.tasks.length} ${slot.tasks.length === 1 ? 'task' : 'tasks'}`, desc: slot.tasks.map((t) => `[${TIERS[t.tier].name}] ${t.title}`).join('\n') });
      let start = hmToMin(st.hybridStart, 480);
      slot.tasks.filter((t) => t.tier === 'red').forEach((t) => { out.push({ kind: 'block', d: slot.d, s: start, e: start + block, task: t }); start += block; });
      return;
    }
    const busy = busyMinutes(slot.d);
    if (!carry.length && !slot.tasks.length) return;
    busy.forEach((b) => out.push({ kind: 'busy', d: slot.d, s: b[0], e: b[1] }));
    const endDay = hmToMin(st.workEnd, 1050);
    let cursor = hmToMin(st.workStart, 510);
    if (slot.d.getTime() === today0().getTime()) {
      const n = new Date(); const nowMin = n.getHours() * 60 + n.getMinutes();
      cursor = Math.max(cursor, Math.ceil(nowMin / 15) * 15);
    }
    const queue = carry.concat(slot.tasks);
    carry = [];
    queue.forEach((t) => {
      let placed = false;
      while (cursor + block <= endDay) {
        const clash = busy.find((b) => cursor < b[1] && cursor + block > b[0]);
        if (clash) { cursor = clash[1]; continue; }
        out.push({ kind: 'block', d: slot.d, s: cursor, e: cursor + block, task: t });
        cursor += block + 15; placed = true; break;
      }
      if (!placed) { if (si < slots.length - 1) carry.push(t); else out.push({ kind: 'nofit', d: slot.d, s: 9999, task: t }); }
    });
  });
  out.sort((a, b) => (a.d - b.d) || (a.s - b.s));
  return out;
}

/* ---------- calendar: .ics export ---------- */
const icsEsc = (x) => String(x).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const ymd = (d) => d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
const stamp = (d, min) => ymd(d) + 'T' + pad(Math.floor(min / 60)) + pad(min % 60) + '00';
function foldLine(line) {
  const out = []; let s = line;
  while (s.length > 60) { out.push(s.slice(0, 60)); s = ' ' + s.slice(60); }
  out.push(s); return out.join('\r\n');
}
function buildICS(events) {
  const n = new Date();
  const dtstamp = n.getUTCFullYear() + pad(n.getUTCMonth() + 1) + pad(n.getUTCDate()) + 'T' + pad(n.getUTCHours()) + pad(n.getUTCMinutes()) + pad(n.getUTCSeconds()) + 'Z';
  const seq = Math.max(0, Math.floor((now() - Date.UTC(2026, 0, 1)) / 6e4));
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fourfold//Priority Matrix//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Fourfold'];
  events.forEach((e) => {
    if (e.kind === 'allday') {
      lines.push('BEGIN:VEVENT', `UID:fourfold-day-${ymd(e.d)}@fourfold.app`, 'SEQUENCE:' + seq, 'DTSTAMP:' + dtstamp,
        'DTSTART;VALUE=DATE:' + ymd(e.d), 'DTEND;VALUE=DATE:' + ymd(addDays(e.d, 1)),
        'SUMMARY:' + icsEsc(e.title), 'DESCRIPTION:' + icsEsc(e.desc),
        'CLASS:PRIVATE', 'TRANSP:TRANSPARENT', 'X-MICROSOFT-CDO-BUSYSTATUS:FREE', 'END:VEVENT');
    } else if (e.kind === 'block') {
      const t = e.task;
      lines.push('BEGIN:VEVENT', `UID:fourfold-${t.id}@fourfold.app`, 'SEQUENCE:' + seq, 'DTSTAMP:' + dtstamp,
        'DTSTART:' + stamp(e.d, e.s), 'DTEND:' + stamp(e.d, e.e),
        'SUMMARY:' + icsEsc(t.title),
        'DESCRIPTION:' + icsEsc(`Fourfold focus block · ${QUADS.find((q) => q.id === t.q).name} · ${t.tag || TIERS[t.tier].short}`),
        'CATEGORIES:' + icsEsc(MS_CATS[t.tier].name), 'CLASS:PRIVATE', 'TRANSP:TRANSPARENT', 'X-MICROSOFT-CDO-BUSYSTATUS:FREE', 'END:VEVENT');
    }
  });
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
function downloadFile(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function exportCalendar() {
  if (calStatus() === 'stale') return;
  const events = buildEvents().filter((e) => e.kind === 'allday' || e.kind === 'block');
  if (!events.length) { ui.calNote = 'Nothing to send yet.'; ui.calNoteBad = true; renderCalendar(); return; }
  const name = ui.calRange === 'week' ? `fourfold-week-${ymd(today0())}.ics` : `fourfold-${ymd(today0())}.ics`;
  downloadFile(name, buildICS(events), 'text/calendar;charset=utf-8');
  ui.calNote = `Saved ${name}. Open it and Outlook adds ${events.length} private ${events.length === 1 ? 'event' : 'events'}. Sending a newer file should update these events rather than add copies.`;
  ui.calNoteBad = false;
  renderCalendar();
}

/* ---------- calendar: .ics import (busy times only) ---------- */
function unfoldICS(text) { return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, ''); }
function parseProp(line) {
  let inQ = false, i = 0;
  for (; i < line.length; i++) { const ch = line[i]; if (ch === '"') inQ = !inQ; else if (ch === ':' && !inQ) break; }
  if (i >= line.length) return null;
  const left = line.slice(0, i), value = line.slice(i + 1);
  const parts = left.split(';');
  const params = {};
  parts.slice(1).forEach((p) => { const j = p.indexOf('='); if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, ''); });
  return { name: parts[0].toUpperCase(), params, value: value.trim() };
}
function parseDT(value, params) {
  const v = (value || '').trim();
  if ((params && params.VALUE === 'DATE') || /^\d{8}$/.test(v)) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(v); if (!m) return null;
    return { allDay: true, ms: new Date(+m[1], +m[2] - 1, +m[3]).getTime() };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) return null;
  const a = [+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)];
  // Times with a TZID are read as local wall-clock time (fine when the calendar is in your own time zone).
  return { allDay: false, ms: m[7] ? Date.UTC(...a) : new Date(...a).getTime() };
}
function parseDuration(v) {
  const m = /^(-)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v || '');
  if (!m) return null;
  return ((+m[2] || 0) * 7 * DAY + (+m[3] || 0) * DAY + (+m[4] || 0) * 3600e3 + (+m[5] || 0) * 6e4 + (+m[6] || 0) * 1e3) * (m[1] ? -1 : 1);
}
const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function expandRule(start, rule, exset, ws, we) {
  const out = [];
  const freq = rule.FREQ, interval = Math.max(1, +(rule.INTERVAL || 1));
  const count = rule.COUNT ? +rule.COUNT : Infinity;
  const untilP = rule.UNTIL ? parseDT(rule.UNTIL, {}) : null;
  const until = untilP ? untilP.ms + (untilP.allDay ? DAY - 1 : 0) : Infinity;
  const s0 = new Date(start);
  let n = 0;
  const take = (d) => {            // returns false when we can stop
    const t = d.getTime();
    if (t < start) return true;
    if (t > until) return false;
    n++; if (n > count) return false;
    if (!exset.has(t) && t >= ws - DAY) out.push(t);
    return t < we;
  };
  const skip = (unitMs) => (count === Infinity ? Math.max(0, Math.floor((ws - start) / unitMs) - 2) : 0);
  if (freq === 'DAILY') {
    for (let i = skip(interval * DAY), k = 0; k < 4000; i++, k++) { const d = new Date(s0); d.setDate(s0.getDate() + i * interval); if (!take(d)) break; }
  } else if (freq === 'WEEKLY') {
    const days = rule.BYDAY ? rule.BYDAY.split(',').map((x) => WD[x.slice(-2)]).filter((x) => x !== undefined).sort((a, b) => a - b) : [s0.getDay()];
    const wk = new Date(s0); wk.setDate(s0.getDate() - ((s0.getDay() + 6) % 7)); // Monday of first week
    outer: for (let w = skip(interval * 7 * DAY), k = 0; k < 2000; w++, k++) {
      for (const dw of days) {
        const d = new Date(wk); d.setDate(wk.getDate() + w * interval * 7 + ((dw + 6) % 7));
        d.setHours(s0.getHours(), s0.getMinutes(), s0.getSeconds(), 0);
        if (d.getTime() < start) continue;
        if (!take(d)) break outer;
      }
    }
  } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
    const step = freq === 'MONTHLY' ? interval : interval * 12;
    const byday = rule.BYDAY && /^(-?\d)(MO|TU|WE|TH|FR|SA|SU)$/.exec(rule.BYDAY);
    for (let i = skip(step * 28 * DAY), k = 0; k < 600; i++, k++) {
      const base = new Date(s0.getFullYear(), s0.getMonth() + i * step, 1, s0.getHours(), s0.getMinutes(), s0.getSeconds());
      let d;
      if (byday) {
        const nth = +byday[1], wd = WD[byday[2]];
        if (nth > 0) { d = new Date(base); d.setDate(1 + ((wd - base.getDay() + 7) % 7) + (nth - 1) * 7); }
        else { d = new Date(base.getFullYear(), base.getMonth() + 1, 0, base.getHours(), base.getMinutes()); d.setDate(d.getDate() - ((d.getDay() - wd + 7) % 7)); }
        if (d.getMonth() !== base.getMonth()) continue;
      } else {
        d = new Date(base); d.setDate(s0.getDate()); if (d.getMonth() !== base.getMonth()) continue;
      }
      if (!take(d)) break;
    }
  } else {
    take(s0);
  }
  return out;
}
function parseICS(text, ws, we) {
  const lines = unfoldICS(text).split('\n');
  const events = []; let cur = null;
  lines.forEach((line) => {
    if (/^BEGIN:VEVENT/i.test(line)) { cur = { ex: [] }; return; }
    if (/^END:VEVENT/i.test(line)) { if (cur) events.push(cur); cur = null; return; }
    if (!cur) return;
    const p = parseProp(line); if (!p) return;
    if (p.name === 'DTSTART') cur.start = parseDT(p.value, p.params);
    else if (p.name === 'DTEND') cur.end = parseDT(p.value, p.params);
    else if (p.name === 'DURATION') cur.dur = parseDuration(p.value);
    else if (p.name === 'RRULE') { cur.rule = {}; p.value.split(';').forEach((kv) => { const [k, v] = kv.split('='); if (k) cur.rule[k.toUpperCase()] = v; }); }
    else if (p.name === 'EXDATE') p.value.split(',').forEach((v) => { const d = parseDT(v, p.params); if (d) cur.ex.push(d.ms); });
    else if (p.name === 'RECURRENCE-ID') cur.recId = parseDT(p.value, p.params);
    else if (p.name === 'UID') cur.uid = p.value;
    else if (p.name === 'STATUS') cur.status = p.value.toUpperCase();
    else if (p.name === 'TRANSP') cur.transp = p.value.toUpperCase();
    else if (p.name === 'X-MICROSOFT-CDO-BUSYSTATUS') cur.busy = p.value.toUpperCase();
  });
  const overrides = {};
  events.forEach((e) => { if (e.recId && e.uid) (overrides[e.uid] = overrides[e.uid] || new Set()).add(e.recId.ms); });
  const out = [];
  events.forEach((e) => {
    if (!e.start || e.start.allDay) return;
    if (e.status === 'CANCELLED' || e.transp === 'TRANSPARENT' || e.busy === 'FREE') return;
    const dur = e.end ? e.end.ms - e.start.ms : (e.dur || 0);
    if (dur <= 0 || dur > DAY) return;
    let starts = [e.start.ms];
    if (e.rule && !e.recId) {
      const exset = new Set(e.ex);
      (overrides[e.uid] || new Set()).forEach((x) => exset.add(x));
      starts = expandRule(e.start.ms, e.rule, exset, ws, we);
    }
    starts.forEach((s) => { if (s < we && s + dur > ws) out.push({ s, e: s + dur }); });
  });
  out.sort((a, b) => a.s - b.s);
  return out;
}
function importCalendarText(text, source) {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That file is not a calendar (.ics) file.');
  const ws = today0().getTime(), we = addDays(today0(), 21).getTime();
  const meetings = parseICS(text, ws, we);
  S.meetings = meetings;   // only start and end times are kept, never titles
  Object.assign(S.settings, { calMode: 'smart', calImportedAt: now(), calSource: source, updatedAt: now() });
  ui.calNote = `Read ${meetings.length} busy ${meetings.length === 1 ? 'slot' : 'slots'} for the next 3 weeks. Smart blocks are on.`;
  ui.calNoteBad = false;
  commit();
}
async function importFromLink(url) {
  const u = url.trim().replace(/^webcal:/i, 'https:');
  if (!/^https:\/\//i.test(u)) throw new Error('Paste the full https:// or webcal:// link.');
  let res;
  try { res = await fetch(u, { cache: 'no-store' }); }
  catch (e) { throw new Error('Your browser blocked reading that link; Outlook doesn’t allow other web apps to read it directly. Open the link, save the .ics file, and use “Import calendar file” instead.'); }
  if (!res.ok) throw new Error('The link answered with error ' + res.status + '.');
  importCalendarText(await res.text(), 'link');
}
function renderOutlookCard() {
  const blocks = (S.outlookBlocks || []).filter((b) => b.e > now()).slice(0, 12);
  const d0 = today0().getTime();
  const label = (ms) => { const d = new Date(ms); const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return (day.getTime() === d0 ? 'Today' : DAYS[d.getDay()]) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const rows = blocks.map((b) => { const t = getTask(b.taskId); const c = t ? TIERS[t.tier] : TIERS.gray;
    return `<div class="ev"><span class="when">${label(b.s)}</span><span class="dot sm" style="background:${c.dot}"></span><span class="what">${esc(t ? t.title : 'Focus block')} · private</span></div>`; }).join('');
  const here = L.msConnected;
  const st = L.outlookState;
  let status;
  if (!here) status = `<p class="muted small" style="margin:0">Outlook is connected on another device. Blocks are kept up to date from there.</p>`;
  else if (msNeedsSignIn() || st === 'signin') status = `<div class="alert-box" role="alert"><strong>Outlook needs you to sign in again.</strong>Microsoft asks for this about once a day. Nothing switches back to hybrid in the meantime.<button type="button" class="btn small" data-act="ms-connect">Reconnect Outlook</button></div>`;
  else if (st === 'error') status = `<div class="alert-box" role="alert"><strong>Outlook sync problem.</strong>${esc(L.outlookMsg)}<button type="button" class="btn small" data-act="ms-sync">Try again</button></div>`;
  else status = `<p class="note-ok">${st === 'syncing' ? 'Syncing with Outlook…' : 'Synced ' + (L.outlookLast ? ago(L.outlookLast) : '') + '. ' + esc(L.outlookMsg || '')}</p>`;
  $('#calCard').innerHTML = `
    <h3>Outlook</h3>
    <div class="mode-box">
      <div class="top-line"><strong>Mode: Smart blocks · automatic</strong><span class="muted small">Work calendar connected</span></div>
      <p>Fourfold reads when you’re busy and keeps a private ${S.settings.blockMin}-minute focus block, shown as free and coloured by Fourfold colour, in your calendar for each Do now and Plan task, over the next 5 workdays. Done or removed tasks free their block. Blocks already in your calendar stay put unless a meeting lands on them.</p>
      <div class="row">${here ? `<button type="button" class="btn small primary" data-act="ms-sync">Sync now</button><button type="button" class="btn small ghost" data-act="ms-disconnect">Disconnect Outlook</button>` : ''}</div>
    </div>
    ${status}
    <div style="display:flex;flex-direction:column;gap:8px"><strong class="small">Upcoming focus blocks</strong>${rows || '<p class="muted small" style="margin:0">No upcoming blocks yet.</p>'}</div>
    <p class="privacy"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;margin-top:1px"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>Blocks are private and shown as free, so they never block meetings and colleagues can’t see what they are. Fourfold reads only start and end times of your meetings, never titles or attendees.</p>`;
}
function upcomingBlocks() {
  // What will be (or is) in the calendar for the next 5 workdays.
  const tnow = now();
  if (L.paOn && (S.paBlocks || []).length) {
    return { from: 'outlook', rows: S.paBlocks.filter((b) => b.e > tnow && getTask(b.taskId) && !getTask(b.taskId).deleted).map((b) => ({ task: getTask(b.taskId), s: b.s })), nofit: [] };
  }
  const ev = buildEvents('week');
  return {
    from: 'plan',
    rows: ev.filter((e) => e.kind === 'block').map((e) => ({ task: e.task, s: minToDate(e.d, e.s).getTime() })),
    nofit: ev.filter((e) => e.kind === 'nofit').map((e) => e.task)
  };
}
function renderCalendar() {
  if (S.settings.calSource === 'outlook' && S.settings.calMode === 'smart') { renderOutlookCard(); return; }
  const st = calStatus();
  const smart = S.settings.calMode === 'smart';
  const imported = S.settings.calImportedAt ? ago(S.settings.calImportedAt) : '';
  const d0 = today0().getTime();
  const dayLabel = (ms) => { const d = new Date(ms); const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    return day === d0 ? 'Today' : day === d0 + DAY ? 'Tomorrow' : DAYS[d.getDay()] + ' ' + d.getDate(); };
  const up = st === 'stale' ? { rows: [], nofit: [] } : upcomingBlocks();
  let lastDay = '';
  const list = up.rows.slice(0, 15).map((r) => {
    const day = dayLabel(r.s); const head = day !== lastDay ? `<div class="ev-day">${day}</div>` : ''; lastDay = day;
    const d = new Date(r.s);
    return `${head}<div class="ev"><span class="when">${pad(d.getHours())}:${pad(d.getMinutes())}</span><span class="dot sm" style="background:${TIERS[r.task.tier].dot}"></span><span class="what"${r.task.done ? ' style="text-decoration:line-through;color:var(--muted)"' : ''}>${r.task.done ? '✓ ' : ''}${esc(r.task.title)}</span></div>`;
  }).join('');
  const nofit = up.nofit.length ? `<p class="note-bad">${up.nofit.length} ${up.nofit.length === 1 ? 'task doesn’t' : 'tasks don’t'} fit in the next 5 workdays. Move some to Later or shorten the block length in Settings.</p>` : '';

  // the manual .ics download (folded away)
  const dl = st === 'stale' ? [] : buildEvents();
  const dlRows = dl.filter((e) => e.kind !== 'busy').slice(0, 8).map((e) => {
    const lab = (e.d.getTime() === d0 ? 'Today' : DAYS[e.d.getDay()]);
    if (e.kind === 'allday') return `<div class="ev"><span class="when">${lab} all day</span><span class="dot sm" style="background:#15171C"></span><span class="what">${esc(e.title)}</span></div>`;
    if (e.kind === 'nofit') return `<div class="ev nofit"><span class="when">${lab} —</span><span class="dot sm" style="background:${TIERS[e.task.tier].dot}"></span><span class="what">${esc(e.task.title)} (no free slot)</span></div>`;
    return `<div class="ev"><span class="when">${lab} ${hm(e.s)}</span><span class="dot sm" style="background:${TIERS[e.task.tier].dot}"></span><span class="what">${esc(e.task.title)}</span></div>`;
  }).join('');

  $('#calCard').innerHTML = `
    <h3>Calendar</h3>
    ${st === 'stale' ? `<div class="alert-box" role="alert"><strong>Your meetings are out of date${imported ? ' (last read ' + imported + ')' : ''}.</strong>Planning is paused until you refresh them under “Your meetings” below. Fourfold won’t switch back to hybrid on its own.</div>` : ''}
    ${paCardHTML()}
    <div class="ev-list">
      <strong class="small">${up.from === 'outlook' ? 'In your Outlook calendar' : 'Planned focus blocks'} · next 5 workdays</strong>
      ${list || '<p class="muted small" style="margin:0">Nothing planned. Do now and Plan tasks show up here.</p>'}
      ${up.rows.length > 15 ? `<span class="muted small">+ ${up.rows.length - 15} more</span>` : ''}
      ${nofit}
    </div>
    <details class="more"${ui.showLink ? ' open' : ''}>
      <summary>Your meetings <span class="muted small">${smart ? (st === 'stale' ? 'out of date' : 'read ' + imported) : 'not read yet'}</span></summary>
      <p class="muted small">${smart ? 'Fourfold plans around the busy times from your calendar file. Refresh it about once a week.' : 'Import your Outlook calendar once a week so Fourfold can plan blocks around your meetings. Only busy times are kept, never titles.'}</p>
      <div class="row">
        <label class="btn small file-btn">${smart ? 'Refresh calendar file' : 'Import calendar file'}<input type="file" accept=".ics,text/calendar" data-act="cal-file" hidden></label>
        <button type="button" class="btn small" data-act="cal-link-toggle">Use published link</button>
        ${smart ? '<button type="button" class="btn small ghost" data-act="cal-disconnect">Forget my meetings</button>' : ''}
      </div>
      ${ui.showLink ? `<div class="row"><input type="url" id="calLink" placeholder="webcal://… or https://….ics" aria-label="Published calendar link" style="flex:1 1 200px;width:auto;min-width:0"><button type="button" class="btn small primary" data-act="cal-link-go">Read</button></div>` : ''}
    </details>
    <details class="more">
      <summary>Download a calendar file <span class="muted small">by hand</span></summary>
      <div class="seg full" role="group" aria-label="Range">
        <button type="button" data-act="cal-range" data-v="today" aria-pressed="${ui.calRange === 'today'}">Today</button>
        <button type="button" data-act="cal-range" data-v="week" aria-pressed="${ui.calRange === 'week'}">Next 5 workdays</button>
      </div>
      <div class="ev-list">${dlRows || '<p class="muted small" style="margin:0">Nothing to download.</p>'}</div>
      <button type="button" class="btn small primary" data-act="cal-export">Download (.ics)</button>
    </details>
    ${L.ghToken ? `<details class="more"><summary>Outlook feed <span class="muted small">separate calendars</span></summary>${feedCardHTML()}</details>` : ''}
    <details class="more">
      <summary>Connect Outlook directly <span class="muted small">needs IT</span></summary>
      <p class="muted small">Fully automatic, but your company has to approve it. Set it up under Settings › Outlook direct connection.</p>
      <button type="button" class="btn small" data-act="ms-connect">Connect Outlook</button>
    </details>
    ${ui.calNote ? `<p class="${ui.calNoteBad ? 'note-bad' : 'note-ok'}">${esc(ui.calNote)}</p>` : ''}
    <p class="privacy"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;margin-top:1px"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>Blocks are private and shown as free. From your calendar, Fourfold keeps only busy times, never titles.</p>`;
}

/* ---------- Outlook (Microsoft 365) via Microsoft Graph ---------- */
/* Sign-in uses the standard OAuth "authorization code + PKCE" flow for single-page apps.
   Tokens stay on this device. Only busy times and Fourfold's own block times are stored/synced. */
const MS_SCOPE = 'offline_access openid Calendars.ReadWrite MailboxSettings.ReadWrite';
const MS_CATS = { red: { name: 'Fourfold Red', color: 'preset0' }, blue: { name: 'Fourfold Blue', color: 'preset7' }, green: { name: 'Fourfold Green', color: 'preset4' }, gray: { name: 'Fourfold Grey', color: 'preset12' } };
const MS_PROP = 'String {7c1d3b52-8f0e-4b8a-9d6a-2f4e5c1a9b37} Name FourfoldTaskId';
const msAuthBase = () => 'https://login.microsoftonline.com/' + encodeURIComponent(L.msTenant || 'organizations') + '/oauth2/v2.0';
const msRedirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function randStr(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a).slice(0, n); }
function msFriendly(desc) {
  const d = String(desc || '');
  if (/AADSTS65001|AADSTS90094|consent|approval|admin/i.test(d)) return 'Your company needs to approve Fourfold before it can use your calendar. Ask IT to “grant admin consent” for the app registration “Fourfold” (permissions: Calendars.ReadWrite and MailboxSettings.ReadWrite).';
  if (/AADSTS50194/.test(d)) return 'Add your Directory (tenant) ID in Settings, then connect again.';
  if (/AADSTS9002326|Single-Page Application/i.test(d)) return 'In the Microsoft app registration, the redirect URI must be under the platform “Single-page application”, not “Web”.';
  if (/AADSTS50011|redirect/i.test(d)) return 'The redirect URI doesn’t match. In the app registration, add exactly: ' + msRedirectUri();
  if (/AADSTS700016|AADSTS90002|not found/i.test(d)) return 'Microsoft doesn’t recognise that Application (client) ID or tenant ID. Copy both again from the app’s Overview page.';
  if (/AADSTS700084|AADSTS70008|expired/i.test(d)) return 'Your Outlook sign-in expired. Tap “Connect Outlook” to sign in again.';
  return d.split(/\r?\n/)[0].slice(0, 220) || 'Outlook sign-in did not finish.';
}
async function msConnect() {
  if (!/^[0-9a-f-]{36}$/i.test(L.msClientId || '')) throw new Error('Paste the Application (client) ID first. It looks like 1a2b3c4d-…-…');
  if (!crypto.subtle) throw new Error('Open Fourfold from its https:// address to connect Outlook.');
  const verifier = randStr(64), state = randStr(24);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  L.msVerifier = verifier; L.msState = state; saveLocal();
  const q = new URLSearchParams({ client_id: L.msClientId, response_type: 'code', redirect_uri: msRedirectUri(), response_mode: 'query', scope: MS_SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' });
  location.href = msAuthBase() + '/authorize?' + q.toString();
}
async function msTokenRequest(params) {
  const r = await fetch(msAuthBase() + '/token', { method: 'POST', body: new URLSearchParams(Object.assign({ client_id: L.msClientId, scope: MS_SCOPE }, params)) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(msFriendly(j.error_description || j.error || ('error ' + r.status)));
  L.msAccess = j.access_token; L.msAccessExp = now() + (Number(j.expires_in) || 3600) * 1000;
  if (j.refresh_token) { L.msRefresh = j.refresh_token; if (!params.refresh_token) L.msRefreshExp = now() + (Number(j.refresh_token_expires_in) || 86400) * 1000; }
  L.msConnected = true; saveLocal();
}
async function msHandleRedirect() {
  const p = new URLSearchParams(location.search);
  if (!p.has('code') && !p.has('error')) return false;
  history.replaceState(null, '', msRedirectUri());
  if (p.get('error')) { L.outlookState = 'error'; L.outlookMsg = msFriendly(p.get('error_description') || p.get('error')); saveLocal(); return true; }
  if (!L.msState || p.get('state') !== L.msState) { L.outlookState = 'error'; L.outlookMsg = 'Outlook sign-in could not be matched to this device. Try connecting again.'; saveLocal(); return true; }
  try {
    await msTokenRequest({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: msRedirectUri(), code_verifier: L.msVerifier });
    L.msVerifier = null; L.msState = null; L.outlookState = 'ok'; L.outlookMsg = ''; saveLocal();
    setTab('calendar');
  } catch (e) { L.outlookState = 'error'; L.outlookMsg = e.message; saveLocal(); }
  return true;
}
async function msToken() {
  if (L.msAccess && L.msAccessExp > now() + 60e3) return L.msAccess;
  if (L.msRefresh && (L.msRefreshExp || 0) > now() + 60e3) {
    try { await msTokenRequest({ grant_type: 'refresh_token', refresh_token: L.msRefresh }); return L.msAccess; }
    catch (e) { L.msRefresh = null; saveLocal(); }
  }
  throw new Error('signin');
}
const msNeedsSignIn = () => L.msConnected && !(L.msAccess && L.msAccessExp > now() + 60e3) && !(L.msRefresh && (L.msRefreshExp || 0) > now() + 60e3);
async function graph(path, opts = {}) {
  const tok = await msToken();
  const r = await fetch(path.startsWith('http') ? path : 'https://graph.microsoft.com/v1.0' + path, Object.assign({}, opts, {
    headers: Object.assign({ Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, opts.headers || {})
  }));
  if (r.status === 401) { L.msAccess = null; saveLocal(); throw new Error('signin'); }
  if (r.status === 404 && opts.method === 'DELETE') return null;
  if (r.status === 429 || r.status === 503) throw new Error('Outlook is busy right now. Fourfold will try again shortly.');
  if (!r.ok) { const j = await r.json().catch(() => ({})); const m = (j.error && j.error.message) || ('Outlook error ' + r.status); throw new Error(r.status === 403 ? msFriendly(m + ' consent') : m); }
  return r.status === 204 ? null : r.json();
}
async function msEnsureCategories() {
  if (L.msCatsOk) return;
  try {
    const j = await graph('/me/outlook/masterCategories');
    const have = new Set((j.value || []).map((c) => c.displayName));
    for (const k of TIER_KEYS) {
      const c = MS_CATS[k];
      if (!have.has(c.name)) await graph('/me/outlook/masterCategories', { method: 'POST', body: JSON.stringify({ displayName: c.name, color: c.color }) });
    }
    L.msCatsOk = true; saveLocal();
  } catch (e) { if (e.message === 'signin') throw e; /* colours are a nice-to-have: blocks still sync without them */ }
}
const msParse = (dt) => Date.parse(String(dt).slice(0, 19) + 'Z');
async function msFetchWindow(ws, we) {
  const exp = encodeURIComponent(`singleValueExtendedProperties($filter=id eq '${MS_PROP}')`);
  let url = `/me/calendarView?startDateTime=${new Date(ws).toISOString()}&endDateTime=${new Date(we).toISOString()}&$select=start,end,showAs,isAllDay,isCancelled,subject,categories&$top=200&$expand=${exp}`;
  const all = [];
  for (let i = 0; url && i < 20; i++) {
    const j = await graph(url, { headers: { Prefer: 'outlook.timezone="UTC"' } });
    (j.value || []).forEach((e) => all.push(e));
    url = j['@odata.nextLink'] || null;
  }
  return all;
}
function fitDay(day, tasks, busy) {
  const st = S.settings;
  const block = Math.max(15, +st.blockMin || 45);
  const endDay = hmToMin(st.workEnd, 1050);
  let cursor = hmToMin(st.workStart, 510);
  if (day.getTime() === today0().getTime()) { const n = new Date(); cursor = Math.max(cursor, Math.ceil((n.getHours() * 60 + n.getMinutes()) / 15) * 15); }
  const placed = [], left = [];
  tasks.forEach((t) => {
    let ok = false;
    while (cursor + block <= endDay) {
      const clash = busy.find((b) => cursor < b[1] && cursor + block > b[0]);
      if (clash) { cursor = clash[1]; continue; }
      placed.push({ task: t, s: cursor, e: cursor + block }); cursor += block + 15; ok = true; break;
    }
    if (!ok) left.push(t);
  });
  return { placed, left };
}
const minToDate = (day, min) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, min);
const graphTime = (d) => ({ dateTime: d.toISOString().slice(0, 19), timeZone: 'UTC' });
const blockSubject = (t) => blockTitle(t);
/* Plans focus blocks for the next 5 workdays. Blocks that already exist stay put unless their task is
   done/removed/unplanned or a meeting now overlaps them; new blocks go into the free gaps. */
function planStable(existing, meetings, tnow) {
  const ws = today0().getTime();
  const all = new Map(live(S.tasks).map((t) => [t.id, t]));
  const open = new Map(Array.from(all.values()).filter((t) => !t.done).map((t) => [t.id, t]));
  const slots = assignTasks(planDays('week'));
  const planned = new Set(); slots.forEach((sl) => sl.tasks.forEach((t) => planned.add(t.id)));
  const keep = new Map(), doneKeep = new Map(), hadToday = new Set(), del = [], past = [];
  existing.slice().sort((a, b) => a.s - b.s).forEach((ev) => {
    const task = all.get(ev.taskId);
    if (!task) { if (ev.e > tnow || ev.s >= ws) del.push(ev); return; }          // task removed: block goes too
    if (ev.e <= tnow) { if (ev.s >= ws) { hadToday.add(ev.taskId); past.push(ev); } return; }
    if (task.done) { if (doneKeep.has(task.id)) del.push(ev); else doneKeep.set(task.id, ev); return; }  // done: stays, struck through
    const t = open.get(ev.taskId);
    const clash = ev.s > tnow && meetings.some((m) => ev.s < m.e && ev.e > m.s);
    if (!t || !planned.has(t.id) || keep.has(t.id) || clash) { del.push(ev); return; }
    keep.set(t.id, ev);
  });
  const busyAll = meetings.concat(Array.from(keep.values()).concat(Array.from(doneKeep.values())).map((k) => ({ s: k.s, e: k.e })));
  const creates = [];
  let carry = [];
  slots.forEach((sl, si) => {
    const todo = carry.concat(sl.tasks.filter((t) => !keep.has(t.id) && !(hadToday.has(t.id) && si === 0)));
    const r = fitDay(sl.d, todo, busyMinutes(sl.d, busyAll));
    r.placed.forEach((p) => creates.push({ task: p.task, s: minToDate(sl.d, p.s).getTime(), e: minToDate(sl.d, p.e).getTime() }));
    carry = r.left;
  });
  return { all, open, keep, doneKeep, del, creates, past };
}
/* Outlook can't format titles, so done blocks use a Unicode strikethrough, which Outlook displays as struck text. */
const strike = (txt) => Array.from(txt).map((c) => (c === ' ' ? c : c + '\u0336')).join('');
function blockTitle(t) {
  const base = L.feedGeneric ? 'Focus block' : t.title;
  return t.done ? '✓ ' + strike(base) : base;
}
function planBlocks(plan) {
  // every block that should exist from the start of today: earlier today, done, kept and new
  return plan.past.concat(Array.from(plan.keep.values()), Array.from(plan.doneKeep.values()), plan.creates.map((c) => ({ taskId: c.task.id, s: c.s, e: c.e })))
    .filter((b) => plan.all.has(b.taskId))
    .map((b) => ({ taskId: b.taskId, s: b.s, e: b.e })).sort((a, b) => a.s - b.s);
}
let outlookBusy = false, outlookAgain = false, outlookTimer = null;
function scheduleOutlook(delay = 15000) {
  if (!L.msConnected) return;
  clearTimeout(outlookTimer); outlookTimer = setTimeout(outlookSync, delay);
}
async function outlookSync() {
  if (!L.msConnected) return;
  if (msNeedsSignIn()) { L.outlookState = 'signin'; saveLocal(); renderCalendar(); return; }
  if (outlookBusy) { outlookAgain = true; return; }
  outlookBusy = true; L.outlookState = 'syncing'; renderCalendar();
  try {
    const d0 = today0(), tnow = now();
    const ws = d0.getTime(), we = addDays(d0, 8).getTime();
    const evs = await msFetchWindow(ws, we);
    const mine = [], others = [];
    evs.forEach((e) => {
      const prop = (e.singleValueExtendedProperties || [])[0];
      const s = msParse(e.start.dateTime), en = msParse(e.end.dateTime);
      if (prop && prop.value) mine.push({ id: e.id, taskId: prop.value, s, e: en, subject: e.subject, showAs: e.showAs, categories: e.categories || [] });
      else if (!e.isCancelled && !e.isAllDay && e.showAs !== 'free' && e.showAs !== 'workingElsewhere') others.push({ s, e: en });
    });
    const plan = planStable(mine, others, tnow);
    const keep = plan.keep, dels = plan.del, patches = [];
    plan.doneKeep.forEach((ev, taskId) => keep.set(taskId, ev));
    plan.past.forEach((ev) => { if (plan.all.has(ev.taskId) && !keep.has(ev.taskId)) keep.set(ev.taskId, ev); });
    keep.forEach((ev, taskId) => {
      const t = plan.all.get(taskId);
      const cat = MS_CATS[t.tier].name;
      if (ev.subject !== blockSubject(t) || ev.showAs !== 'free' || ev.categories.length !== 1 || ev.categories[0] !== cat) patches.push({ ev, body: { subject: blockSubject(t), showAs: 'free', categories: [cat] } });
    });
    const creates = plan.creates.map((c) => ({ task: c.task, start: new Date(c.s), end: new Date(c.e) }));
    for (const ev of dels) await graph('/me/events/' + encodeURIComponent(ev.id), { method: 'DELETE' });
    await msEnsureCategories();
    for (const p of patches) await graph('/me/events/' + encodeURIComponent(p.ev.id), { method: 'PATCH', body: JSON.stringify(p.body) });
    const made = [];
    for (const c of creates) {
      const t = c.task;
      const ev = await graph('/me/events', { method: 'POST', body: JSON.stringify({
        subject: blockSubject(t),
        body: { contentType: 'text', content: `Focus block planned by Fourfold · ${QUADS.find((q) => q.id === t.q).name} · ${t.tag || TIERS[t.tier].short}` },
        start: graphTime(c.start), end: graphTime(c.end),
        sensitivity: 'private', showAs: 'free', isReminderOn: false, categories: [MS_CATS[t.tier].name],
        singleValueExtendedProperties: [{ id: MS_PROP, value: t.id }]
      }) });
      made.push({ taskId: t.id, s: c.start.getTime(), e: c.end.getTime() });
    }
    S.meetings = others.map((m) => ({ s: m.s, e: m.e }));
    S.outlookBlocks = Array.from(keep.values()).map((k) => ({ taskId: k.taskId, s: k.s, e: k.e })).concat(made).sort((a, b) => a.s - b.s);
    Object.assign(S.settings, { calMode: 'smart', calImportedAt: now(), calSource: 'outlook', updatedAt: now() });
    L.outlookState = 'ok'; L.outlookLast = now();
    L.outlookMsg = (creates.length || dels.length || patches.length) ? `Last sync: ${creates.length} added, ${dels.length} removed, ${patches.length} updated.` : 'Last sync: no changes needed.';
    saveLocal(); persist(); scheduleSync(); render();
  } catch (e) {
    L.outlookState = e.message === 'signin' ? 'signin' : 'error';
    L.outlookMsg = e.message === 'signin' ? '' : e.message; saveLocal();
  } finally {
    outlookBusy = false; renderCalendar(); updateOutlookStatus();
    if (outlookAgain) { outlookAgain = false; scheduleOutlook(3000); }
  }
}
function updateOutlookStatus() {
  const el = $('#msStatus'); if (!el) return;
  const ru = $('#msRedirect'); if (ru) ru.textContent = msRedirectUri();
  el.textContent = !L.msConnected ? 'Not connected.' :
    L.outlookState === 'error' ? 'Problem: ' + L.outlookMsg :
    msNeedsSignIn() ? 'Connected, but Microsoft needs you to sign in again (about once a day).' :
    'Connected. ' + (L.outlookLast ? 'Synced ' + ago(L.outlookLast) + '. ' : '') + (L.outlookMsg || '');
}

/* ---------- Outlook feed: four private calendar links (no IT access needed) ---------- */
/* Fourfold writes one .ics file per colour to a secret (unlisted) GitHub gist. Outlook subscribes to the
   links ("Subscribe from web") and refreshes them itself. The GitHub token stays on this device. */
const FEED_FILES = { red: 'fourfold-red.ics', blue: 'fourfold-blue.ics', green: 'fourfold-green.ics', gray: 'fourfold-grey.ics' };
const feedUrl = (k) => `https://gist.githubusercontent.com/${L.ghOwner}/${L.ghGistId}/raw/${FEED_FILES[k]}`;
async function gh(path, opts = {}) {
  const r = await fetch('https://api.github.com' + path, Object.assign({}, opts, {
    headers: Object.assign({ Authorization: 'Bearer ' + L.ghToken, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, opts.headers || {})
  }));
  if (r.status === 401) throw new Error('GitHub rejected the token. Create a new one with only the “gist” box ticked.');
  if (r.status === 404 && path.startsWith('/gists/')) { L.ghGistId = null; L.feedHash = ''; saveLocal(); throw new Error('The feed was removed on GitHub. Tap “Publish now” to create a new one, then add the new links in Outlook.'); }
  if (r.status === 403 || r.status === 422) { const j = await r.json().catch(() => ({})); throw new Error('GitHub refused: ' + (j.message || r.status) + '. Check the token has the “gist” permission.'); }
  if (!r.ok) throw new Error('GitHub error ' + r.status);
  return r.status === 204 ? null : r.json();
}
const utcStamp = (ms) => { const d = new Date(ms); return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + '00Z'; };
function buildFeedICS(tier, blocks) {
  const T = TIERS[tier];
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fourfold//Feed//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Fourfold ' + T.name, 'X-PUBLISHED-TTL:PT1H', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H'];
  const stampNow = utcStamp(now());
  blocks.forEach((b) => {
    const t = getTask(b.taskId);
    if (!t || t.tier !== tier) return;
    const title = blockTitle(t);
    lines.push('BEGIN:VEVENT', `UID:fourfold-${t.id}@fourfold.app`, 'DTSTAMP:' + stampNow, 'DTSTART:' + utcStamp(b.s), 'DTEND:' + utcStamp(b.e),
      'SUMMARY:' + icsEsc(title), 'DESCRIPTION:' + icsEsc(`Fourfold · ${QUADS.find((q) => q.id === t.q).name} · ${t.tag || T.short}`),
      'CLASS:PRIVATE', 'TRANSP:TRANSPARENT', 'X-MICROSOFT-CDO-BUSYSTATUS:FREE', 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
let feedBusy = false, feedAgain = false, feedTimer = null;
function scheduleFeed(delay = 20000) { if (!L.ghToken) return; clearTimeout(feedTimer); feedTimer = setTimeout(() => { feedTimer = null; feedPublish(); }, delay); }
async function feedPublish(force) {
  if (!L.ghToken) return;
  if (feedBusy) { feedAgain = true; return; }
  feedBusy = true; L.feedState = 'syncing'; renderCalendar();
  try {
    const tnow = now();
    const meetings = calStatus() === 'connected' ? S.meetings : [];
    const plan = planStable(S.feedBlocks || [], meetings, tnow);
    const blocks = planBlocks(plan);
    const files = {};
    TIER_KEYS.forEach((k) => { files[FEED_FILES[k]] = { content: buildFeedICS(k, blocks) }; });
    const hash = JSON.stringify(Object.values(files).map((f) => f.content.replace(/DTSTAMP:\S+/g, '')));
    if (!L.ghGistId) {
      const j = await gh('/gists', { method: 'POST', body: JSON.stringify({ description: 'Fourfold calendar feed (private link, do not share)', public: false, files }) });
      L.ghGistId = j.id; L.ghOwner = j.owner && j.owner.login; L.feedHash = hash;
    } else if (force || hash !== L.feedHash) {
      await gh('/gists/' + L.ghGistId, { method: 'PATCH', body: JSON.stringify({ files }) });
      L.feedHash = hash;
    }
    S.feedBlocks = blocks; persist(); scheduleSync();
    L.feedState = 'ok'; L.feedLast = now(); L.feedMsg = ''; saveLocal();
  } catch (e) {
    L.feedState = 'error'; L.feedMsg = e.message; saveLocal();
  } finally {
    feedBusy = false; renderCalendar(); updateFeedStatus();
    if (feedAgain) { feedAgain = false; scheduleFeed(3000); }
  }
}
async function feedStop() {
  if (L.ghGistId && L.ghToken) { try { await gh('/gists/' + L.ghGistId, { method: 'DELETE' }); } catch (e) { /* already gone */ } }
  Object.assign(L, { ghToken: '', ghGistId: null, ghOwner: '', feedHash: '', feedState: '', feedMsg: '', feedLast: 0 }); saveLocal();
  S.feedBlocks = []; persist(); scheduleSync();
}
function feedLinksHTML() {
  if (!L.ghGistId || !L.ghOwner) return '';
  return `<div class="feed-links">` + TIER_KEYS.map((k) => `<button type="button" class="btn small" data-act="feed-copy" data-v="${k}" title="${esc(feedUrl(k))}"><span class="dot" style="background:${TIERS[k].dot}"></span>Copy ${TIERS[k].name} link</button>`).join('') + `</div>`;
}
function updateFeedStatus() {
  const el = $('#feedStatus'); if (!el) return;
  el.textContent = !L.ghToken ? 'Not set up.' : L.feedState === 'error' ? 'Problem: ' + L.feedMsg :
    L.ghGistId ? 'Publishing. Last update ' + (L.feedLast ? ago(L.feedLast) : 'not yet') + '.' : 'Token saved. Tap “Publish now”.';
  const box = $('#feedLinks'); if (box) box.innerHTML = feedLinksHTML();
}
function feedCardHTML() {
  if (!L.ghToken) {
    return `<div class="mode-box"><div class="top-line"><strong>Automatic Outlook feed</strong><span class="muted small">No IT access needed</span></div>
      <p>Fourfold keeps four private calendar links up to date, one per colour. Add them once in Outlook (Add calendar › Subscribe from web) and Outlook refreshes them by itself, as free blocks only you can see.</p>
      <div class="row"><button type="button" class="btn small primary" data-act="feed-setup">Set up the feed</button></div></div>`;
  }
  const st = L.feedState === 'error' ? `<p class="note-bad">${esc(L.feedMsg)}</p>` :
    `<p class="note-ok">${L.feedState === 'syncing' ? 'Publishing…' : 'Feed updated ' + (L.feedLast ? ago(L.feedLast) : '') + '. Outlook picks up changes within a few hours.'}</p>`;
  return `<div class="mode-box"><div class="top-line"><strong>Automatic Outlook feed · on</strong><span class="muted small">${S.meetings.length && calStatus() === 'connected' ? 'Fitted around your meetings' : 'Import your calendar to fit around meetings'}</span></div>
    <p>Each Do now and Plan task gets a free focus block over the next 5 workdays. In Outlook, subscribe to each link once and give it its colour.</p>
    ${feedLinksHTML()}
    <div class="row"><button type="button" class="btn small" data-act="feed-publish">Publish now</button><button type="button" class="btn small ghost" data-act="open-settings">Feed settings</button></div></div>${st}`;
}

/* ---------- Outlook via Power Automate (planned-blocks file in Google Drive) ---------- */
/* Fourfold writes "Fourfold calendar/fourfold-calendar.json" to Drive. A Power Automate flow the user sets up
   once watches that folder, removes its previous blocks and recreates them in the main Outlook calendar. */
const PA_FOLDER = 'Fourfold calendar', PA_FILE = 'fourfold-calendar.json', PA_MARK = 'FOURFOLD-BLOCK';
const paStamp = (ms) => new Date(ms).toISOString().slice(0, 19);
let paBusy = false, paAgain = false, paTimer = null;
function schedulePA(delay = 4000) { if (!L.paOn) return; clearTimeout(paTimer); paTimer = setTimeout(() => { paTimer = null; paPublish(); }, delay); }
async function driveFindName(name, mime, parent) {
  let q = `name='${name}' and trashed=false`;
  if (mime) q += ` and mimeType='${mime}'`;
  if (parent) q += ` and '${parent}' in parents`;
  const r = await driveFetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive`);
  const j = await r.json();
  return j.files && j.files.length ? j.files[0].id : null;
}
async function paEnsureFile() {
  if (!L.paFolderId) {
    L.paFolderId = await driveFindName(PA_FOLDER, 'application/vnd.google-apps.folder');
    if (!L.paFolderId) {
      const r = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: PA_FOLDER, mimeType: 'application/vnd.google-apps.folder' }) });
      L.paFolderId = (await r.json()).id;
    }
    saveLocal();
  }
  if (!L.paFileId) L.paFileId = await driveFindName(PA_FILE, null, L.paFolderId);
  return L.paFileId;
}
async function paPublish(force) {
  if (!L.paOn) return;
  if (!L.gConnected || !driveToken()) { L.paState = 'drive'; saveLocal(); renderCalendar(); return; }
  if (paBusy) { paAgain = true; return; }
  paBusy = true; L.paState = 'syncing'; renderCalendar();
  try {
    const tnow = now();
    const meetings = calStatus() === 'connected' ? S.meetings : [];
    const plan = planStable(S.paBlocks || [], meetings, tnow);
    const blocks = planBlocks(plan);
    const out = blocks.map((b) => {
      const t = getTask(b.taskId); const T = TIERS[t.tier];
      return {
        subject: blockTitle(t),
        start: paStamp(b.s), end: paStamp(b.e), category: 'Fourfold ' + T.name,
        body: `${t.done ? 'Done. ' : ''}Focus block planned by Fourfold (${QUADS.find((q) => q.id === t.q).name} · ${t.tag || T.short}). ${PA_MARK}`
      };
    });
    const blocksJson = JSON.stringify(out);
    const changed = force || blocksJson !== L.paHash;
    // "updated" only moves when the blocks change, so the flow can skip runs where nothing changed.
    const updated = changed ? new Date().toISOString().slice(0, 19) : (L.paUpdated || new Date().toISOString().slice(0, 19));
    const content = JSON.stringify({ note: 'Written by Fourfold for your Power Automate flow. Times are UTC. Includes blocks from the start of today.', updated, blocks: out }, null, 1);
    let id = await paEnsureFile();
    if (!id) {
      const b = 'ff' + Date.now();
      const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: PA_FILE, mimeType: 'application/json', parents: [L.paFolderId] })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${b}--`;
      const r = await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
      L.paFileId = (await r.json()).id; L.paHash = blocksJson; L.paUpdated = updated;
    } else if (changed) {
      try { await driveFetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: content }); }
      catch (e) { if (e.status === 404) { L.paFileId = null; L.paFolderId = null; saveLocal(); throw new Error('The Fourfold calendar file was removed from Drive. Tap “Update now” to recreate it.'); } throw e; }
      L.paHash = blocksJson; L.paUpdated = updated;
    }
    S.paBlocks = blocks; persist(); scheduleSync();
    L.paState = 'ok'; L.paLast = now(); L.paMsg = `${out.length} upcoming ${out.length === 1 ? 'block' : 'blocks'} in the file.`; saveLocal();
  } catch (e) {
    L.paState = e.message === 'signin' ? 'drive' : 'error'; L.paMsg = e.message; saveLocal();
  } finally {
    paBusy = false; renderCalendar();
    if (paAgain) { paAgain = false; schedulePA(3000); }
  }
}
function paCardHTML() {
  if (!L.paOn) {
    return `<div class="mode-box"><strong>Put blocks in your Outlook calendar</strong>
      <p>Saves your planned blocks to Google Drive; a Power Automate flow copies them into Outlook. No IT needed.</p>
      <div class="row"><button type="button" class="btn small primary" data-act="pa-on">Turn on</button></div></div>`;
  }
  const bad = L.paState === 'drive' || L.paState === 'error';
  const msg = L.paState === 'drive' ? 'Connect Google Drive (top button) so Fourfold can save your blocks.' :
    L.paState === 'error' ? L.paMsg : L.paState === 'syncing' ? 'Saving…' : `Saved ${L.paLast ? ago(L.paLast) : ''}. Outlook updates within the hour.`;
  return `<div class="mode-box"><div class="top-line"><strong>Outlook via Power Automate · on</strong></div>
    <p class="${bad ? 'note-bad' : ''}">${esc(msg)}</p>
    <div class="row"><button type="button" class="btn small" data-act="pa-publish">Update now</button><button type="button" class="btn small ghost" data-act="pa-off">Turn off</button></div></div>`;
}

/* ---------- Google Drive sync ---------- */
const driveToken = () => (L.gToken && L.gTokenExp > now() + 60e3 ? L.gToken : null);
function loadGsi() {
  if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => rej(new Error('Could not load Google sign-in. Check your connection.'));
    document.head.appendChild(s);
  });
}
async function driveSignIn() {
  if (!L.gClientId) throw new Error('Add your Google OAuth Client ID first.');
  if (/^GOCSPX-/i.test(L.gClientId)) throw new Error('That is the Client secret. Paste the Client ID instead (it ends in .apps.googleusercontent.com).');
  if (!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(L.gClientId)) throw new Error('That Client ID looks incomplete. It should look like 123456789012-abc123….apps.googleusercontent.com. Copy it again from Google.');
  await loadGsi();
  await new Promise((res, rej) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: L.gClientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (r) => {
        if (r.error) { rej(new Error(r.error_description || r.error)); return; }
        L.gToken = r.access_token; L.gTokenExp = now() + (Number(r.expires_in) || 3600) * 1000;
        L.gConnected = true; L.syncState = 'ok'; saveLocal(); res();
      },
      error_callback: (e) => rej(new Error(e && e.type === 'popup_closed' ? 'The Google window was closed.' : 'Google sign-in did not finish.'))
    });
    client.requestAccessToken({ prompt: L.gEverConsented ? '' : 'consent' });
  });
  L.gEverConsented = true; saveLocal();
}
async function driveFetch(url, opts = {}) {
  const token = driveToken();
  if (!token) { const e = new Error('signin'); throw e; }
  const r = await fetch(url, Object.assign({}, opts, { headers: Object.assign({}, opts.headers || {}, { Authorization: 'Bearer ' + token }) }));
  if (r.status === 401) { L.gToken = null; saveLocal(); throw new Error('signin'); }
  if (!r.ok) { const e = new Error('Drive error ' + r.status); e.status = r.status; throw e; }
  return r;
}
async function driveFind() {
  const q = encodeURIComponent(`name='${DRIVE_FILE}' and trashed=false`);
  const r = await driveFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime%20desc&spaces=drive`);
  const j = await r.json();
  return j.files && j.files.length ? j.files[0].id : null;
}
async function driveRead(id) { return (await driveFetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).json(); }
async function driveCreate(data) {
  const b = 'fourfold' + Date.now();
  const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: DRIVE_FILE, mimeType: 'application/json' })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n--${b}--`;
  const r = await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
  return (await r.json()).id;
}
async function driveWrite(id, data) {
  await driveFetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}
function mergeList(a = [], b = []) {
  const m = new Map();
  a.concat(b).forEach((it) => { if (!it || !it.id) return; const c = m.get(it.id); if (!c || (it.updatedAt || 0) > (c.updatedAt || 0)) m.set(it.id, it); });
  return Array.from(m.values());
}
function mergeData(a, b) {
  a = normalise(a); b = normalise(b);
  const out = normalise(null);
  out.tasks = mergeList(a.tasks, b.tasks);
  out.inbox = mergeList(a.inbox, b.inbox);
  out.log = mergeList(a.log, b.log);
  const newer = (b.settings.updatedAt || 0) > (a.settings.updatedAt || 0) ? b : a;
  out.settings = Object.assign(out.settings, newer.settings);
  out.meetings = newer.meetings;
  out.outlookBlocks = newer.outlookBlocks;
  out.feedBlocks = (a.feedBlocks || []).length >= (b.feedBlocks || []).length ? a.feedBlocks : b.feedBlocks;
  out.paBlocks = (a.paBlocks || []).length >= (b.paBlocks || []).length ? a.paBlocks : b.paBlocks;
  return out;
}
function prune(d) {
  const cut = now() - 30 * DAY, doneCut = now() - 90 * DAY;
  d.tasks = d.tasks.filter((t) => !(t.deleted && t.updatedAt < cut) && !(t.done && (t.doneAt || 0) < doneCut));
  d.inbox = d.inbox.filter((i) => !(i.deleted && i.updatedAt < cut));
  d.log = d.log.filter((l) => !(l.deleted && l.updatedAt < cut));
  return d;
}
let syncTimer = null, syncing = false, syncAgain = false;
function scheduleSync() { if (!L.gConnected) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => { syncTimer = null; syncNow(); }, 2500); }
async function syncNow() {
  if (!L.gConnected) { renderSyncChip(); return; }
  if (!driveToken()) { L.syncState = 'signin'; saveLocal(); renderSyncChip(); return; }
  if (syncing) { syncAgain = true; return; }
  syncing = true; L.syncState = 'syncing'; renderSyncChip();
  try {
    let id = L.gFileId || await driveFind();
    let remote = null;
    if (id) {
      try { remote = await driveRead(id); }
      catch (e) { if (e.status === 404) { id = await driveFind(); remote = id ? await driveRead(id) : null; } else throw e; }
    }
    const before = JSON.stringify(S);
    S = prune(remote ? mergeData(S, remote) : S);
    persist();
    const out = JSON.stringify(S);
    if (!id) id = await driveCreate(S);
    else if (!remote || out !== JSON.stringify(normalise(remote))) await driveWrite(id, S);
    L.gFileId = id; L.lastSync = now(); L.syncState = 'ok'; L.syncMsg = '';
    saveLocal();
    if (before !== out) render();
  } catch (e) {
    L.syncState = e.message === 'signin' ? 'signin' : 'error';
    L.syncMsg = e.message; saveLocal();
  } finally {
    syncing = false; renderSyncChip(); updateDriveStatus();
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
}
function updateDriveStatus() {
  const el = $('#driveStatus'); if (!el) return;
  el.textContent = !L.gConnected ? 'Not connected.' :
    L.syncState === 'error' ? 'Problem: ' + L.syncMsg :
    !driveToken() ? 'Connected, but Google needs you to sign in again. Tap “Connect Google Drive”.' :
    'Connected. Last sync ' + (L.lastSync ? ago(L.lastSync) : 'not yet') + '.';
}

/* ---------- optional Claude sort ---------- */
async function sortWithClaude() {
  const items = live(S.inbox);
  if (!items.length) return;
  if (!L.apiKey) { showToast('Add your Anthropic API key in Settings to use Claude sorting.'); openSettings(); return; }
  ui.claudeBusy = true; renderInbox();
  const d0 = today0();
  const system = `You turn rough meeting notes into to-dos. Today is ${DAYS_LONG[d0.getDay()]} ${toISO(d0)}.
For each note, in the same order, return {"title": a short task starting with a verb, "colour": "red"|"blue"|"green"|"gray", "quadrant": "do"|"plan"|"delegate"|"later", "due": "YYYY-MM-DD" or null, "who": the person to delegate to, or ""}.
Colours: red = CEO, board, key clients, or clear bottom-line/ROI impact; blue = team and peers; green = the user's own growth or health; gray = admin.
Quadrants: do = urgent and high impact; plan = high impact, not urgent; delegate = urgent, lower impact; later = neither.
Reply with the JSON array only.`;
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': L.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: L.model || DEFAULT_MODEL, max_tokens: 200 + items.length * 90, system, messages: [{ role: 'user', content: JSON.stringify(items.map((i) => i.text)) }] })
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 401 ? 'Claude rejected the API key.' : (j.error && j.error.message) || 'Claude request failed (' + res.status + ').');
    const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    const arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
    if (!Array.isArray(arr)) throw new Error('Claude returned something unexpected.');
    items.forEach((it, i) => {
      const r = arr[i] || {};
      const fallback = infer(it.text);
      const colour = TIER_KEYS.includes(r.colour) ? r.colour : (fallback.suggestRed ? 'red' : fallback.tier);
      const isRed = colour === 'red';
      const tier = isRed ? (fallback.tier === 'red' ? 'gray' : fallback.tier) : colour;
      const q = QUADS.some((x) => x.id === r.quadrant) ? r.quadrant : fallback.q;
      const due = /^\d{4}-\d{2}-\d{2}$/.test(r.due || '') ? r.due : fallback.due;
      S.tasks.unshift(newTask({
        title: (r.title && String(r.title).trim()) || cleanTitle(it.text), tier, tag: TIERS[tier].short, q, due,
        who: q === 'delegate' && r.who ? String(r.who).slice(0, 40) : '', suggestRed: isRed, suggestTag: isRed ? (fallback.suggestTag || 'Exec & ROI') : ''
      }));
      it.deleted = true; it.updatedAt = now();
    });
    const tokens = j.usage ? ` (${(j.usage.input_tokens || 0) + (j.usage.output_tokens || 0)} tokens)` : '';
    showToast(`Claude sorted ${items.length} ${items.length === 1 ? 'item' : 'items'}${tokens}. Red stays a suggestion until you confirm.`);
    commit();
  } catch (e) {
    showToast(e.message || 'Claude sorting failed.');
  } finally {
    ui.claudeBusy = false; renderInbox();
  }
}

/* ---------- dialogs ---------- */
function openEditor(id) {
  const t = getTask(id); if (!t) return;
  ui.editingId = id;
  const f = $('#editForm');
  f.title.value = t.title; f.tier.value = t.tier; f.q.value = t.q; f.tag.value = t.tag || '';
  f.due.value = t.due || ''; f.who.value = t.who || ''; f.follow.value = t.follow || '';
  $('#editDlg').showModal();
}
function saveEditor() {
  const t = getTask(ui.editingId); if (!t) return;
  const f = $('#editForm');
  const tier = f.tier.value;
  const patch = { title: f.title.value.trim() || t.title, tier, q: f.q.value, due: f.due.value || null, who: f.who.value.trim(), follow: f.follow.value || null };
  const tagIn = f.tag.value.trim();
  patch.tag = tier !== t.tier && (!tagIn || tagIn === t.tag) ? (tier === 'red' && t.suggestTag ? t.suggestTag : TIERS[tier].short) : (tagIn || TIERS[tier].short);
  if (tier === 'red') { patch.suggestRed = false; }
  patchTask(t.id, patch);
}
function openSettings() {
  const f = $('#settingsForm');
  f.msClientId.value = L.msClientId || ''; f.msTenant.value = L.msTenant || '';
  f.ghToken.value = L.ghToken || ''; f.feedGeneric.checked = !!L.feedGeneric;
  f.gClientId.value = L.gClientId || ''; f.apiKey.value = L.apiKey || ''; f.model.value = L.model || DEFAULT_MODEL;
  f.workStart.value = S.settings.workStart; f.workEnd.value = S.settings.workEnd; f.blockMin.value = S.settings.blockMin; f.hybridStart.value = S.settings.hybridStart;
  updateDriveStatus(); updateOutlookStatus(); updateFeedStatus();
  $('#settingsDlg').showModal();
}
function saveSettings() {
  const f = $('#settingsForm');
  L.msClientId = f.msClientId.value.trim(); L.msTenant = f.msTenant.value.trim();
  const tokenChanged = f.ghToken.value.trim() !== (L.ghToken || '') || f.feedGeneric.checked !== !!L.feedGeneric;
  L.ghToken = f.ghToken.value.trim(); L.feedGeneric = f.feedGeneric.checked;
  if (tokenChanged && L.ghToken) setTimeout(() => feedPublish(true), 300);
  L.gClientId = f.gClientId.value.replace(/\s+/g, ''); L.apiKey = f.apiKey.value.trim(); L.model = f.model.value.trim() || DEFAULT_MODEL; saveLocal();
  const st = S.settings;
  const next = { workStart: f.workStart.value || '08:30', workEnd: f.workEnd.value || '17:30', blockMin: Math.min(180, Math.max(15, +f.blockMin.value || 45)), hybridStart: f.hybridStart.value || '08:00' };
  if (Object.keys(next).some((k) => String(st[k]) !== String(next[k]))) { Object.assign(st, next, { updatedAt: now() }); }
  commit();
}

/* ---------- example data ---------- */
const EXAMPLE_TITLES = ['Finalise Q4 board deck', 'Approve Acme renewal pricing', 'Unblock the onboarding email fix', 'Reply to Acme procurement questions',
  'Draft 2027 cost-saving plan', 'Prep 1:1s with new hires', 'Finish leadership course module', 'Compile monthly expense report',
  'Answer vendor security questionnaire', 'Book the team offsite venue', 'Tidy the shared drive', 'Read the newsletter backlog',
  'Ask Marc for Q3 churn numbers', 'Call CEO about pricing tomorrow', 'Call CEO about pricing'];
const isExample = (x) => !x.deleted && (x.example || EXAMPLE_TITLES.includes(x.title || x.text));
function exampleCount() { return S.tasks.filter(isExample).length + S.inbox.filter(isExample).length; }
function removeExamples() {
  const t = now();
  const hit = S.tasks.filter(isExample).concat(S.inbox.filter(isExample));
  if (!hit.length) { showToast('No example tasks left.'); return; }
  hit.forEach((x) => { x.deleted = true; x.updatedAt = t; });
  showToast(`Removed ${hit.length} example ${hit.length === 1 ? 'item' : 'items'}.`, () => { const u = now(); hit.forEach((x) => { x.deleted = false; x.updatedAt = u; }); commit(); });
  commit();
}
function loadExamples() {
  const d0 = today0(); const iso = (n) => toISO(addDays(d0, n));
  const t = now();
  const ex = [
    { title: 'Finalise Q4 board deck', tier: 'red', tag: 'CEO', q: 'do', due: iso(0), touchedAt: t - 4 * DAY },
    { title: 'Approve Acme renewal pricing', tier: 'red', tag: 'Key client', q: 'do', due: iso(1) },
    { title: 'Unblock the onboarding email fix', tier: 'blue', tag: 'Team', q: 'do', due: iso(0) },
    { title: 'Reply to Acme procurement questions', tier: 'gray', tag: 'Admin', q: 'do', due: iso(1), suggestRed: true, suggestTag: 'Key client' },
    { title: 'Draft 2027 cost-saving plan', tier: 'red', tag: 'ROI', q: 'plan', due: iso(4) },
    { title: 'Prep 1:1s with new hires', tier: 'blue', tag: 'Team', q: 'plan', due: iso(3) },
    { title: 'Finish leadership course module', tier: 'green', tag: 'You', q: 'plan' },
    { title: 'Compile monthly expense report', tier: 'gray', tag: 'Admin', q: 'delegate', who: 'Sarah', follow: iso(7) },
    { title: 'Answer vendor security questionnaire', tier: 'blue', tag: 'Team', q: 'delegate', who: 'Tom', follow: iso(-2) },
    { title: 'Book the team offsite venue', tier: 'gray', tag: 'Admin', q: 'delegate', who: 'Lina' },
    { title: 'Tidy the shared drive', tier: 'gray', tag: 'Admin', q: 'later' },
    { title: 'Read the newsletter backlog', tier: 'green', tag: 'You', q: 'later' }
  ];
  ex.forEach((e) => S.tasks.push(newTask(Object.assign({ example: true }, e))));
  S.inbox.push({ id: uid(), text: 'Ask Marc for Q3 churn numbers', at: t - 6 * 3600e3, updatedAt: t, deleted: false, example: true },
    { id: uid(), text: 'Call CEO about pricing tomorrow', at: t - 6 * 3600e3, updatedAt: t, deleted: false, example: true });
  showToast('Example tasks added. Remove them with one tap from the banner above the quadrants.');
  commit();
}

/* ---------- events ---------- */
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, id = el.dataset.id, v = el.dataset.v;
  if (el.tagName === 'INPUT' && el.type === 'file') return;
  switch (act) {
    case 'mode': ui.mode = v; renderAddCard(); (v === 'dump' ? $('#dump') : $('#draft')).focus(); break;
    case 'tier-pick': ui.draftTier = v; renderAddCard(); break;
    case 'quad-pick': ui.draftQ = v; renderAddCard(); break;
    case 'add': addFromDraft(); break;
    case 'save-dump': saveDump(); break;
    case 'toggle': { const t = getTask(id); if (t) patchTask(id, { done: !t.done, doneAt: !t.done ? now() : null }); break; }
    case 'edit': openEditor(id); break;
    case 'edit-cancel': $('#editDlg').close(); break;
    case 'delete': askDelete(id); break;
    case 'reason': removeTask(id, v || null, false); break;
    case 'del-cancel': ui.deletingId = null; render(); break;
    case 'red-yes': { const t = getTask(id); if (t) patchTask(id, { tier: 'red', tag: t.suggestTag || 'Exec & ROI', suggestRed: false }); break; }
    case 'red-no': patchTask(id, { suggestRed: false }, false); break;
    case 'touch': patchTask(id, {}); showToast('Marked as still in progress.'); break;
    case 'undo': if (ui.toast && ui.toast.undo) { const fn = ui.toast.undo; $('#toast').hidden = true; ui.toast = null; fn(); } break;
    case 'filter': ui.filter = ui.filter === v && v !== 'all' ? 'all' : v; render(); break;
    case 'inbox-accept': acceptInbox(id); commit(); break;
    case 'inbox-edit': { const it = S.inbox.find((x) => x.id === id); if (it) { it.deleted = true; it.updatedAt = now(); ui.mode = 'single'; renderAddCard(); $('#draft').value = it.text; updatePreview(); commit(); setTab('capture'); $('#draft').focus(); } break; }
    case 'inbox-discard': { const it = S.inbox.find((x) => x.id === id); if (it) { it.deleted = true; it.updatedAt = now(); commit(); showToast('Discarded.', () => { it.deleted = false; it.updatedAt = now(); commit(); }); } break; }
    case 'accept-all': live(S.inbox).forEach((it) => acceptInbox(it.id)); commit(); break;
    case 'claude-sort': sortWithClaude(); break;
    case 'follow-set': patchTask(id, { follow: v }, false); break;
    case 'follow-clear': patchTask(id, { follow: null }, false); break;
    case 'cal-range': ui.calRange = v; ui.calNote = ''; renderCalendar(); break;
    case 'cal-export': exportCalendar(); break;
    case 'cal-link-toggle': ui.showLink = !ui.showLink; renderCalendar(); if (ui.showLink) $('#calLink').focus(); break;
    case 'cal-link-go': {
      const url = $('#calLink').value;
      try { await importFromLink(url); ui.showLink = false; } catch (e) { ui.calNote = e.message; ui.calNoteBad = true; }
      renderCalendar(); break;
    }
    case 'cal-disconnect':
      S.meetings = []; Object.assign(S.settings, { calMode: 'hybrid', calImportedAt: null, calSource: '', updatedAt: now() });
      ui.calNote = 'Back to hybrid. Your meeting times were removed from Fourfold.'; ui.calNoteBad = false; commit(); break;
    case 'tab': setTab(v); break;
    case 'ms-connect': {
      const f = $('#settingsForm');
      if ($('#settingsDlg').open) { L.msClientId = f.msClientId.value.trim(); L.msTenant = f.msTenant.value.trim(); saveLocal(); }
      if (!L.msClientId) { openSettings(); showToast('Paste your Microsoft Application (client) ID first.'); $('#settingsForm').msClientId.focus(); break; }
      try { await msConnect(); } catch (e) { showToast(e.message); }
      break;
    }
    case 'ms-sync': await outlookSync(); break;
    case 'pa-on':
      if (!L.gConnected) { showToast('Connect Google Drive first (Settings), then turn this on.'); openSettings(); break; }
      L.paOn = true; saveLocal(); await paPublish(true);
      if (L.paState === 'ok') showToast('Saved to Google Drive › ' + PA_FOLDER + '. Now set up the flow in Power Automate.');
      break;
    case 'pa-publish': await paPublish(true); break;
    case 'pa-off': L.paOn = false; L.paState = ''; saveLocal(); renderCalendar(); showToast('Stopped updating the file. Your flow will leave existing blocks as they are.'); break;
    case 'feed-setup': openSettings(); setTimeout(() => { const i = $('#settingsForm').ghToken; i.scrollIntoView({ block: 'center' }); i.focus(); }, 50); break;
    case 'feed-publish': {
      if ($('#settingsDlg').open) { const f = $('#settingsForm'); L.ghToken = f.ghToken.value.trim(); L.feedGeneric = f.feedGeneric.checked; saveLocal(); }
      if (!L.ghToken) { showToast('Paste your GitHub token first.'); break; }
      await feedPublish(true); updateFeedStatus();
      if (L.feedState === 'ok') showToast('Feed published. Copy the four links into Outlook.');
      else showToast(L.feedMsg);
      break;
    }
    case 'feed-copy': {
      const url = feedUrl(v);
      try { await navigator.clipboard.writeText(url); showToast(`${TIERS[v].name} link copied. In Outlook: Add calendar › Subscribe from web › paste.`); }
      catch (e) { prompt('Copy this link:', url); }
      break;
    }
    case 'feed-stop':
      if (confirm('Stop the feed? This deletes the four links on GitHub. Remove the Fourfold calendars from Outlook afterwards.')) { await feedStop(); updateFeedStatus(); renderCalendar(); }
      break;
    case 'ms-disconnect':
      if (confirm('Disconnect Outlook? Blocks already in your calendar stay there; Fourfold just stops updating them.')) {
        Object.assign(L, { msConnected: false, msAccess: null, msAccessExp: 0, msRefresh: null, msRefreshExp: 0, outlookState: '', outlookMsg: '' }); saveLocal();
        S.meetings = []; S.outlookBlocks = [];
        Object.assign(S.settings, { calMode: 'hybrid', calImportedAt: null, calSource: '', updatedAt: now() });
        commit(); updateOutlookStatus();
      }
      break;
    case 'open-settings': openSettings(); break;
    case 'settings-cancel': $('#settingsDlg').close(); break;
    case 'sync-chip': if (L.gConnected && !driveToken()) { try { await driveSignIn(); await syncNow(); } catch (e) { showToast(e.message); } } else if (L.gConnected) { syncNow(); } else openSettings(); break;
    case 'drive-connect': {
      const f = $('#settingsForm'); L.gClientId = f.gClientId.value.replace(/\s+/g, ''); saveLocal();
      try { await driveSignIn(); await syncNow(); } catch (e) { L.syncMsg = e.message; showToast(e.message); }
      updateDriveStatus(); renderSyncChip(); break;
    }
    case 'drive-sync': if (!driveToken() && L.gConnected) { try { await driveSignIn(); } catch (e) { showToast(e.message); break; } } await syncNow(); break;
    case 'drive-disconnect':
      if (L.gToken && window.google && google.accounts && google.accounts.oauth2) { try { google.accounts.oauth2.revoke(L.gToken, () => {}); } catch (e) { /* ignore */ } }
      Object.assign(L, { gConnected: false, gToken: null, gTokenExp: 0, gFileId: null, syncState: 'off', syncMsg: '' }); saveLocal();
      updateDriveStatus(); renderSyncChip(); break;
    case 'backup': downloadFile(`fourfold-backup-${ymd(today0())}.json`, JSON.stringify(S, null, 1), 'application/json'); break;
    case 'remove-examples': removeExamples(); if ($('#settingsDlg').open) $('#settingsDlg').close(); break;
    case 'examples': loadExamples(); if ($('#settingsDlg').open) $('#settingsDlg').close(); break;
    case 'wipe':
      if (confirm('Delete all tasks, inbox items and learning? If Drive sync is on, this also clears them on your other devices.')) {
        const t = now();
        S.tasks.concat(S.inbox, S.log).forEach((x) => { x.deleted = true; x.updatedAt = t; });
        commit(); $('#settingsDlg').close(); showToast(L.gConnected ? 'All tasks deleted here and in your Drive copy.' : 'All data on this device deleted.');
      }
      break;
  }
});
document.addEventListener('change', async (ev) => {
  const el = ev.target;
  if (el.dataset.act === 'cal-file' && el.files && el.files[0]) {
    try { importCalendarText(await el.files[0].text(), 'file'); }
    catch (e) { ui.calNote = e.message; ui.calNoteBad = true; renderCalendar(); }
    el.value = '';
  }
  if (el.dataset.act === 'restore' && el.files && el.files[0]) {
    try {
      const data = JSON.parse(await el.files[0].text());
      S = mergeData(S, data); commit(); showToast('Backup restored and merged.');
    } catch (e) { showToast('That file is not a Fourfold backup.'); }
    el.value = '';
  }
});
$('#draft').addEventListener('input', updatePreview);
$('#draft').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addFromDraft(); } });
$('#dump').addEventListener('input', updateDumpHint);
$('#dump').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveDump(); } });
$('#editForm').addEventListener('submit', (e) => { if (e.submitter && e.submitter.value === 'save') saveEditor(); });
$('#settingsForm').addEventListener('submit', (e) => { if (e.submitter && e.submitter.value === 'save') saveSettings(); });

/* drag and drop between quadrants (desktop) */
document.addEventListener('dragstart', (e) => {
  const row = e.target.closest && e.target.closest('[data-drag]'); if (!row) return;
  e.dataTransfer.setData('text/plain', row.dataset.drag); e.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging');
});
document.addEventListener('dragend', (e) => { const row = e.target.closest && e.target.closest('[data-drag]'); if (row) row.classList.remove('dragging'); document.querySelectorAll('.quad.drop').forEach((q) => q.classList.remove('drop')); });
document.addEventListener('dragover', (e) => { const q = e.target.closest && e.target.closest('[data-drop]'); if (!q) return; e.preventDefault(); document.querySelectorAll('.quad.drop').forEach((x) => x !== q && x.classList.remove('drop')); q.classList.add('drop'); });
document.addEventListener('drop', (e) => {
  const q = e.target.closest && e.target.closest('[data-drop]'); if (!q) return;
  e.preventDefault(); q.classList.remove('drop');
  const id = e.dataTransfer.getData('text/plain'); const t = getTask(id);
  if (t && t.q !== q.dataset.drop) patchTask(id, { q: q.dataset.drop });
});

function setTab(tab) {
  document.body.dataset.tab = tab;
  document.querySelectorAll('[data-act=tab]').forEach((b) => { if (b.dataset.v === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  window.scrollTo(0, 0);
}

/* ---------- start ---------- */
function tick() {
  if (autoSortInbox()) commit(); else render();
}
renderAddCard();
tick();
msHandleRedirect().then((handled) => { if (L.msConnected) outlookSync(); else if (handled) render(); });
setInterval(() => { if (document.visibilityState === 'visible' && L.msConnected && !msNeedsSignIn()) outlookSync(); }, 15 * 60e3);
setInterval(() => { if (document.visibilityState === 'visible' && L.ghToken) feedPublish(); }, 15 * 60e3);
if (L.ghToken) scheduleFeed(3000);
if (L.paOn) schedulePA(4000);
setInterval(() => { if (document.visibilityState === 'visible' && L.paOn) paPublish(); }, 15 * 60e3);
setInterval(tick, 10 * 60e3);
setInterval(() => { if (document.visibilityState === 'visible' && L.gConnected && driveToken()) syncNow(); }, 90e3);
function flushNow() {
  if (L.paOn && paTimer) { clearTimeout(paTimer); paTimer = null; paPublish(); }
  if (L.ghToken && feedTimer) { clearTimeout(feedTimer); feedTimer = null; feedPublish(); }
  if (L.gConnected && syncTimer && driveToken()) { clearTimeout(syncTimer); syncTimer = null; syncNow(); }
}
window.addEventListener('pagehide', flushNow);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { tick(); if (L.gConnected && driveToken()) syncNow(); if (L.msConnected && !msNeedsSignIn()) scheduleOutlook(2000); } });
window.addEventListener('storage', (e) => { if (e.key === DATA_KEY) { S = normalise(readJSON(DATA_KEY)); render(); } });
if (L.gConnected && driveToken()) syncNow();
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
