/* Menu settimanale operai — pagina /ordini dell'Agenda.
   Stesso database Supabase dell'agenda (config.js nella cartella principale).
   - Vista operai (nessun login): sceglie primo e secondo per ogni giorno, con nome e ditta.
     Invia tramite la funzione menu_ordine_salva; il codice ricevuto resta sul telefono
     per poter modificare la propria scelta.
   - Backoffice (#admin): solo staff dell'agenda, con lo stesso login. Proposte, stato,
     riepilogo per giorno e per ditta, PDF A4. */
'use strict';
{
const CFG = window.AGENDA_CONFIG || {};
const DAYS = [['lun','Lunedì'],['mar','Martedì'],['mer','Mercoledì'],['gio','Giovedì'],['ven','Venerdì'],['sab','Sabato'],['dom','Domenica']];
const MESI = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
const DEF_SUBS = ['Pasta in bianco','Insalata mista','Formaggi misti','Affettati misti','Uova al tegamino'];
const S = { sb: null, staff: false, email: '', weeks: {}, orders: {}, ditte: [], loaded: false,
  sel: null, draft: null, dirty: false, fd: '', mine: null, wDirty: false, channel: null };

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addD = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const nextMon = () => { const d = new Date(); const w = d.getDay(); d.setDate(d.getDate() + (w === 1 ? 0 : (8 - w) % 7 || 7)); return ymd(d); };
const monOf = s => { const d = parse(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return ymd(d); };
const fmtWeek = id => { const a = parse(id), b = parse(addD(id, 6)); return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${MESI[b.getMonth()]}` : `${a.getDate()} ${MESI[a.getMonth()]} – ${b.getDate()} ${MESI[b.getMonth()]}`; };
const dayDate = (id, i) => parse(addD(id, i)).getDate();
const slug = s => s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cleanName = s => s.trim().replace(/\s+/g, ' ');
const ls = { get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } } };
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const weekIds = () => Object.keys(S.weeks).sort().reverse();
const latestWeek = pub => weekIds().map(i => S.weeks[i]).find(w => !pub || w.status !== 'bozza') || null;
const ordersOf = wk => Object.values(S.orders).filter(o => o.week === wk).sort((a, b) => a.name.localeCompare(b.name, 'it'));
const filt = os => S.fd ? os.filter(o => (o.ditta || '—') === S.fd) : os;
function lab(w, d, c, v) {
  if (!v) return ''; if (v === '-') return 'Niente'; if (v.startsWith('S:')) return v.slice(2);
  const arr = w.days?.[d]?.[c] || []; return arr[v === 'A' ? 0 : 1] || ('Opzione ' + v);
}
const blankWeek = id => { const prev = latestWeek(false); const days = {}; DAYS.forEach(([k], i) => days[k] = { on: i < 4, p: ['', ''], s: ['', ''] });
  return { id, status: 'bozza', days, subs: prev?.subs?.length ? [...prev.subs] : [...DEF_SUBS] }; };
const rowWeek = r => ({ id: r.id, status: r.status, days: r.days || {}, subs: r.subs || [] });
const rowOrder = r => ({ id: r.id, week: r.settimana, name: r.nome, ditta: r.ditta, c: r.scelte || {}, note: r.note || '', ts: r.updated_at });
const ERR = {
  SCELTE_CHIUSE: 'Le scelte per questa settimana sono chiuse: per cambiare chiedi in cucina.',
  NOME_GIA_USATO: 'C\'è già una scelta con questo nome, inviata da un altro telefono. Usa quel telefono oppure chiedi in cucina di cancellarla.',
  NOME_MANCANTE: 'Scrivi il tuo nome e cognome.',
  SETTIMANA_NON_TROVATA: 'Il menu di questa settimana non è più disponibile: ricarica la pagina.',
};
const errMsg = e => { const m = String(e?.message || e || ''); const k = Object.keys(ERR).find(x => m.includes(x)); return k ? ERR[k] : 'Non salvato: controlla la connessione e riprova.'; };

/* ================= VISTA OPERAI ================= */
const curWeek = () => latestWeek(true);
const tokKey = w => 'ordini.tok.' + w.id;
const dayStat = k => { const c = S.mine.c[k] || {}; if (c.p === '-' && c.s === '-') return 'skip'; if (c.p && c.s) return 'full'; return c.p || c.s ? 'part' : ''; };

async function loadMine(w) {
  S.mine = { c: {}, note: '', ditta: ls.get('ordini.ditta'), name: ls.get('ordini.nome'), saved: null };
  const tok = ls.get(tokKey(w));
  if (!tok) return;
  const { data, error } = await S.sb.rpc('menu_ordine_leggi', { p_token: tok });
  const r = !error && data && data[0];
  if (r) Object.assign(S.mine, { c: r.scelte || {}, note: r.note || '', ditta: r.ditta, name: r.nome, saved: r.updated_at });
}
function wTabs(w) {
  return DAYS.filter(([k]) => w.days?.[k]?.on).map(([k, l]) => { const st = dayStat(k);
    return `<button class="dtab ${st === 'skip' ? 'off' : st}" data-wgoto="${k}" aria-label="${l}${st === 'full' ? ', scelto' : st === 'skip' ? ', non pranzo' : st === 'part' ? ', da completare' : ', da scegliere'}"><i></i>${l.slice(0, 3)}</button>`; }).join('');
}
function goDay(k) { const c = $('wd-' + k), d = $('days'); if (!c || !d) return; d.scrollTo({ left: c.offsetLeft - d.offsetLeft - 2, behavior: reduced() ? 'auto' : 'smooth' }); }
function dayCard(w, k, lbl, i, closed) {
  const c = S.mine.c[k] || {}; const skip = c.p === '-' && c.s === '-'; const st = dayStat(k);
  const course = (key, title) => { const v = c[key] || ''; const opts = (w.days[k][key] || []).map((t, j) => t ? [j ? 'B' : 'A', t] : null).filter(Boolean);
    return `<div class="course">${title}</div><div class="chips">
      ${opts.map(([val, t]) => `<button class="chip" data-d="${k}" data-k="${key}" data-v="${val}" aria-pressed="${v === val}" ${closed ? 'disabled' : ''}>${esc(t)}</button>`).join('')}
      <select class="subsel ${v.startsWith('S:') ? 'on' : ''}" data-d="${k}" data-k="${key}" aria-label="${title} sostitutivo, ${lbl}" ${closed ? 'disabled' : ''}>
        <option value="">Sostitutivo…</option>${(w.subs || []).map(s => `<option value="${esc('S:' + s)}" ${v === 'S:' + s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
      </select>
      <button class="chip small" data-d="${k}" data-k="${key}" data-v="-" aria-pressed="${v === '-'}" ${closed ? 'disabled' : ''}>Niente</button></div>`; };
  return `<section class="day ${skip ? 'skip' : st === 'full' ? 'done' : ''}" id="wd-${k}"><div class="dh"><b>${lbl} ${dayDate(w.id, i)}</b>
    <button class="chip small" data-skip="${k}" aria-pressed="${skip}" ${closed ? 'disabled' : ''}>Non pranzo</button></div>
    ${course('p', 'Primo')}${course('s', 'Secondo')}
    <div class="dstate">${skip ? 'Non pranzi questo giorno' : st === 'full' ? '✓ Giorno completo' : st === 'part' ? 'Manca ' + (c.p ? 'il secondo' : 'il primo') : 'Scegli primo e secondo'}</div></section>`;
}
function renderWorker() {
  const el = $('worker'); const w = curWeek();
  if (!S.loaded) return;
  $('wbar').classList.toggle('hide', !w || location.hash === '#admin');
  if (!w) { el.innerHTML = `<div class="empty"><h2>Il menu non è ancora pronto</h2><p>Le proposte della settimana arrivano la domenica. Riprova più tardi.</p></div>`; $('sub').textContent = 'In attesa delle proposte'; return; }
  $('sub').textContent = 'Settimana ' + fmtWeek(w.id) + ' · scegli primo e secondo per ogni giorno';
  const closed = w.status === 'chiusa';
  const active = DAYS.map((d, i) => [...d, i]).filter(([k]) => w.days?.[k]?.on);
  el.innerHTML = `
   ${closed ? '<div class="note"><b>Le scelte sono chiuse.</b> Puoi vedere cosa hai scelto; per cambiare chiedi in cucina.</div>' : ''}
   <label class="f" for="nm">Il tuo nome e cognome</label>
   <input type="text" id="nm" autocomplete="name" value="${esc(S.mine.name)}" placeholder="es. Mario Rossi" ${closed ? 'disabled' : ''}>
   <label class="f" for="dt" style="margin-top:12px">Ditta di appartenenza</label>
   <input type="text" id="dt" list="dtlist" value="${esc(S.mine.ditta)}" placeholder="es. Agriturismo, Cooperativa…" ${closed ? 'disabled' : ''}>
   <datalist id="dtlist">${S.ditte.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
   <p class="msg" id="nmstate"></p>
   <div class="deckhd"><div class="daytabs" id="wtabs" aria-label="Giorni">${wTabs(w)}</div>
     <div class="arrows"><button class="btn" data-go="-1" data-deck="days" aria-label="Giorno precedente">‹</button><button class="btn" data-go="1" data-deck="days" aria-label="Giorno successivo">›</button></div></div>
   <div class="deck wdeck" id="days" tabindex="0" aria-label="Scegli giorno per giorno">${active.map(([k, l, i]) => dayCard(w, k, l, i, closed)).join('')}</div>
   <label class="f" for="nt">Note per la cucina <span class="msg">(allergie, intolleranze…)</span></label>
   <textarea id="nt" maxlength="500" ${closed ? 'disabled' : ''}>${esc(S.mine.note)}</textarea>`;
  $('save').disabled = closed;
  updState(w);
}
function updState(w) {
  const act = DAYS.filter(([k]) => w.days?.[k]?.on);
  const done = act.filter(([k]) => ['full', 'skip'].includes(dayStat(k))).length;
  const m = $('wmsg');
  if (S.wDirty) { m.className = 'msg'; m.textContent = `${done} di ${act.length} giorni completi · non ancora salvato`; }
  else if (S.mine.saved) { m.className = 'msg ok'; m.textContent = 'Salvato ✓ ' + new Date(S.mine.saved).toLocaleString('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' }); }
  else { m.className = 'msg'; m.textContent = `${done} di ${act.length} giorni completi`; }
  const st = $('nmstate'); if (st) st.textContent = S.mine.saved && !S.wDirty ? 'Hai già inviato le scelte: puoi modificarle e salvare di nuovo.' : '';
}
function rerenderDays(w) {
  const y = scrollY, x = $('days').scrollLeft, closed = w.status === 'chiusa';
  $('days').innerHTML = DAYS.map(([k, l], i) => w.days?.[k]?.on ? dayCard(w, k, l, i, closed) : '').join('');
  $('days').scrollLeft = x; $('wtabs').innerHTML = wTabs(w); scrollTo(0, y); updState(w);
}
function setChoice(w, d, k, v) {
  const was = dayStat(d) === 'full'; S.mine.c[d] = { ...(S.mine.c[d] || {}), [k]: v }; S.wDirty = true; rerenderDays(w);
  if (!was && dayStat(d) === 'full') { const act = DAYS.filter(([x]) => w.days?.[x]?.on).map(x => x[0]);
    const nx = act.slice(act.indexOf(d) + 1).find(x => !['full', 'skip'].includes(dayStat(x))); if (nx) setTimeout(() => goDay(nx), 350); }
}
function slide(deck, dir) { if (!deck) return; const c = deck.firstElementChild; const step = c ? c.getBoundingClientRect().width + 12 : 300; deck.scrollBy({ left: dir * step, behavior: reduced() ? 'auto' : 'smooth' }); }
document.addEventListener('keydown', e => { if (e.target.classList?.contains('deck') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); slide(e.target, e.key === 'ArrowLeft' ? -1 : 1); } });

$('worker').addEventListener('click', e => {
  const w = curWeek(); if (!w) return;
  const go = e.target.closest('[data-go]'); if (go) { slide($(go.dataset.deck), +go.dataset.go); return; }
  const wg = e.target.closest('[data-wgoto]'); if (wg) { goDay(wg.dataset.wgoto); return; }
  const sk = e.target.closest('[data-skip]');
  if (sk) { const k = sk.dataset.skip; const c = S.mine.c[k] || {}; S.mine.c[k] = c.p === '-' && c.s === '-' ? { p: '', s: '' } : { p: '-', s: '-' }; S.wDirty = true; rerenderDays(w); return; }
  const b = e.target.closest('button[data-v]'); if (b) setChoice(w, b.dataset.d, b.dataset.k, b.dataset.v);
});
$('worker').addEventListener('change', e => { const w = curWeek(); if (w && e.target.matches('select.subsel')) setChoice(w, e.target.dataset.d, e.target.dataset.k, e.target.value); });
$('worker').addEventListener('input', e => {
  const t = e.target, map = { nt: 'note', dt: 'ditta', nm: 'name' };
  if (map[t.id]) { S.mine[map[t.id]] = t.value; S.wDirty = true; updState(curWeek()); }
});
$('save').addEventListener('click', async () => {
  const w = curWeek(), m = $('wmsg');
  const name = cleanName($('nm').value), ditta = cleanName($('dt').value);
  const bad = (txt, el) => { m.className = 'msg err'; m.textContent = txt; el?.focus(); };
  if (name.length < 2) return bad('Scrivi il tuo nome e cognome', $('nm'));
  if (!ditta) return bad('Scrivi la ditta di appartenenza', $('dt'));
  const missing = DAYS.filter(([k]) => w.days[k]?.on && !['full', 'skip'].includes(dayStat(k))).map(d => d[1]);
  if (missing.length) { bad('Manca la scelta per: ' + missing.join(', ')); goDay(DAYS.find(d => d[1] === missing[0])[0]); return; }
  $('save').disabled = true; m.className = 'msg'; m.textContent = 'Salvataggio…';
  const { data, error } = await S.sb.rpc('menu_ordine_salva', { p_settimana: w.id, p_nome: name, p_ditta: ditta, p_scelte: S.mine.c, p_note: S.mine.note.trim(), p_token: ls.get(tokKey(w)) || null });
  $('save').disabled = false;
  if (error) return bad(errMsg(error));
  ls.set(tokKey(w), data); ls.set('ordini.nome', name); ls.set('ordini.ditta', ditta);
  Object.assign(S.mine, { name, ditta, saved: new Date().toISOString() }); S.wDirty = false; updState(w);
});
window.addEventListener('beforeunload', e => { if (S.wDirty && location.hash !== '#admin') { e.preventDefault(); e.returnValue = ''; } });

/* ================= BACKOFFICE ================= */
function renderLogin(msg = '', isErr = false) {
  $('sub').textContent = 'Area riservata allo staff dell\'agenda';
  $('admin').innerHTML = `<form class="narrow" id="login" style="max-width:420px">
    <h2>Accedi</h2><p class="msg">Usa la stessa email e password dell'agenda.</p>
    ${msg ? `<div class="note" ${isErr ? '' : 'style="background:var(--line)"'}>${esc(msg)}</div>` : ''}
    <label class="f" for="lgE">Email</label><input type="text" inputmode="email" id="lgE" autocomplete="username" required>
    <label class="f" for="lgP" style="margin-top:12px">Password</label><input type="password" id="lgP" autocomplete="current-password" required style="width:100%;min-height:44px;padding:9px 12px;border:1.5px solid var(--line);border-radius:10px;background:var(--card)">
    <p><button class="btn pri" id="lgB">Accedi</button></p></form>`;
  $('login').onsubmit = async e => {
    e.preventDefault(); $('lgB').disabled = true; $('lgB').textContent = 'Attendere…';
    const { data, error } = await S.sb.auth.signInWithPassword({ email: $('lgE').value.trim().toLowerCase(), password: $('lgP').value });
    if (error) return renderLogin(error.message === 'Invalid login credentials' ? 'Email o password non corretti.' : error.message, true);
    await enterStaff(data.user);
  };
}
async function enterStaff(user) {
  const { data: ok } = await S.sb.rpc('is_staff');
  if (!ok) { await S.sb.auth.signOut(); return renderLogin(`L'account ${user.email} non è nello staff autorizzato.`, true); }
  S.staff = true; S.email = user.email;
  $('tabs').classList.remove('hide');
  await loadAll(); subscribe(); route();
}
async function loadAll() {
  const { data: ws, error } = await S.sb.from('menu_settimane').select('*').order('id', { ascending: false });
  if (error) { $('admin').innerHTML = `<div class="empty"><h2>Database non pronto</h2><p>${esc(error.message)}</p><p>Esegui <b>supabase/ordini.sql</b> nel SQL Editor di Supabase (vedi README).</p></div>`; return; }
  S.weeks = Object.fromEntries(ws.map(r => [r.id, rowWeek(r)]));
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data: page, error: e2 } = await S.sb.from('menu_ordini').select('id,settimana,nome,ditta,scelte,note,updated_at').range(from, from + 999);
    if (e2) break; rows.push(...page); if (page.length < 1000) break;
  }
  S.orders = Object.fromEntries(rows.map(r => [r.id, rowOrder(r)]));
  S.loaded = true;
}
function subscribe() {
  if (S.channel) S.sb.removeChannel(S.channel);
  S.channel = S.sb.channel('ordini')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_ordini' }, p => {
      if (p.eventType === 'DELETE') delete S.orders[p.old?.id]; else S.orders[p.new.id] = rowOrder(p.new);
      if (location.hash === '#admin') renderSummary();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_settimane' }, p => {
      if (p.eventType === 'DELETE') delete S.weeks[p.old?.id]; else S.weeks[p.new.id] = rowWeek(p.new);
      if (location.hash === '#admin' && !S.dirty) renderAdmin();
    })
    .subscribe();
}
const tabCls = (w, k) => { const d = w.days[k]; if (!d.on) return 'off'; const n = [...d.p, ...d.s].filter(x => x.trim()).length; return n === 4 ? 'full' : n ? 'part' : ''; };
const keepScroll = (id, fn) => { const x = $(id)?.scrollLeft || 0; fn(); const el = $(id); if (el) el.scrollLeft = x; };
const clone = o => JSON.parse(JSON.stringify(o));

