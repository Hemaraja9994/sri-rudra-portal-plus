// "Record tests & items" on the portal's Collections page (added by the portal-plus Worker).
//
// Staff tick the tests and items a patient paid for (or tap a combination such as
// "PTA & Impedance"), type each amount, and save. Each ticked test or item is saved as its own
// collection entry through the portal's own API (POST /api/collections, the same call the portal's
// "Record collection" form makes), so the portal checks sign-in and permissions as usual and
// per-test totals in reports stay correct. The categories and combinations come from
// worker/categories.js (window.__srrPicker). Amounts are filled from the clinic's price list
// (/clinical/api/prices, one list for every centre, set on /clinical/prices); without a price the
// last amount used on this device is offered. Staff can always change an amount.
(() => {
  const cfg = window.__srrPicker;
  if (!cfg || !cfg.groups) return;

  const METHODS = [['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card'], ['bank', 'Bank']];
  const LABEL = Object.fromEntries(cfg.groups.flatMap((g) => g.items));
  const AMOUNTS_KEY = 'srr-collection-amounts';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rupees = (n) => `\u20B9${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // Last amount used for each test or item, remembered on this device only (a convenience).
  const loadAmounts = () => { try { return JSON.parse(localStorage.getItem(AMOUNTS_KEY) || '{}') || {}; } catch { return {}; } };
  const saveAmounts = (a) => { try { localStorage.setItem(AMOUNTS_KEY, JSON.stringify(a)); } catch {} };

  const onCollections = () => /^\/collections\/?$/.test(location.pathname);

  function findRecordButton() {
    return [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Record collection' && !b.closest('[data-srr-pick]'));
  }

  function addButton() {
    if (!onCollections()) return;
    const native = findRecordButton();
    if (!native || native.parentNode.querySelector('[data-srr-pick-open]')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'srr-btn srr-pick-open';
    btn.dataset.srrPickOpen = '';
    btn.textContent = 'Record tests & items';
    btn.addEventListener('click', openPanel);
    native.after(btn);
  }

  // ---------- the panel ----------
  let session = null;

  async function getSession() {
    if (session) return session;
    const r = await fetch('/api/session', { credentials: 'include', headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('Please sign in again.');
    session = await r.json();
    return session;
  }

  function openPanel() {
    if (document.querySelector('[data-srr-pick]')) return;
    const remembered = loadAmounts();
    const state = { picked: new Map(), combo: '' }; // id -> amount (string, rupees)

    const wrap = document.createElement('div');
    wrap.className = 'srr-pick';
    wrap.dataset.srrPick = '';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'srr-pick-title');
    wrap.innerHTML = `
      <div class="srr-pick__scrim" data-close></div>
      <form class="srr-pick__card" novalidate>
        <header class="srr-pick__head">
          <div>
            <h2 id="srr-pick-title">Record tests &amp; items</h2>
            <p>Tick what the patient paid for. Each one is saved as its own entry with its own amount. <a class="srr-pick__prices" href="/clinical/prices" hidden>Set prices</a></p>
          </div>
          <button type="button" class="srr-pick__x" data-close aria-label="Close">\u00D7</button>
        </header>
        <div class="srr-pick__body">
          <section>
            <h3>Combinations</h3>
            <div class="srr-pick__combos">${cfg.combos.map((c, i) => `<button type="button" class="srr-chip" data-combo="${i}">${esc(c.name)}</button>`).join('')}</div>
          </section>
          ${cfg.groups.map((g) => `
            <section>
              <h3>${esc(g.title)}</h3>
              <div class="srr-pick__list">${g.items.map(([id, label]) => `
                <div class="srr-pick__row" data-row="${esc(id)}">
                  <label><input type="checkbox" value="${esc(id)}"> <span>${esc(label)}</span></label>
                  <span class="srr-pick__amt"><span aria-hidden="true">\u20B9</span><input type="number" inputmode="decimal" min="0" step="0.01" placeholder="Amount" aria-label="Amount for ${esc(label)} in rupees" disabled></span>
                </div>`).join('')}
              </div>
            </section>`).join('')}
          <section class="srr-pick__details">
            <h3>Details (same for every entry)</h3>
            <div class="srr-pick__grid">
              <label>Date<input type="date" name="date" required></label>
              <label>Clinic<select name="clinic" required><option value="">Loading\u2026</option></select></label>
              <label>Received as<select name="method">${METHODS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
              <label>Reference<input name="reference" placeholder="UPI reference, receipt number\u2026"></label>
              <label class="srr-pick__wide">Notes<input name="notes" placeholder="Patient name, package\u2026"></label>
            </div>
          </section>
        </div>
        <footer class="srr-pick__foot">
          <p class="srr-pick__msg" role="status" aria-live="polite"></p>
          <div class="srr-pick__sum"><span>Total</span><b data-total>\u20B90</b></div>
          <button type="button" class="srr-btn srr-btn--ghost" data-close>Cancel</button>
          <button type="submit" class="srr-btn srr-btn--solid" data-save disabled>Record</button>
        </footer>
      </form>`;
    document.body.appendChild(wrap);
    document.documentElement.classList.add('srr-pick-lock');

    const form = wrap.querySelector('form');
    const msg = wrap.querySelector('.srr-pick__msg');
    const saveBtn = wrap.querySelector('[data-save]');
    const totalEl = wrap.querySelector('[data-total]');
    form.date.value = today();

    const close = () => {
      wrap.remove();
      document.documentElement.classList.remove('srr-pick-lock');
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => { if (e.key === 'Escape' && !wrap.dataset.busy) close(); };
    document.addEventListener('keydown', onKey);
    wrap.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => { if (!wrap.dataset.busy) close(); }));

    const rowOf = (id) => wrap.querySelector(`[data-row="${CSS.escape(id)}"]`);

    // The clinic's price list (rupees text by id). Filled in when it arrives.
    let prices = {};
    const suggested = (id) => (prices[id] != null ? prices[id] : remembered[id]);
    fetch('/clinical/api/prices', { credentials: 'include', headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || !d.prices) return;
        prices = Object.fromEntries(Object.entries(d.prices).filter(([, p]) => Number.isInteger(p)).map(([id, p]) => [id, String(p / 100)]));
        for (const id of state.picked.keys()) {
          const amt = rowOf(id).querySelector('input[type=number]');
          if (!amt.value && prices[id] != null) amt.value = prices[id];
        }
        refresh();
      })
      .catch(() => {});

    function setPicked(id, on) {
      const row = rowOf(id);
      if (!row) return;
      const box = row.querySelector('input[type=checkbox]');
      const amt = row.querySelector('input[type=number]');
      box.checked = on;
      amt.disabled = !on;
      row.classList.toggle('is-on', on);
      if (on) {
        if (!amt.value && suggested(id) != null) amt.value = suggested(id);
        state.picked.set(id, amt.value);
      } else {
        state.picked.delete(id);
      }
    }

    function refresh() {
      let total = 0;
      let missing = 0;
      for (const id of state.picked.keys()) {
        const v = rowOf(id).querySelector('input[type=number]').value;
        state.picked.set(id, v);
        const n = Number(v);
        if (v === '' || !(n > 0)) missing += 1;
        else total += n;
      }
      totalEl.textContent = rupees(total);
      const n = state.picked.size;
      saveBtn.disabled = n === 0 || missing > 0;
      saveBtn.textContent = n ? `Record ${n} ${n === 1 ? 'entry' : 'entries'} \u00B7 ${rupees(total)}` : 'Record';
      if (!wrap.dataset.busy) msg.textContent = n && missing ? `Type an amount for ${missing === 1 ? 'the ticked line' : `all ${missing} ticked lines`}.` : '';
      wrap.querySelectorAll('[data-combo]').forEach((b) => {
        const c = cfg.combos[Number(b.dataset.combo)];
        const exact = c.ids.length === [...state.picked.keys()].filter((id) => cfg.combos.some((x) => x.ids.includes(id))).length && c.ids.every((id) => state.picked.has(id));
        b.classList.toggle('is-on', exact);
        b.setAttribute('aria-pressed', exact ? 'true' : 'false');
      });
    }

    // A combination ticks exactly its tests (other tests are unticked; items stay as they are).
    const comboTests = new Set(cfg.combos.flatMap((c) => c.ids));
    wrap.querySelectorAll('[data-combo]').forEach((b) => b.addEventListener('click', () => {
      const c = cfg.combos[Number(b.dataset.combo)];
      for (const id of comboTests) setPicked(id, c.ids.includes(id));
      if (!form.notes.value || form.notes.value === state.combo) form.notes.value = c.name;
      state.combo = c.name;
      refresh();
      const first = c.ids.map((id) => rowOf(id).querySelector('input[type=number]')).find((i) => !i.value);
      if (first) first.focus();
    }));

    wrap.querySelectorAll('input[type=checkbox]').forEach((box) => box.addEventListener('change', () => {
      setPicked(box.value, box.checked);
      refresh();
      if (box.checked) rowOf(box.value).querySelector('input[type=number]').focus();
    }));
    wrap.querySelectorAll('input[type=number]').forEach((i) => i.addEventListener('input', refresh));

    getSession().then((s) => {
      if (s.user && s.user.canManageUsers) wrap.querySelector('.srr-pick__prices').hidden = false;
      const clinics = s.clinics || [];
      form.clinic.innerHTML = (clinics.length === 1 ? '' : '<option value="">Choose clinic</option>')
        + clinics.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    }).catch((e) => { msg.textContent = e.message; });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (saveBtn.disabled || wrap.dataset.busy) return;
      if (!form.date.value) { msg.textContent = 'Choose the date.'; form.date.focus(); return; }
      if (!form.clinic.value) { msg.textContent = 'Choose the clinic.'; form.clinic.focus(); return; }

      const base = {
        collection_date: form.date.value,
        clinic_id: Number(form.clinic.value),
        method: form.method.value,
        reference: form.reference.value.trim(),
        notes: form.notes.value.trim(),
      };
      const lines = [...state.picked.entries()].map(([id, v]) => ({ id, paise: Math.round(Number(v) * 100), rupees: v }));
      wrap.dataset.busy = '1';
      saveBtn.disabled = true;
      const saved = [];
      try {
        for (const line of lines) {
          msg.textContent = `Saving ${saved.length + 1} of ${lines.length}: ${LABEL[line.id]}\u2026`;
          const r = await fetch('/api/collections', {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ ...base, category: line.id, amount_paise: line.paise }),
          });
          const data = await r.json().catch(() => null);
          if (!r.ok) throw new Error((data && (data.error || data.message)) || `The portal refused it (error ${r.status}).`);
          saved.push(line);
          remembered[line.id] = line.rupees;
        }
        saveAmounts(remembered);
        msg.textContent = `Saved ${saved.length} ${saved.length === 1 ? 'entry' : 'entries'}. Refreshing the list\u2026`;
        setTimeout(() => location.reload(), 700);
      } catch (err) {
        saveAmounts(remembered);
        // Untick what was saved so a retry doesn't record it twice.
        for (const line of saved) setPicked(line.id, false);
        delete wrap.dataset.busy;
        refresh();
        const done = saved.length ? `Saved: ${saved.map((l) => LABEL[l.id]).join(', ')} (unticked). ` : '';
        msg.textContent = `${done}Not saved: ${err.message}`;
        msg.classList.add('is-error');
      }
    });

    refresh();
    wrap.querySelector('[data-combo]').focus();
  }

  function start() {
    addButton();
    new MutationObserver(addButton).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
