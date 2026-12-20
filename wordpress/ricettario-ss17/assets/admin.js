/* Ricettario SS17 — app di gestione nella bacheca WordPress. Tutti i dati passano dall'API REST del plugin. */
(function () {
  'use strict';
  const C = window.RSS17;
  const AL = C.allergens, CO = C.courses, NU = C.nutrients;
  const root = document.getElementById('rss17-app');
  const st = { tab: 'dashboard', ing: [], rec: [], men: [], settings: {}, q: '', cat: '', course: '' };

  /* ---------------------------------------------------------------- utilità */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? 0 : n; };
  const eur = v => (st.settings.currency || '€') + ' ' + num(v).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt = (v, d = 1) => num(v).toLocaleString('it-IT', { maximumFractionDigits: d });
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const alNames = list => (list || []).map(a => AL[a] || a);
  const badges = (list, cls = 'warn') => (list || []).map(a => `<span class="rss-b ${cls}">${esc(AL[a] || a)}</span>`).join('');
  const fcClass = p => p == null ? '' : p > num(st.settings.target_fc) + 5 ? 'bad' : p > num(st.settings.target_fc) ? 'warn' : 'ok';

  async function api(path, method = 'GET', body) {
    const r = await fetch(C.api + path, {
      method, credentials: 'same-origin',
      headers: { 'X-WP-Nonce': C.nonce, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast('⚠️ ' + (j.message || 'Errore ' + r.status)); throw new Error(j.message); }
    return j;
  }
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'rss-toast'; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 3200);
  }
  function modal(title, html, wide) {
    closeModal();
    const m = document.createElement('div'); m.className = 'rss-modal-bg';
    m.innerHTML = `<div class="rss-modal ${wide ? 'wide' : ''}"><div class="rss-modal-head"><h2>${esc(title)}</h2><button class="rss-x" data-close>×</button></div><div class="rss-modal-body">${html}</div></div>`;
    document.body.appendChild(m);
    m.addEventListener('click', e => { if (e.target === m || e.target.hasAttribute('data-close')) closeModal(); });
    return m;
  }
  function closeModal() { $$('.rss-modal-bg').forEach(m => m.remove()); }
  function printDoc(title, body) {
    const w = window.open('', '_blank');
    w.document.write(`<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${body}<script>setTimeout(()=>print(),300)<\/script></body></html>`);
    w.document.close();
  }
  const PRINT_CSS = `body{font:13px/1.45 system-ui,Segoe UI,Arial,sans-serif;color:#111;margin:24px}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px;border-bottom:1px solid #999}
  table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f1f1f1}.r{text-align:right}.c{text-align:center}
  .muted{color:#666}.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.box{border:1px solid #bbb;padding:8px;border-radius:4px}
  .label{width:90mm;border:1px dashed #555;padding:4mm;margin:0 6mm 6mm 0;display:inline-block;vertical-align:top;font-size:10px;page-break-inside:avoid}.label h3{font-size:13px;margin:0 0 3px}.label table{font-size:9px}.label td,.label th{padding:1px 3px}
  .vert{writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap;font-weight:normal}@media print{body{margin:8mm}}`;
  const head = () => `<div class="muted">${esc(st.settings.business || '')}${st.settings.address ? ' · ' + esc(st.settings.address) : ''}</div>`;

  /* ---------------------------------------------------------------- caricamento */
  async function load() {
    [st.ing, st.rec, st.men, st.settings] = await Promise.all([api('/ingredients'), api('/recipes'), api('/menus'), api('/settings')]);
  }
  async function refresh() { await load(); render(); }

  const TABS = [
    ['dashboard', '📊 Riepilogo'], ['ingredienti', '🥕 Ingredienti'], ['ricette', '📖 Ricette'],
    ['menu', '🍽️ Menu'], ['allergeni', '⚠️ Allergeni'], ['impostazioni', '⚙️ Impostazioni'],
  ];
  function render() {
    root.innerHTML = `<div class="rss-top"><h1>Ricettario</h1><nav>${TABS.map(([k, l]) => `<a href="#" data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav></div><div id="rss-view"></div>`;
    $$('[data-tab]').forEach(a => a.onclick = e => { e.preventDefault(); st.tab = a.dataset.tab; st.q = ''; render(); });
    VIEWS[st.tab]($('#rss-view'));
  }

  /* ---------------------------------------------------------------- riepilogo */
  function vDashboard(el) {
    const dishes = st.rec.filter(r => !r.is_base);
    const over = dishes.filter(r => r.food_cost_pct != null && r.food_cost_pct > num(st.settings.target_fc)).sort((a, b) => b.food_cost_pct - a.food_cost_pct);
    const noPrice = st.ing.filter(i => !(num(i.package_price) > 0));
    const withFc = dishes.filter(r => r.food_cost_pct != null);
    const avg = withFc.length ? withFc.reduce((a, r) => a + r.food_cost_pct, 0) / withFc.length : null;
    el.innerHTML = `
      <div class="rss-kpis">
        <div class="rss-kpi"><b>${st.ing.length}</b><span>ingredienti</span></div>
        <div class="rss-kpi"><b>${dishes.length}</b><span>piatti</span></div>
        <div class="rss-kpi"><b>${st.rec.length - dishes.length}</b><span>semilavorati</span></div>
        <div class="rss-kpi"><b>${st.men.length}</b><span>menu</span></div>
        <div class="rss-kpi ${fcClass(avg)}"><b>${avg == null ? '—' : fmt(avg) + '%'}</b><span>food cost medio (obiettivo ${fmt(st.settings.target_fc)}%)</span></div>
      </div>
      <div class="rss-cols">
        <div class="rss-card"><h3>Piatti sopra l'obiettivo di food cost</h3>
          ${over.length ? `<table class="rss-t"><tr><th>Piatto</th><th class="r">Costo porz.</th><th class="r">Prezzo</th><th class="r">FC</th></tr>${over.map(r => `<tr><td><a href="#" data-open="${r.id}">${esc(r.name)}</a></td><td class="r">${eur(r.cost_portion)}</td><td class="r">${eur(r.sale_price)}</td><td class="r"><span class="rss-b ${fcClass(r.food_cost_pct)}">${fmt(r.food_cost_pct)}%</span></td></tr>`).join('')}</table>` : '<p class="muted">Nessuno: ottimo lavoro.</p>'}
        </div>
        <div class="rss-card"><h3>Ingredienti senza prezzo (${noPrice.length})</h3>
          <p class="muted">Senza prezzo il food cost dei piatti che li usano è sottostimato.</p>
          <div class="rss-chips">${noPrice.slice(0, 60).map(i => `<a href="#" class="rss-b" data-ing="${i.id}">${esc(i.name)}</a>`).join('')}</div>
        </div>
      </div>
      <div class="rss-card"><h3>Portale clienti (shortcode da incollare in pagine e articoli)</h3>
        <table class="rss-t">
          <tr><td><code>[ricettario_menu id="ID"]</code></td><td>Menu con piatti, allergeni, ingredienti, valori nutrizionali e filtro per allergie</td></tr>
          <tr><td><code>[ricettario_piatti portata="primo"]</code></td><td>Tutti i piatti visibili, eventualmente di una sola portata (${Object.keys(CO).join(', ')})</td></tr>
          <tr><td><code>[ricettario_allergeni menu="ID"]</code></td><td>Tabella allergeni (libro ingredienti) di un menu o di tutti i piatti visibili</td></tr>
        </table>
        ${st.men.length ? `<p class="muted">ID dei menu: ${st.men.map(m => `${esc(m.name)} = <b>${m.id}</b>`).join(' · ')}</p>` : ''}
      </div>`;
    $$('[data-open]', el).forEach(a => a.onclick = e => { e.preventDefault(); editRecipe(+a.dataset.open); });
    $$('[data-ing]', el).forEach(a => a.onclick = e => { e.preventDefault(); editIngredient(st.ing.find(i => i.id == a.dataset.ing)); });
  }

  /* ---------------------------------------------------------------- ingredienti */
  function vIngredienti(el) {
    const cats = [...new Set(st.ing.map(i => i.category).filter(Boolean))].sort();
    const list = st.ing.filter(i => (!st.q || (i.name + ' ' + i.supplier).toLowerCase().includes(st.q.toLowerCase())) && (!st.cat || i.category === st.cat));
    el.innerHTML = `
      <div class="rss-bar"><input type="search" id="q" placeholder="Cerca ingrediente o fornitore…" value="${esc(st.q)}">
        <select id="cat"><option value="">Tutte le categorie</option>${cats.map(c => `<option ${c === st.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <span class="sp"></span><button class="button" id="csv">⬇ CSV</button><button class="button button-primary" id="add">+ Nuovo ingrediente</button></div>
      <table class="rss-t hover"><thead><tr><th>Ingrediente</th><th>Categoria</th><th>Fornitore</th><th class="r">Prezzo acquisto</th><th class="r">Resa</th><th class="r">Costo netto</th><th>Allergeni</th><th class="r">kcal/100g</th></tr></thead>
      <tbody>${list.map(i => `<tr data-id="${i.id}"><td><b>${esc(i.name)}</b>${i.vegan ? ' <span class="rss-b ok">vegano</span>' : i.vegetarian ? ' <span class="rss-b ok">veg.</span>' : ''}</td><td>${esc(i.category)}</td><td>${esc(i.supplier)}</td>
        <td class="r">${num(i.package_price) > 0 ? eur(i.package_price) + ' / ' + fmt(i.package_qty, 3) + ' ' + i.unit : '<span class="rss-b warn">da inserire</span>'}</td>
        <td class="r">${fmt(i.yield_pct)}%</td><td class="r">${eur(i.cost_per_kg)}/${i.unit === 'l' ? 'l' : 'kg'}</td><td>${badges(i.allergens)}${i.traces.length ? badges(i.traces, 'trace') : ''}</td><td class="r">${fmt(i.kcal, 0)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Nessun ingrediente.</td></tr>'}</tbody></table>`;
    $('#q').oninput = e => { st.q = e.target.value; const p = e.target.selectionStart; vIngredienti(el); $('#q').focus(); $('#q').setSelectionRange(p, p); };
    $('#cat').onchange = e => { st.cat = e.target.value; vIngredienti(el); };
    $('#add').onclick = () => editIngredient();
    $('#csv').onclick = () => downloadCsv('ingredienti.csv', [['Nome', 'Categoria', 'Fornitore', 'Unità', 'Quantità confezione', 'Prezzo confezione', 'Resa %', 'Costo netto al kg', 'Allergeni', ...Object.values(NU).map(n => n[0])],
      ...st.ing.map(i => [i.name, i.category, i.supplier, i.unit, i.package_qty, i.package_price, i.yield_pct, i.cost_per_kg, alNames(i.allergens).join(' '), ...Object.keys(NU).map(k => i[k])])]);
    $$('tbody tr[data-id]', el).forEach(tr => tr.onclick = () => editIngredient(st.ing.find(i => i.id == tr.dataset.id)));
  }

  function alChecks(name, sel) {
    return `<div class="rss-checks">${Object.entries(AL).map(([k, l]) => `<label><input type="checkbox" name="${name}" value="${k}" ${(sel || []).includes(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>`;
  }

  function editIngredient(i) {
    const isNew = !i;
    i = i || { name: '', label_name: '', category: '', supplier: '', unit: 'kg', package_qty: 1, package_price: 0, piece_weight: 0, yield_pct: 100, allergens: [], traces: [], vegan: false, vegetarian: false, notes: '' };
    const cats = [...new Set(st.ing.map(x => x.category).filter(Boolean))];
    const m = modal(isNew ? 'Nuovo ingrediente' : i.name, `
      <form class="rss-form" id="f">
        <div class="g4">
          <label class="s2">Nome<input name="name" required value="${esc(i.name)}"></label>
          <label>Categoria<input name="category" list="cats" value="${esc(i.category)}"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
          <label>Fornitore<input name="supplier" value="${esc(i.supplier)}"></label>
          <label class="s4">Denominazione per l'etichetta <small>(es. "farina di grano tenero tipo 00")</small><input name="label_name" value="${esc(i.label_name)}"></label>
        </div>
        <fieldset><legend>Acquisto e resa</legend><div class="g4">
          <label>Unità di acquisto<select name="unit">${[['kg', 'chilogrammi'], ['l', 'litri'], ['pz', 'pezzi']].map(([v, l]) => `<option value="${v}" ${i.unit === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>Quantità confezione<input name="package_qty" type="number" step="0.001" value="${i.package_qty}"></label>
          <label>Prezzo confezione (IVA escl.)<input name="package_price" type="number" step="0.0001" value="${i.package_price}"></label>
          <label class="pz">Peso di un pezzo (g)<input name="piece_weight" type="number" step="0.1" value="${i.piece_weight}"></label>
          <label>Resa netta % <small>(dopo pulizia/scarto)</small><input name="yield_pct" type="number" step="0.1" value="${i.yield_pct}"></label>
          <div class="s2 rss-calc" id="cpk"></div>
        </div></fieldset>
        <fieldset><legend>Allergeni contenuti (Reg. UE 1169/2011)</legend>${alChecks('allergens', i.allergens)}</fieldset>
        <fieldset><legend>Può contenere tracce di</legend>${alChecks('traces', i.traces)}</fieldset>
        <fieldset><legend>Valori nutrizionali per 100 g</legend><div class="g4">
          ${Object.entries(NU).map(([k, n]) => `<label>${esc(n[0])} (${n[1]})<input name="${k}" type="number" step="0.01" value="${i[k] ?? 0}"></label>`).join('')}
        </div></fieldset>
        <div class="g4"><label class="chk"><input type="checkbox" name="vegetarian" ${i.vegetarian ? 'checked' : ''}> Vegetariano</label><label class="chk"><input type="checkbox" name="vegan" ${i.vegan ? 'checked' : ''}> Vegano</label>
          <label class="s4">Note<textarea name="notes" rows="2">${esc(i.notes)}</textarea></label></div>
        <div class="rss-foot">${isNew ? '' : '<button type="button" class="button rss-danger" id="del">Elimina</button>'}<span class="sp"></span><button type="button" class="button" data-close>Annulla</button><button class="button button-primary">Salva</button></div>
      </form>`, true);
    const f = $('#f', m);
    const upd = () => {
      const d = formData(f);
      $('.pz', m).style.display = d.unit === 'pz' ? '' : 'none';
      const g = num(d.package_qty) * (d.unit === 'pz' ? Math.max(0.0001, num(d.piece_weight)) : 1000);
      const c = g > 0 ? num(d.package_price) / g / (Math.max(1, num(d.yield_pct)) / 100) * 1000 : 0;
      $('#cpk', m).innerHTML = `Costo netto: <b>${eur(c)}</b> al kg${d.unit === 'pz' ? ` · ${eur(c / 1000 * num(d.piece_weight))} al pezzo` : ''}`;
    };
    f.oninput = upd; upd();
    f.onsubmit = async e => {
      e.preventDefault();
      const d = formData(f);
      await api(isNew ? '/ingredients' : '/ingredients/' + i.id, 'POST', d);
      closeModal(); toast('Ingrediente salvato'); refresh();
    };
    $('#del', m)?.addEventListener('click', async () => { if (confirm('Eliminare l\'ingrediente?')) { await api('/ingredients/' + i.id, 'DELETE'); closeModal(); refresh(); } });
  }

  const MULTI = ['allergens', 'traces', 'extra_allergens', 'recipes'];
  function formData(f) {
    const d = {};
    $$('input,select,textarea', f).forEach(x => {
      if (!x.name) return;
      if (x.type === 'checkbox') {
        if (MULTI.includes(x.name)) { d[x.name] = d[x.name] || []; if (x.checked) d[x.name].push(x.value); }
        else d[x.name] = x.checked;
      } else d[x.name] = x.value;
    });
    return d;
  }

  /* ---------------------------------------------------------------- ricette */
  function vRicette(el) {
    const list = st.rec.filter(r => (!st.q || r.name.toLowerCase().includes(st.q.toLowerCase())) && (!st.course || (st.course === '_base' ? r.is_base : r.course === st.course && !r.is_base)));
    el.innerHTML = `
      <div class="rss-bar"><input type="search" id="q" placeholder="Cerca ricetta…" value="${esc(st.q)}">
        <select id="co"><option value="">Tutte</option><option value="_base" ${st.course === '_base' ? 'selected' : ''}>Solo semilavorati</option>${Object.entries(CO).map(([k, l]) => `<option value="${k}" ${st.course === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <span class="sp"></span><button class="button" id="csv">⬇ CSV</button><button class="button button-primary" id="add">+ Nuova ricetta</button></div>
      <table class="rss-t hover"><thead><tr><th>Ricetta</th><th>Portata</th><th class="r">Porzioni</th><th class="r">Costo porz.</th><th class="r">Prezzo</th><th class="r">Food cost</th><th>Allergeni</th><th class="r">kcal porz.</th></tr></thead>
      <tbody>${list.map(r => `<tr data-id="${r.id}"><td><b>${esc(r.name)}</b>${r.is_base ? ' <span class="rss-b info">semilavorato</span>' : ''}${!r.visible ? ' <span class="rss-b">nascosto</span>' : ''}${r.vegan ? ' <span class="rss-b ok">vegano</span>' : r.vegetarian ? ' <span class="rss-b ok">veg.</span>' : ''}${r.missing_price.length ? ' <span class="rss-b warn" title="Ingredienti senza prezzo: ' + esc(r.missing_price.join(', ')) + '">prezzi mancanti</span>' : ''}</td>
        <td>${esc(CO[r.course] || '')}</td><td class="r">${fmt(r.portions)}</td><td class="r">${eur(r.cost_portion)}</td><td class="r">${r.sale_price ? eur(r.sale_price) : '—'}</td>
        <td class="r">${r.food_cost_pct == null ? '—' : `<span class="rss-b ${fcClass(r.food_cost_pct)}">${fmt(r.food_cost_pct)}%</span>`}</td><td>${badges(r.allergens)}</td><td class="r">${fmt(r.kcal_portion, 0)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Nessuna ricetta: creane una con “+ Nuova ricetta”.</td></tr>'}</tbody></table>`;
    $('#q').oninput = e => { st.q = e.target.value; const p = e.target.selectionStart; vRicette(el); $('#q').focus(); $('#q').setSelectionRange(p, p); };
    $('#co').onchange = e => { st.course = e.target.value; vRicette(el); };
    $('#add').onclick = () => editRecipe();
    $('#csv').onclick = () => downloadCsv('ricette.csv', [['Ricetta', 'Portata', 'Semilavorato', 'Porzioni', 'Costo porzione', 'Prezzo', 'Food cost %', 'Allergeni', 'kcal porzione'],
      ...st.rec.map(r => [r.name, CO[r.course], r.is_base ? 'sì' : 'no', r.portions, r.cost_portion, r.sale_price, r.food_cost_pct ?? '', alNames(r.allergens).join(' '), r.kcal_portion])]);
    $$('tbody tr[data-id]', el).forEach(tr => tr.onclick = () => editRecipe(+tr.dataset.id));
  }

  function itemOptions(sel, selfId) {
    const byCat = {};
    st.ing.forEach(i => (byCat[i.category || 'Altro'] = byCat[i.category || 'Altro'] || []).push(i));
    const bases = st.rec.filter(r => r.id !== selfId);
    return `<option value="">— scegli —</option>
      ${bases.length ? `<optgroup label="Ricette / semilavorati">${bases.map(r => `<option value="r:${r.id}" ${sel === 'r:' + r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</optgroup>` : ''}
      ${Object.keys(byCat).sort().map(c => `<optgroup label="${esc(c)}">${byCat[c].map(i => `<option value="i:${i.id}" ${sel === 'i:' + i.id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</optgroup>`).join('')}`;
  }
  function itemRow(it, selfId) {
    const sel = it.ingredient_id ? 'i:' + it.ingredient_id : it.subrecipe_id ? 'r:' + it.subrecipe_id : '';
    return `<tr class="it"><td><select class="it-what">${itemOptions(sel, selfId)}</select></td>
      <td><input class="it-qty" type="number" step="0.01" value="${it.qty ?? ''}"></td>
      <td><select class="it-unit">${[['g', 'g'], ['ml', 'ml'], ['pz', 'pezzi'], ['porz', 'porzioni']].map(([v, l]) => `<option value="${v}" ${it.unit === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><input class="it-note" value="${esc(it.note || '')}" placeholder="es. tritato fine"></td>
      <td class="it-cost r muted"></td><td><button type="button" class="button-link rss-up" title="Su">↑</button><button type="button" class="button-link rss-rm" title="Rimuovi">✕</button></td></tr>`;
  }

  async function editRecipe(id) {
    const r = id ? await api('/recipes/' + id) : { name: '', course: 'primo', is_base: false, portions: 4, final_weight: 0, sale_price: 0, vat: num(st.settings.vat) || 10, description: '', method: '', storage: '', shelf_life: 0, extra_allergens: [], photo_url: '', visible: true, notes: '', items: [] };
    const m = modal(id ? r.name : 'Nuova ricetta', `
      <form class="rss-form" id="f">
        <div class="rss-split"><div>
          <div class="g4">
            <label class="s2">Nome<input name="name" required value="${esc(r.name)}"></label>
            <label>Portata<select name="course">${Object.entries(CO).map(([k, l]) => `<option value="${k}" ${r.course === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
            <label class="chk"><input type="checkbox" name="is_base" ${r.is_base ? 'checked' : ''}> Semilavorato / base</label>
            <label>Porzioni<input name="portions" type="number" step="0.01" value="${r.portions}"></label>
            <label>Peso finale cotto (g) <small>0 = somma ingredienti</small><input name="final_weight" type="number" step="1" value="${r.final_weight}"></label>
            <label>Prezzo di vendita (IVA incl.)<input name="sale_price" type="number" step="0.01" value="${r.sale_price}"></label>
            <label>IVA %<input name="vat" type="number" step="1" value="${r.vat}"></label>
          </div>
          <fieldset><legend>Ingredienti e semilavorati <small>(quantità nette, già pulite)</small></legend>
            <table class="rss-t items"><thead><tr><th>Ingrediente</th><th style="width:90px">Quantità</th><th style="width:90px">Unità</th><th>Nota</th><th class="r" style="width:80px">Costo</th><th style="width:44px"></th></tr></thead>
            <tbody id="items">${(r.items.length ? r.items : [{ unit: 'g' }]).map(it => itemRow(it, r.id)).join('')}</tbody></table>
            <button type="button" class="button" id="addItem">+ Aggiungi riga</button>
          </fieldset>
          <label class="blk">Procedimento<textarea name="method" rows="6">${esc(r.method)}</textarea></label>
          <div class="g4">
            <label class="s4">Descrizione per i clienti<textarea name="description" rows="2">${esc(r.description)}</textarea></label>
            <label class="s2">Conservazione<input name="storage" value="${esc(r.storage)}" placeholder="es. frigorifero 0–4 °C"></label>
            <label>Shelf life (giorni)<input name="shelf_life" type="number" value="${r.shelf_life}"></label>
            <label class="chk"><input type="checkbox" name="visible" ${r.visible ? 'checked' : ''}> Visibile ai clienti</label>
            <label class="s4">URL foto<input name="photo_url" value="${esc(r.photo_url)}" placeholder="https://… (dalla Libreria media)"></label>
          </div>
          <fieldset><legend>Allergeni aggiuntivi dichiarati a mano <small>(oltre a quelli calcolati dagli ingredienti)</small></legend>${alChecks('extra_allergens', r.extra_allergens)}</fieldset>
          <label class="blk">Note interne<textarea name="notes" rows="2">${esc(r.notes)}</textarea></label>
        </div>
        <aside class="rss-side" id="calc">${calcPanel(r.calc)}</aside></div>
        <div class="rss-foot">${id ? '<button type="button" class="button rss-danger" id="del">Elimina</button><button type="button" class="button" id="dup">Duplica</button>' : ''}<span class="sp"></span>
          ${id ? '<button type="button" class="button" id="pSheet">🖨 Scheda tecnica</button><button type="button" class="button" id="pLabel">🏷 Etichetta</button><button type="button" class="button" id="pScale">⚖️ Porziona</button>' : ''}
          <button type="button" class="button" data-close>Chiudi</button><button class="button button-primary">Salva e ricalcola</button></div>
      </form>`, true);
    const tb = $('#items', m);
    const ingCost = () => $$('tr.it', tb).forEach(tr => {
      const [t, v] = ($('.it-what', tr).value || ':').split(':'); const q = num($('.it-qty', tr).value), u = $('.it-unit', tr).value;
      let c = '';
      if (t === 'i') { const i = st.ing.find(x => x.id == v); if (i) { const g = u === 'pz' ? q * num(i.piece_weight) * num(i.yield_pct) / 100 : q; c = eur(g * num(i.cost_per_kg) / 1000); } }
      $('.it-cost', tr).textContent = c;
    });
    const bindRows = () => {
      $$('.rss-rm', tb).forEach(b => b.onclick = () => { b.closest('tr').remove(); });
      $$('.rss-up', tb).forEach(b => b.onclick = () => { const tr = b.closest('tr'); if (tr.previousElementSibling) tb.insertBefore(tr, tr.previousElementSibling); });
      $$('.it-what', tb).forEach(s => s.onchange = () => {
        const tr = s.closest('tr'); const t = s.value.split(':')[0];
        if (t === 'r') $('.it-unit', tr).value = 'porz';
        else if (t === 'i') { const i = st.ing.find(x => 'i:' + x.id === s.value); $('.it-unit', tr).value = i && i.unit === 'pz' ? 'pz' : i && i.unit === 'l' ? 'ml' : 'g'; }
        ingCost();
      });
    };
    bindRows(); ingCost(); tb.oninput = ingCost;
    $('#addItem', m).onclick = () => { tb.insertAdjacentHTML('beforeend', itemRow({ unit: 'g' }, r.id)); bindRows(); };
    $('#f', m).onsubmit = async e => {
      e.preventDefault();
      const d = formData($('#f', m));
      d.items = $$('tr.it', tb).map(tr => {
        const [t, v] = ($('.it-what', tr).value || ':').split(':');
        return { ingredient_id: t === 'i' ? +v : null, subrecipe_id: t === 'r' ? +v : null, qty: num($('.it-qty', tr).value), unit: $('.it-unit', tr).value, note: $('.it-note', tr).value };
      }).filter(x => x.ingredient_id || x.subrecipe_id);
      const saved = await api(id ? '/recipes/' + id : '/recipes', 'POST', d);
      toast('Ricetta salvata e ricalcolata');
      await load();
      editRecipe(saved.id);
    };
    if (id) {
      $('#del', m).onclick = async () => { if (confirm('Eliminare la ricetta?')) { await api('/recipes/' + id, 'DELETE'); closeModal(); refresh(); } };
      $('#dup', m).onclick = async () => { const c = await api('/recipes/' + id + '/duplicate', 'POST'); await load(); editRecipe(c.id); };
      $('#pSheet', m).onclick = () => printSheet(r);
      $('#pLabel', m).onclick = () => printLabel(r);
      $('#pScale', m).onclick = async () => {
        const p = num(prompt('Per quante porzioni vuoi preparare “' + r.name + '”?', r.portions));
        if (p > 0) printScale(await api(`/recipes/${id}/scale?portions=${p}`), r);
      };
    }
  }

  function nutriRows(c) {
    return `<tr><td>Energia</td><td class="r">${c.per100.kj} kJ / ${fmt(c.per100.kcal, 0)} kcal</td><td class="r">${c.per_portion.kj} kJ / ${fmt(c.per_portion.kcal, 0)} kcal</td></tr>` +
      Object.entries(NU).filter(([k]) => k !== 'kcal').map(([k, n]) => `<tr><td>${n[0].startsWith('di cui') ? '&nbsp;&nbsp;<i>' + esc(n[0]) + '</i>' : esc(n[0])}</td><td class="r">${fmt(c.per100[k])} g</td><td class="r">${fmt(c.per_portion[k])} g</td></tr>`).join('');
  }

  function calcPanel(c) {
    if (!c) return '<p class="muted">Salva la ricetta per calcolare food cost, allergeni e valori nutrizionali.</p>';
    return `<h3>Food cost</h3>
      <table class="rss-t">
        <tr><td>Costo totale ricetta</td><td class="r"><b>${eur(c.cost)}</b></td></tr>
        <tr><td>Costo per porzione</td><td class="r"><b>${eur(c.cost_portion)}</b></td></tr>
        <tr><td>Prezzo netto IVA</td><td class="r">${c.sale_net ? eur(c.sale_net) : '—'}</td></tr>
        <tr><td>Food cost</td><td class="r">${c.food_cost_pct == null ? '—' : `<span class="rss-b ${fcClass(c.food_cost_pct)}">${fmt(c.food_cost_pct)}%</span>`}</td></tr>
        <tr><td>Margine per porzione</td><td class="r">${c.margin_portion == null ? '—' : eur(c.margin_portion)}</td></tr>
        <tr><td>Prezzo consigliato (FC ${fmt(st.settings.target_fc)}%)</td><td class="r">${eur(c.suggested_price)}</td></tr>
      </table>
      ${c.missing_price.length ? `<p class="rss-warn">Prezzo mancante per: ${esc(c.missing_price.join(', '))}</p>` : ''}
      <h3>Pesi</h3><p>Crudo ${fmt(c.raw_weight, 0)} g · finale ${fmt(c.final_weight, 0)} g${c.weight_loss_pct ? ` (calo ${fmt(c.weight_loss_pct)}%)` : ''}<br>Porzione: <b>${fmt(c.portion_weight, 0)} g</b></p>
      <h3>Allergeni</h3><div>${c.allergens.length ? badges(c.allergens) : '<span class="rss-b ok">nessuno dei 14</span>'}</div>
      ${c.traces.length ? `<p class="muted">Può contenere tracce: ${esc(alNames(c.traces).join(', '))}</p>` : ''}
      <p>${c.vegan ? '<span class="rss-b ok">vegano</span>' : c.vegetarian ? '<span class="rss-b ok">vegetariano</span>' : ''}</p>
      <h3>Valori nutrizionali</h3>
      <table class="rss-t sm"><tr><th></th><th class="r">100 g</th><th class="r">porzione</th></tr>${nutriRows(c)}</table>
      <h3>Ingredienti (etichetta)</h3><p class="sm">${esc(c.label_ingredients)}</p>`;
  }

  function linesTable(lines, showGross) {
    return `<table><tr><th>Ingrediente</th><th class="r">Quantità</th><th class="r">Netto (g)</th>${showGross ? '<th class="r">Lordo (g)</th>' : ''}<th class="r">Costo</th><th>Allergeni</th><th>Note</th></tr>
      ${lines.map(l => `<tr><td>${l.type === 'subrecipe' ? '<i>' + esc(l.name) + '</i> (semilavorato)' : esc(l.name)}</td><td class="r">${fmt(l.qty, 2)} ${l.unit}</td><td class="r">${fmt(l.grams, 1)}</td>${showGross ? `<td class="r">${fmt(l.gross_grams, 1)}</td>` : ''}<td class="r">${eur(l.cost)}</td><td>${esc(alNames(l.allergens).join(', '))}</td><td>${esc(l.note || '')}</td></tr>`).join('')}</table>`;
  }

  function printSheet(r) {
    const c = r.calc;
    printDoc('Scheda tecnica — ' + r.name, `${head()}<h1>Scheda tecnica: ${esc(r.name)}</h1>
      <div class="muted">${esc(CO[r.course] || '')} · ${fmt(r.portions)} porzioni da ${fmt(c.portion_weight, 0)} g · peso finale ${fmt(c.final_weight, 0)} g</div>
      ${r.photo_url ? `<img src="${esc(r.photo_url)}" style="max-width:220px;float:right;margin:8px 0 8px 12px">` : ''}
      <h2>Ingredienti</h2>${linesTable(c.lines, true)}
      <h2>Procedimento</h2><div>${esc(r.method).replace(/\n/g, '<br>') || '<span class="muted">—</span>'}</div>
      <div class="grid"><div><h2>Food cost</h2><table>
        <tr><td>Costo ricetta</td><td class="r">${eur(c.cost)}</td></tr><tr><td>Costo porzione</td><td class="r">${eur(c.cost_portion)}</td></tr>
        <tr><td>Prezzo vendita</td><td class="r">${r.sale_price ? eur(r.sale_price) : '—'}</td></tr><tr><td>Food cost</td><td class="r">${c.food_cost_pct == null ? '—' : fmt(c.food_cost_pct) + '%'}</td></tr></table>
        <h2>Allergeni</h2><p><b>${esc(alNames(c.allergens).join(', ') || 'Nessuno dei 14 allergeni')}</b>${c.traces.length ? '<br>Può contenere tracce di: ' + esc(alNames(c.traces).join(', ')) : ''}</p>
        <h2>Conservazione</h2><p>${esc(r.storage || '—')}${r.shelf_life ? ' · shelf life ' + r.shelf_life + ' giorni' : ''}</p></div>
        <div><h2>Valori nutrizionali</h2><table><tr><th></th><th class="r">100 g</th><th class="r">porzione</th></tr>${nutriRows(c)}</table></div></div>
      <h2>Elenco ingredienti per etichetta</h2><p>${esc(c.label_ingredients)}</p>`);
  }

  function printLabel(r) {
    const c = r.calc, n = num(prompt('Quante etichette stampare?', '4')) || 1;
    const today = new Date(), exp = new Date(today.getTime() + (r.shelf_life || 0) * 864e5);
    const d = x => x.toLocaleDateString('it-IT');
    const one = `<div class="label"><h3>${esc(r.name)}</h3>
      <div><b>Ingredienti:</b> ${esc(c.label_ingredients)}</div>
      ${c.traces.length ? `<div>Può contenere tracce di ${esc(alNames(c.traces).join(', ').toLowerCase())}.</div>` : ''}
      <table><tr><th>Valori medi per 100 g</th><th></th></tr><tr><td>Energia</td><td>${c.per100.kj} kJ / ${fmt(c.per100.kcal, 0)} kcal</td></tr>
      ${Object.entries(NU).filter(([k]) => k !== 'kcal').map(([k, x]) => `<tr><td>${esc(x[0])}</td><td>${fmt(c.per100[k])} g</td></tr>`).join('')}</table>
      <div>Peso netto: ${fmt(c.portion_weight, 0)} g · Prodotto il ${d(today)}${r.shelf_life ? ` · <b>Da consumarsi entro il ${d(exp)}</b>` : ''}</div>
      <div>${esc(r.storage || st.settings.label_note || '')}</div><div class="muted">${esc(st.settings.business || '')} ${esc(st.settings.address || '')}</div></div>`;
    printDoc('Etichette — ' + r.name, one.repeat(Math.min(60, n)));
  }

  function printScale(s, r) {
    printDoc('Produzione — ' + r.name, `${head()}<h1>Ordine di produzione: ${esc(r.name)}</h1>
      <div class="muted">${fmt(s.portions)} porzioni (ricetta base ${fmt(r.portions)}, fattore ×${fmt(s.factor, 3)}) · peso finale atteso ${fmt(s.final_weight, 0)} g · costo ${eur(s.cost)}</div>
      <h2>Quantità</h2>${linesTable(s.lines, true)}<h2>Procedimento</h2><div>${esc(r.method).replace(/\n/g, '<br>')}</div>`);
  }

  /* ---------------------------------------------------------------- menu */
  function vMenu(el) {
    el.innerHTML = `<div class="rss-bar"><span class="sp"></span><button class="button button-primary" id="add">+ Nuovo menu</button></div>
      <div class="rss-grid">${st.men.map(m => `<div class="rss-card"><div class="rss-card-head"><h3>${esc(m.name)}</h3><span>${m.price ? eur(m.price) : ''}</span></div>
        <p class="muted">${esc(m.description)}</p>
        <p>${m.recipes.length} piatti · costo ${eur(m.cost)} a persona · FC ${m.food_cost_pct == null ? '—' : `<span class="rss-b ${fcClass(m.food_cost_pct)}">${fmt(m.food_cost_pct)}%</span>`} · ${fmt(m.kcal, 0)} kcal</p>
        <div>${badges(m.allergens)}</div>
        <p class="muted">Shortcode: <code>[ricettario_menu id="${m.id}"]</code>${m.visible ? '' : ' · <b>nascosto</b>'}</p>
        <div class="rss-actions"><button class="button" data-ed="${m.id}">Modifica</button><button class="button" data-mx="${m.id}">🖨 Menu tecnico</button><button class="button" data-sp="${m.id}">🛒 Lista spesa</button></div></div>`).join('') || '<p class="muted">Nessun menu.</p>'}</div>`;
    $('#add').onclick = () => editMenu();
    $$('[data-ed]', el).forEach(b => b.onclick = () => editMenu(st.men.find(m => m.id == b.dataset.ed)));
    $$('[data-mx]', el).forEach(b => b.onclick = async () => { const x = await api(`/menus/${b.dataset.mx}/matrix`); printMatrix('Menu tecnico — ' + x.menu.name, x.rows, x.menu); });
    $$('[data-sp]', el).forEach(b => b.onclick = async () => {
      const m = st.men.find(x => x.id == b.dataset.sp);
      const cov = num(prompt('Numero di coperti per “' + m.name + '”?', '20'));
      if (cov > 0) printShopping(await api('/shopping', 'POST', { menu_id: m.id, covers: cov }), `${m.name} — ${cov} coperti`);
    });
  }

  function editMenu(mn) {
    const isNew = !mn;
    mn = mn || { name: '', description: '', price: 0, child_price: 0, visible: true, sort: 0, recipes: [] };
    const dishes = st.rec.filter(r => !r.is_base);
    const m = modal(isNew ? 'Nuovo menu' : mn.name, `
      <form class="rss-form" id="f"><div class="g4">
        <label class="s2">Nome<input name="name" required value="${esc(mn.name)}"></label>
        <label>Prezzo a persona<input name="price" type="number" step="0.5" value="${mn.price}"></label>
        <label>Prezzo bambini<input name="child_price" type="number" step="0.5" value="${mn.child_price}"></label>
        <label class="s4">Descrizione<textarea name="description" rows="2">${esc(mn.description)}</textarea></label>
        <label class="chk"><input type="checkbox" name="visible" ${mn.visible ? 'checked' : ''}> Visibile ai clienti</label>
        <label>Ordine<input name="sort" type="number" value="${mn.sort}"></label></div>
        <fieldset><legend>Piatti</legend><div class="rss-picker">${Object.entries(CO).map(([k, l]) => {
          const ds = dishes.filter(d => d.course === k); if (!ds.length) return '';
          return `<h4>${esc(l)}</h4>${ds.map(d => `<label><input type="checkbox" name="recipes" value="${d.id}" ${mn.recipes.includes(d.id) ? 'checked' : ''}> ${esc(d.name)} <span class="muted">${eur(d.cost_portion)}</span> ${badges(d.allergens)}</label>`).join('')}`;
        }).join('') || '<p class="muted">Crea prima qualche ricetta.</p>'}</div></fieldset>
        <p id="sum" class="rss-calc"></p>
        <div class="rss-foot">${isNew ? '' : '<button type="button" class="button rss-danger" id="del">Elimina</button>'}<span class="sp"></span><button type="button" class="button" data-close>Annulla</button><button class="button button-primary">Salva</button></div></form>`, true);
    const f = $('#f', m);
    const sum = () => {
      const d = formData(f); const ids = (d.recipes || []).map(Number); const sel = dishes.filter(x => ids.includes(x.id));
      const cost = sel.reduce((a, x) => a + num(x.cost_portion), 0); const net = num(d.price) / (1 + num(st.settings.vat) / 100);
      const al = [...new Set(sel.flatMap(x => x.allergens))];
      $('#sum', m).innerHTML = `${sel.length} piatti · costo ${eur(cost)} a persona${net > 0 ? ` · food cost <b>${fmt(cost / net * 100)}%</b>` : ''} · allergeni: ${esc(alNames(al).join(', ') || 'nessuno')}`;
    };
    f.onchange = sum; f.oninput = sum; sum();
    f.onsubmit = async e => {
      e.preventDefault(); const d = formData(f); d.recipes = (d.recipes || []).map(Number);
      // mantiene l'ordine esistente e accoda i nuovi
      d.recipes = [...mn.recipes.filter(x => d.recipes.includes(x)), ...d.recipes.filter(x => !mn.recipes.includes(x))];
      await api(isNew ? '/menus' : '/menus/' + mn.id, 'POST', d); closeModal(); toast('Menu salvato'); refresh();
    };
    $('#del', m)?.addEventListener('click', async () => { if (confirm('Eliminare il menu?')) { await api('/menus/' + mn.id, 'DELETE'); closeModal(); refresh(); } });
  }

  function printMatrix(title, rows, menu) {
    const keys = Object.keys(AL);
    printDoc(title, `${head()}<h1>${esc(title)}</h1>${menu && menu.description ? `<p>${esc(menu.description)}</p>` : ''}
      <h2>Tabella allergeni</h2><table><tr><th>Piatto</th>${keys.map(k => `<th class="c"><span class="vert">${esc(AL[k])}</span></th>`).join('')}</tr>
      ${rows.map(r => `<tr><td>${esc(r.name)}</td>${keys.map(k => `<td class="c">${r.allergens.includes(k) ? '●' : r.traces.includes(k) ? '○' : ''}</td>`).join('')}</tr>`).join('')}</table>
      <p class="muted">● contiene · ○ può contenere tracce</p>
      <h2>Libro ingredienti</h2><table><tr><th style="width:28%">Piatto</th><th>Ingredienti (allergeni in MAIUSCOLO)</th></tr>
      ${rows.map(r => `<tr><td><b>${esc(r.name)}</b>${r.vegan ? '<br><i>vegano</i>' : r.vegetarian ? '<br><i>vegetariano</i>' : ''}</td><td>${esc(r.ingredients)}</td></tr>`).join('')}</table>
      <p class="muted">Informazioni sugli allergeni ai sensi del Reg. UE 1169/2011, Allegato II.</p>`);
  }

  function printShopping(list, title) {
    const tot = list.reduce((a, x) => a + x.cost, 0);
    printDoc('Lista della spesa — ' + title, `${head()}<h1>Lista della spesa: ${esc(title)}</h1>
      <table><tr><th>Categoria</th><th>Ingrediente</th><th>Fornitore</th><th class="r">Netto</th><th class="r">Da acquistare (lordo)</th><th class="r">Costo</th></tr>
      ${list.map(x => `<tr><td>${esc(x.category)}</td><td>${esc(x.name)}</td><td>${esc(x.supplier)}</td><td class="r">${fmt(x.net_grams / 1000, 3)} kg</td><td class="r"><b>${fmt(x.purchase_qty, 3)} ${x.purchase_unit}</b></td><td class="r">${eur(x.cost)}</td></tr>`).join('')}
      <tr><th colspan="5" class="r">Totale</th><th class="r">${eur(tot)}</th></tr></table>`);
  }

  /* ---------------------------------------------------------------- allergeni */
  async function vAllergeni(el) {
    el.innerHTML = '<p>Calcolo…</p>';
    const { rows } = await api('/matrix');
    const keys = Object.keys(AL);
    el.innerHTML = `<div class="rss-bar"><span class="muted">Allergeni calcolati automaticamente dagli ingredienti di ogni piatto (anche dai semilavorati).</span><span class="sp"></span><button class="button" id="pr">🖨 Stampa libro allergeni</button></div>
      <div class="rss-scroll"><table class="rss-t matrix"><thead><tr><th>Piatto</th>${keys.map(k => `<th><span class="vert">${esc(AL[k])}</span></th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr><td><a href="#" data-open="${r.id}">${esc(r.name)}</a></td>${keys.map(k => `<td class="c">${r.allergens.includes(k) ? '<b class="dot">●</b>' : r.traces.includes(k) ? '○' : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    $('#pr').onclick = () => printMatrix('Libro allergeni e ingredienti', rows);
    $$('[data-open]', el).forEach(a => a.onclick = e => { e.preventDefault(); editRecipe(+a.dataset.open); });
  }

  /* ---------------------------------------------------------------- impostazioni */
  function vImpostazioni(el) {
    const s = st.settings;
    const exp = C.api + '/export/agenda';
    el.innerHTML = `<div class="rss-cols"><div class="rss-card"><h3>Dati dell'attività</h3><form class="rss-form" id="f"><div class="g4">
        <label class="s4">Nome<input name="business" value="${esc(s.business)}"></label>
        <label class="s4">Indirizzo / sede di produzione<input name="address" value="${esc(s.address)}"></label>
        <label>IVA predefinita %<input name="vat" type="number" value="${s.vat}"></label>
        <label>Food cost obiettivo %<input name="target_fc" type="number" value="${s.target_fc}"></label>
        <label>Valuta<input name="currency" value="${esc(s.currency)}"></label>
        <label class="s4">Nota di conservazione predefinita sulle etichette<input name="label_note" value="${esc(s.label_note)}"></label>
      </div>${C.isAdmin ? '<div class="rss-foot"><span class="sp"></span><button class="button button-primary">Salva</button></div>' : '<p class="muted">Solo un amministratore può modificare queste impostazioni.</p>'}</form></div>
      <div class="rss-card"><h3>Collegamento con l'Agenda (web app)</h3>
        <p>Nell'Agenda apri <b>Impostazioni → Ricettario WordPress</b> e inserisci:</p>
        <table class="rss-t"><tr><td>Indirizzo del sito</td><td><code>${esc(C.site)}</code></td></tr>
        ${C.isAdmin ? `<tr><td>Chiave API</td><td><code id="key">${esc(s.api_key || '')}</code> <button class="button-link" id="regen">rigenera</button></td></tr>` : ''}</table>
        <p class="muted">L'Agenda legge piatti (con allergeni calcolati, tag vegetariano/vegano, costo e food cost) e menu da <code>${esc(exp)}</code>. La chiave dà accesso completo all'API: non pubblicarla nel sito.</p>
        <h3>Backup</h3><div class="rss-actions"><button class="button" id="bk">⬇ Esporta backup JSON</button>${C.isAdmin ? '<label class="button">⬆ Ripristina backup<input type="file" id="rs" accept="application/json" hidden></label>' : ''}</div>
      </div></div>`;
    if (C.isAdmin) {
      $('#f').onsubmit = async e => { e.preventDefault(); st.settings = await api('/settings', 'POST', formData($('#f'))); toast('Impostazioni salvate'); };
      $('#regen').onclick = async () => { if (confirm('Rigenerare la chiave? Dovrai aggiornarla nell\'Agenda.')) { st.settings = await api('/settings', 'POST', { regenerate_key: 1 }); vImpostazioni(el); } };
      $('#rs').onchange = async e => {
        const file = e.target.files[0]; if (!file) return;
        if (!confirm('Il ripristino SOSTITUISCE tutti gli ingredienti, ricette e menu attuali. Continuare?')) return;
        const r = await api('/backup', 'POST', JSON.parse(await file.text()));
        toast(`Ripristinati ${r.ingredients} ingredienti, ${r.recipes} ricette, ${r.menus} menu`); refresh();
      };
    }
    $('#bk').onclick = async () => {
      const b = await api('/backup');
      download(`ricettario-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b, null, 1), 'application/json');
    };
  }

  /* ---------------------------------------------------------------- export */
  function download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  }
  function downloadCsv(name, rows) {
    download(name, '\ufeff' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n'), 'text/csv');
  }

  const VIEWS = { dashboard: vDashboard, ingredienti: vIngredienti, ricette: vRicette, menu: vMenu, allergeni: vAllergeni, impostazioni: vImpostazioni };
  refresh().catch(e => { root.innerHTML = '<div class="notice notice-error"><p>Impossibile caricare il ricettario: ' + esc(e.message) + '</p></div>'; });
})();