function renderAdmin() {
  const el = $('admin');
  if (!S.staff) return renderLogin();
  const ids = weekIds();
  if (!S.sel || (!S.weeks[S.sel] && S.draft?.id !== S.sel)) { S.sel = ids[0] || null; S.draft = S.sel ? clone(S.weeks[S.sel]) : null; S.dirty = false; }
  $('sub').textContent = 'Prepara le proposte la domenica, apri le scelte, guarda il riepilogo.';
  const w = S.draft;
  el.innerHTML = `<div class="row" style="margin-bottom:8px">
     <div><label class="f" for="wsel">Settimana</label><select id="wsel">${S.draft && !S.weeks[S.draft.id] ? `<option value="${esc(S.draft.id)}">${fmtWeek(S.draft.id)} (nuova)</option>` : ''}${ids.map(i => `<option value="${esc(i)}" ${i === S.sel ? 'selected' : ''}>${fmtWeek(i)} · ${esc(S.weeks[i].status)}</option>`).join('')}</select></div>
     <div style="flex:0 0 auto"><button class="btn" id="newW">+ Nuova settimana</button></div>
     <div style="flex:0 0 auto"><button class="btn" id="logout">Esci</button></div></div>
   ${!w ? '<div class="empty"><h2>Nessuna settimana ancora</h2><p>Crea la prima con “Nuova settimana”.</p></div>' : '<div class="cols"><section id="edit"></section><section id="summary"></section></div>'}`;
  if (w) { renderEditor(); renderSummary(); }
}
function renderEditor() { keepScroll('edeck', () => {
  const w = S.draft; const isNew = !S.weeks[w.id];
  $('edit').innerHTML = `<h2>Proposte</h2>
   ${isNew ? `<label class="f" for="wst">Lunedì di inizio</label><input type="date" id="wst" value="${esc(w.id)}" style="margin-bottom:10px">` : ''}
   <div class="f">Stato</div><div class="radios">${[['bozza', 'Bozza (non visibile)'], ['aperta', 'Aperta agli operai'], ['chiusa', 'Chiusa']].map(([v, l]) => `<button class="chip" data-st="${v}" aria-pressed="${w.status === v}">${l}</button>`).join('')}</div>
   <div class="deckhd"><div class="daytabs" aria-label="Giorni">${DAYS.map(([k, l]) => `<button class="dtab ${tabCls(w, k)}" id="tab-${k}" data-goto="${k}"><i></i>${l.slice(0, 3)}</button>`).join('')}</div>
     <div class="arrows"><button class="btn" data-go="-1" data-deck="edeck" aria-label="Giorno precedente">‹</button><button class="btn" data-go="1" data-deck="edeck" aria-label="Giorno successivo">›</button></div></div>
   <div class="deck" id="edeck" tabindex="0" aria-label="Schede dei giorni">
   ${DAYS.map(([k, l], i) => { const d = w.days[k]; return `<article class="ed ${d.on ? '' : 'off'}" id="ed-${k}"><div class="dh"><b>${l} ${dayDate(w.id, i)}<small>${d.on ? 'Pranzo previsto' : 'Nessun pranzo'}</small></b>
     <label class="tog"><input type="checkbox" data-on="${k}" ${d.on ? 'checked' : ''}> si pranza</label></div>
     ${d.on ? `<div class="course">Primo</div>
      <input type="text" data-f="${k}.p.0" value="${esc(d.p[0])}" placeholder="Primo A" aria-label="${l} primo A">
      <input type="text" data-f="${k}.p.1" value="${esc(d.p[1])}" placeholder="Primo B" aria-label="${l} primo B">
      <div class="course">Secondo</div>
      <input type="text" data-f="${k}.s.0" value="${esc(d.s[0])}" placeholder="Secondo A" aria-label="${l} secondo A">
      <input type="text" data-f="${k}.s.1" value="${esc(d.s[1])}" placeholder="Secondo B" aria-label="${l} secondo B">`
      : '<div class="offtxt">Spunta “si pranza” per inserire le proposte</div>'}
     </article>`; }).join('')}</div>
   <label class="f" for="subs">Piatti sostitutivi fissi <span class="msg">(uno per riga, valgono per ogni giorno)</span></label>
   <textarea id="subs" rows="5">${esc((w.subs || []).join('\n'))}</textarea>
   <div class="row" style="margin-top:12px"><button class="btn pri" id="saveW" style="flex:0 0 auto">Salva settimana</button><span class="msg" id="emsg">${S.dirty ? 'Modifiche non salvate' : ''}</span></div>
   <p class="msg">Link per gli operai: questa pagina senza “#admin”. Vedono l'ultima settimana aperta o chiusa.</p>`;
}); }
function renderSummary() { keepScroll('sdeck', () => {
  const el = $('summary'); if (!el) return;
  const w = S.weeks[S.sel] || S.draft; const all = ordersOf(w.id); const os = filt(all);
  const dts = [...new Set(all.map(o => o.ditta || '—'))].sort((a, b) => a.localeCompare(b, 'it'));
  if (S.fd && !dts.includes(S.fd)) S.fd = '';
  const act = DAYS.map((d, i) => [...d, i]).filter(([k]) => w.days[k]?.on);
  const others = new Set(Object.values(S.orders).filter(o => o.week !== w.id).map(o => o.name));
  all.forEach(o => others.delete(o.name));
  const per = act.map(([k, l, i]) => {
    const tally = c => { const m = {}; os.forEach(o => { const v = o.c?.[k]?.[c]; if (!v) return; const t = lab(w, k, c, v); (m[t] = m[t] || []).push(o.name); }); return Object.entries(m).sort((a, b) => b[1].length - a[1].length); };
    const blk = (c, t) => `<div class="course">${t}</div>${tally(c).map(([d, ns]) => `<div class="li"><span class="n">${ns.length}</span><span>${esc(d)}<small>${ns.map(esc).join(', ')}</small></span></div>`).join('') || '<div class="msg">Nessuna scelta</div>'}`;
    return `<div class="sum"><h3>${l} ${dayDate(w.id, i)}</h3>${blk('p', 'Primi')}${blk('s', 'Secondi')}</div>`; }).join('');
  const notes = os.filter(o => o.note);
  el.innerHTML = `<h2>Riepilogo <span class="pill ${esc(w.status)}">${esc(w.status)}</span></h2>
   <div class="row" style="margin-bottom:8px"><div><label class="f" for="fd">Ditta</label><select id="fd"><option value="">Tutte le ditte (${all.length})</option>${dts.map(d => `<option value="${esc(d)}" ${S.fd === d ? 'selected' : ''}>${esc(d)} (${all.filter(o => (o.ditta || '—') === d).length})</option>`).join('')}</select></div></div>
   <p class="msg">${os.length} ${os.length === 1 ? 'persona ha' : 'persone hanno'} scelto${others.size ? ` · mancano ${others.size} nomi delle settimane passate: <b>${[...others].sort().map(esc).join(', ')}</b>` : ''}</p>
   <div class="row"><button class="btn pri" id="pdf" style="flex:0 0 auto">Stampa riepilogo (PDF A4)</button><button class="btn" id="copy" style="flex:0 0 auto">Copia riepilogo</button><span class="msg" id="cmsg"></span></div>
   ${act.length > 1 ? '<div class="deckhd"><span class="msg">Scorri i giorni</span><div class="arrows"><button class="btn" data-go="-1" data-deck="sdeck" aria-label="Giorno precedente">‹</button><button class="btn" data-go="1" data-deck="sdeck" aria-label="Giorno successivo">›</button></div></div>' : ''}
   <div class="deck sumdeck" id="sdeck" tabindex="0" aria-label="Riepilogo per giorno">${per}</div>
   ${notes.length ? `<div class="sum"><h3>Note</h3>${notes.map(o => `<div class="li"><span class="n">•</span><span><b>${esc(o.name)}</b>: ${esc(o.note)}</span></div>`).join('')}</div>` : ''}
   <h2 style="margin-top:20px">Scelte per persona</h2>
   ${os.length ? `<div class="scroll"><table><thead><tr><th>Nome</th><th>Ditta</th>${act.map(([, l]) => `<th>${l.slice(0, 3)}</th>`).join('')}<th></th></tr></thead><tbody>
   ${os.map(o => `<tr><td><b>${esc(o.name)}</b><br><span class="msg">${new Date(o.ts).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></td><td>${esc(o.ditta || '—')}</td>${act.map(([k]) => `<td>${esc(lab(w, k, 'p', o.c?.[k]?.p))}<br>${esc(lab(w, k, 's', o.c?.[k]?.s))}</td>`).join('')}<td><button class="del" data-del="${esc(o.id)}" aria-label="Elimina scelta di ${esc(o.name)}">×</button></td></tr>`).join('')}
   </tbody></table></div>` : '<p class="msg">Ancora nessuna scelta per questa settimana.</p>'}`;
}); }
function summaryText() {
  const w = S.weeks[S.sel] || S.draft; const os = filt(ordersOf(w.id));
  let t = `MENU ${fmtWeek(w.id)}${S.fd ? ' — ' + S.fd : ''} — ${os.length} persone\n`;
  DAYS.forEach(([k, l], i) => { if (!w.days[k]?.on) return; t += `\n${l.toUpperCase()} ${dayDate(w.id, i)}\n`;
    ['p', 's'].forEach(c => { const m = {}; os.forEach(o => { const v = o.c?.[k]?.[c]; if (v) { const x = lab(w, k, c, v); m[x] = (m[x] || 0) + 1; } });
      t += (c === 'p' ? ' Primi: ' : ' Secondi: ') + (Object.entries(m).map(([d, n]) => `${n} ${d}`).join(', ') || '—') + '\n'; }); });
  const notes = os.filter(o => o.note); if (notes.length) t += '\nNOTE\n' + notes.map(o => ` ${o.name}: ${o.note}`).join('\n') + '\n';
  return t;
}

let libP = null;
const loadJs = src => new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
const loadPdf = () => libP || (libP = loadJs('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js')
  .then(() => loadJs('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js')).catch(e => { libP = null; throw e; }));
async function makePdf(btn) {
  const msg = $('cmsg'); const w = S.weeks[S.sel] || S.draft; const os = filt(ordersOf(w.id));
  btn.disabled = true; msg.textContent = 'Preparo il PDF…';
  try {
    await loadPdf();
    const act = DAYS.map((d, i) => [...d, i]).filter(([k]) => w.days[k]?.on);
    const orient = act.length > 4 ? 'landscape' : 'portrait';
    const doc = new window.jspdf.jsPDF({ orientation: orient, unit: 'mm', format: 'a4' });
    const PW = doc.internal.pageSize.getWidth(), OL = [61, 86, 38], TOM = [201, 58, 38];
    const head = `Menu settimana ${fmtWeek(w.id)}`;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text(head, 14, 18);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(90);
    doc.text(`${S.fd ? 'Ditta: ' + S.fd : 'Tutte le ditte'}  ·  ${os.length} persone  ·  stampato il ${new Date().toLocaleString('it-IT', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`, 14, 25);
    doc.setTextColor(0);
    const body = [];
    act.forEach(([k, l, i]) => ['p', 's'].forEach(c => {
      const m = {}; os.forEach(o => { const v = o.c?.[k]?.[c]; if (v) { const x = lab(w, k, c, v); (m[x] = m[x] || []).push(o.name); } });
      const ent = Object.entries(m).sort((a, b) => b[1].length - a[1].length); if (!ent.length) ent.push(['—', []]);
      ent.forEach(([d, ns], j) => body.push([j === 0 && c === 'p' ? `${l} ${dayDate(w.id, i)}` : '', j === 0 ? (c === 'p' ? 'Primo' : 'Secondo') : '', d, { content: String(ns.length), styles: { halign: 'right', fontStyle: 'bold' } }, ns.join(', ')]));
    }));
    doc.autoTable({ startY: 31, head: [['Giorno', 'Portata', 'Piatto', 'N.', 'Chi']], body, theme: 'grid', styles: { fontSize: 9, cellPadding: 1.8, valign: 'top' }, headStyles: { fillColor: OL },
      columnStyles: { 0: { cellWidth: 26, fontStyle: 'bold' }, 1: { cellWidth: 18 }, 2: { cellWidth: 48 }, 3: { cellWidth: 10 } }, margin: { left: 14, right: 14 } });
    const byD = {}; os.forEach(o => { const d = o.ditta || '—'; byD[d] = (byD[d] || 0) + 1; });
    if (!S.fd && Object.keys(byD).length > 1) doc.autoTable({ startY: doc.lastAutoTable.finalY + 6, head: [['Ditta', 'Persone']], body: Object.entries(byD).sort().map(([d, n]) => [d, { content: String(n), styles: { halign: 'right' } }]),
      theme: 'grid', styles: { fontSize: 9, cellPadding: 1.8 }, headStyles: { fillColor: OL }, tableWidth: 90, margin: { left: 14 } });
    doc.addPage('a4', orient);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text('Scelte per persona — ' + fmtWeek(w.id) + (S.fd ? ' — ' + S.fd : ''), 14, 16);
    doc.autoTable({ startY: 21, head: [['Nome', 'Ditta', ...act.map(([, l, i]) => `${l.slice(0, 3)} ${dayDate(w.id, i)}`)]],
      body: os.map(o => [o.name, o.ditta || '—', ...act.map(([k]) => `${lab(w, k, 'p', o.c?.[k]?.p)}\n${lab(w, k, 's', o.c?.[k]?.s)}`)]),
      theme: 'grid', styles: { fontSize: 8, cellPadding: 1.5, valign: 'top' }, headStyles: { fillColor: OL }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 30 }, 1: { cellWidth: 24 } }, margin: { left: 14, right: 14 } });
    const notes = os.filter(o => o.note);
    if (notes.length) doc.autoTable({ startY: doc.lastAutoTable.finalY + 6, head: [['Note per la cucina', '']], body: notes.map(o => [o.name, o.note]),
      theme: 'grid', styles: { fontSize: 9, cellPadding: 1.8 }, headStyles: { fillColor: TOM }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40 } }, margin: { left: 14, right: 14 } });
    const n = doc.getNumberOfPages();
    for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFontSize(8); doc.setTextColor(120); doc.text(`${head} · pagina ${p} di ${n}`, PW - 14, doc.internal.pageSize.getHeight() - 8, { align: 'right' }); }
    const fname = `menu-${w.id}${S.fd ? '-' + slug(S.fd) : ''}.pdf`;
    doc.save(fname); msg.textContent = 'PDF scaricato: ' + fname;
  } catch (err) { msg.textContent = 'PDF non riuscito: controlla la connessione e riprova'; }
  btn.disabled = false;
}

$('admin').addEventListener('click', async e => {
  const t = e.target;
  const go = t.closest('[data-go]'); if (go) { slide($(go.dataset.deck), +go.dataset.go); return; }
  const gt = t.closest('[data-goto]'); if (gt) { const c = $('ed-' + gt.dataset.goto); c?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', inline: 'start', block: 'nearest' }); c?.querySelector('input[type=text]')?.focus({ preventScroll: true }); return; }
  if (t.id === 'logout') { if (S.channel) S.sb.removeChannel(S.channel); await S.sb.auth.signOut(); S.staff = false; $('tabs').classList.add('hide'); renderLogin('Sei uscito.'); return; }
  if (t.id === 'newW') {
    if (S.dirty && !S.confirmNew) { S.confirmNew = true; $('emsg').textContent = 'Ci sono modifiche non salvate: premi di nuovo per scartarle'; return; }
    S.confirmNew = false; let id = nextMon(); while (S.weeks[id]) id = addD(id, 7); S.draft = blankWeek(id); S.sel = id; S.dirty = true; renderAdmin(); return;
  }
  const st = t.closest('[data-st]'); if (st) { S.draft.status = st.dataset.st; S.dirty = true; renderEditor(); return; }
  if (t.id === 'saveW') {
    const w = S.draft; w.subs = $('subs').value.split('\n').map(s => s.trim()).filter(Boolean);
    t.disabled = true; $('emsg').textContent = 'Salvataggio…';
    const { error } = await S.sb.from('menu_settimane').upsert({ id: w.id, status: w.status, days: w.days, subs: w.subs, updated_at: new Date().toISOString() });
    if (error) { $('emsg').textContent = 'Non salvato: ' + error.message; t.disabled = false; return; }
    S.weeks[w.id] = clone(w); S.dirty = false; renderAdmin(); $('emsg').textContent = 'Salvato ✓'; return;
  }
  if (t.id === 'pdf') { makePdf(t); return; }
  if (t.id === 'copy') { try { await navigator.clipboard.writeText(summaryText()); $('cmsg').textContent = 'Copiato: incollalo dove vuoi'; } catch (err) { $('cmsg').textContent = 'Copia non riuscita'; } return; }
  const del = t.closest('[data-del]');
  if (del) { if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Elimina?'; return; }
    const { error } = await S.sb.from('menu_ordini').delete().eq('id', del.dataset.del);
    if (error) { del.textContent = 'Errore'; return; } delete S.orders[del.dataset.del]; renderSummary(); }
});
$('admin').addEventListener('input', e => { const t = e.target;
  if (t.dataset.f) { const [k, c, j] = t.dataset.f.split('.'); S.draft.days[k][c][+j] = t.value; S.dirty = true; $('emsg').textContent = 'Modifiche non salvate'; const tb = $('tab-' + k); if (tb) tb.className = 'dtab ' + tabCls(S.draft, k); }
  if (t.id === 'subs') { S.dirty = true; $('emsg').textContent = 'Modifiche non salvate'; } });
$('admin').addEventListener('change', e => { const t = e.target;
  if (t.dataset.on) { S.draft.subs = $('subs').value.split('\n').map(s => s.trim()).filter(Boolean); S.draft.days[t.dataset.on].on = t.checked; S.dirty = true; renderEditor(); }
  if (t.id === 'wst' && t.value) { const id = monOf(t.value); if (S.weeks[id]) { S.sel = id; S.draft = clone(S.weeks[id]); S.dirty = false; renderAdmin(); return; } S.draft.id = id; S.sel = id; renderAdmin(); }
  if (t.id === 'wsel') { S.sel = t.value; S.draft = S.weeks[t.value] ? clone(S.weeks[t.value]) : S.draft; S.dirty = !S.weeks[t.value]; renderAdmin(); }
  if (t.id === 'fd') { S.fd = t.value; renderSummary(); } });
window.addEventListener('beforeunload', e => { if (S.dirty && location.hash === '#admin') { e.preventDefault(); e.returnValue = ''; } });

/* ================= AVVIO E NAVIGAZIONE ================= */
function route() {
  const a = location.hash === '#admin';
  $('worker').classList.toggle('hide', a); $('admin').classList.toggle('hide', !a);
  $('tW').classList.toggle('on', !a); $('tA').classList.toggle('on', a);
  $('ttl').textContent = a ? 'Backoffice menu' : 'Il menu della settimana';
  $('wbar').classList.toggle('hide', a || !curWeek());
  if (a) renderAdmin(); else renderWorker();
}
window.addEventListener('hashchange', route);

async function boot() {
  if (!CFG.supabaseUrl || !CFG.supabaseAnonKey || !window.supabase) {
    $('sub').textContent = 'Pagina non collegata al database';
    $('worker').innerHTML = '<div class="empty"><h2>Database non configurato</h2><p>Il menu operai usa il database condiviso dell\'agenda: compila config.js (vedi README).</p></div>';
    return;
  }
  S.sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true } });
  const { data: sess } = await S.sb.auth.getSession();
  if (sess.session) {
    const { data: ok } = await S.sb.rpc('is_staff');
    if (ok) { S.staff = true; S.email = sess.session.user.email; $('tabs').classList.remove('hide'); await loadAll(); subscribe(); }
  }
  if (!S.staff) {
    const { data, error } = await S.sb.from('menu_settimane').select('*').neq('status', 'bozza').order('id', { ascending: false }).limit(1);
    if (error) { $('sub').textContent = 'Menu non disponibile'; $('worker').innerHTML = '<div class="empty"><p>Non riesco a caricare il menu. Controlla la connessione e ricarica la pagina.</p></div>'; return; }
    S.weeks = Object.fromEntries(data.map(r => [r.id, rowWeek(r)]));
    S.loaded = true;
  }
  const w = curWeek();
  if (w) await loadMine(w); else S.mine = { c: {}, note: '', ditta: '', name: '', saved: null };
  S.sb.rpc('menu_ditte').then(({ data }) => { if (data) { S.ditte = data.map(x => typeof x === 'string' ? x : Object.values(x)[0]); const dl = $('dtlist'); if (dl) dl.innerHTML = S.ditte.map(n => `<option value="${esc(n)}">`).join(''); } });
  route();
}
boot();
}
