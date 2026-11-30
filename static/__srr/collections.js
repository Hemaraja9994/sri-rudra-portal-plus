// Tick list for the portal's Collections page (added by the portal-plus Worker).
//
// "Record collection" (the portal's own button) and the orange "Tick tests & items" button both open
// this panel. Staff tick the tests and items (or tap a combination such as "PTA & Impedance"), mark
// each line Done (paid) or Recommended, check the amount and save. Each Done line is saved as its
// own collection entry through the portal's own API (POST /api/collections, the same call the
// portal's form makes), so the portal checks sign-in and permissions as usual and per-test totals in
// reports stay correct. Recommended lines are not money: they are only printed on the referral slip.
// The portal's original single-entry form stays one click away ("Single entry form").
//
// The categories and combinations come from worker/categories.js (window.__srrPicker). Amounts are
// filled from the clinic's price list (/clinical/api/prices, one list for every centre, edited on
// /clinical/prices); without a price the last amount used on this device is offered.
(() => {
  const cfg = window.__srrPicker;
  if (!cfg || !cfg.groups) return;

  const METHODS = [['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card'], ['bank', 'Bank']];
  const LABEL = Object.fromEntries(cfg.groups.flatMap((g) => g.items));
  const SLIP_ALL = new Set(['Hearing tests', 'Speech']); // groups printed in full, like the paper slip
  const HA_IDS = new Set((cfg.groups.find((g) => g.title === 'Hearing aids') || { items: [] }).items.map(([id]) => id));
  const AMOUNTS_KEY = 'srr-collection-amounts';
  const CLINIC = {
    name: 'Sri Rudra Speech & Hearing Clinic',
    services: 'Audiology · Hearing Aids · Speech-Language Pathology · Voice Therapy',
    phone: '+91 70320 54275',
    web: 'www.srirudraspeechandhearing.com',
    hours: 'Mon–Sat 10 AM–9 PM',
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const dmy = (iso) => (iso ? iso.split('-').reverse().join('-') : '');

  // Last amount used for each test or item, remembered on this device only (a convenience).
  const loadAmounts = () => { try { return JSON.parse(localStorage.getItem(AMOUNTS_KEY) || '{}') || {}; } catch { return {}; } };
  const saveAmounts = (a) => { try { localStorage.setItem(AMOUNTS_KEY, JSON.stringify(a)); } catch {} };

  const onCollections = () => /^\/collections\/?$/.test(location.pathname);
  // The portal's button reads "+ Record collection".
  const isNativeRecord = (b) => b && b.textContent.replace(/^[\s+]+/, '').trim() === 'Record collection' && !b.closest('[data-srr-pick]') && !b.closest('[data-srr-pick-bar]');
  let bypass = false; // true for one click: let the portal's own form open

  function findRecordButton() {
    return [...document.querySelectorAll('button')].find(isNativeRecord);
  }

  // The portal's "Record collection" button opens the tick list instead of its single-entry form.
  document.addEventListener('click', (e) => {
    if (!onCollections() || bypass) return;
    const btn = e.target.closest && e.target.closest('button');
    if (!isNativeRecord(btn)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openPanel();
  }, true);

  function openNativeForm() {
    const native = findRecordButton();
    if (!native) return;
    bypass = true;
    try { native.click(); } finally { setTimeout(() => { bypass = false; }, 0); }
  }

  // Next to "Record collection": the orange tick-list button and the price list.
  function addButtons() {
    if (!onCollections()) return;
    const native = findRecordButton();
    if (!native || native.parentNode.querySelector('[data-srr-pick-bar]')) return;
    const bar = document.createElement('span');
    bar.className = 'srr-pick-bar';
    bar.dataset.srrPickBar = '';
    bar.innerHTML = '<button type="button" class="srr-btn srr-btn--solid srr-pick-open">✓ Tick tests &amp; items</button>'
      + '<a class="srr-btn srr-btn--ghost" href="/clinical/prices">Price list</a>';
    bar.querySelector('button').addEventListener('click', openPanel);
    native.after(bar);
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
    const state = { picked: new Map(), combo: '' }; // id -> 'done' | 'recommended'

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
            <h2 id="srr-pick-title">Record collection</h2>
            <p>Tick the tests and items (as many as needed). <b>Done</b> lines are saved as collections, one entry each with its own amount, and go on the bill; <b>Recommended</b> lines only go on the referral slip. <a class="srr-pick__prices" href="/clinical/prices">Price list &amp; bill details</a></p>
          </div>
          <button type="button" class="srr-pick__x" data-close aria-label="Close">×</button>
        </header>
        <div class="srr-pick__body">
          <section class="srr-pick__details">
            <div class="srr-pick__grid">
              <label>Patient name<input name="patient" autocomplete="off" placeholder="Client's name"></label>
              <label>Referred by Dr.<input name="referred" autocomplete="off" placeholder="Referring doctor"></label>
              <label>Date<input type="date" name="date" required></label>
              <label>Clinic<select name="clinic" required><option value="">Loading\u2026</option></select></label>
            </div>
          </section>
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
                  <span class="srr-pick__opts">
                    <span class="srr-seg" role="group" aria-label="${esc(label)}: done or recommended">
                      <button type="button" data-status="done" aria-pressed="true" class="is-on">Done</button><button type="button" data-status="recommended" aria-pressed="false">Recommended</button>
                    </span>
                    <span class="srr-pick__amt"><span aria-hidden="true">₹</span><input type="number" inputmode="decimal" min="0" step="0.01" placeholder="Amount" aria-label="Amount for ${esc(label)} in rupees"></span>
                  </span>
                </div>`).join('')}
              </div>
            </section>`).join('')}
          <section class="srr-pick__details">
            <h3>Payment (same for every entry)</h3>
            <div class="srr-pick__grid">
              <label>Received as<select name="method">${METHODS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
              <label>Reference<input name="reference" placeholder="UPI reference, receipt number\u2026"></label>
              <label class="srr-pick__wide">Notes<input name="notes" placeholder="Package, ear, anything else\u2026"></label>
            </div>
            <p class="srr-pick__alt"><button type="button" class="srr-linkbtn" data-native>Single entry form</button> (the portal's original form, for one amount without the tick list)</p>
          </section>
        </div>
        <footer class="srr-pick__foot">
          <p class="srr-pick__msg" role="status" aria-live="polite"></p>
          <div class="srr-pick__sum"><span>Total (done)</span><b data-total>₹0</b></div>
          <button type="button" class="srr-btn srr-btn--ghost" data-close>Cancel</button>
          <button type="button" class="srr-btn srr-btn--ghost" data-print disabled>Print slip</button>
          <button type="submit" class="srr-btn srr-btn--ghost" data-save disabled>Record</button>
          <button type="button" class="srr-btn srr-btn--solid" data-save-print disabled>Record &amp; make bill</button>
        </footer>
      </form>`;
    document.body.appendChild(wrap);
    document.documentElement.classList.add('srr-pick-lock');

    const form = wrap.querySelector('form');
    // The form's fields by name (form.elements works everywhere; form.<name> is not always available).
    const F = new Proxy({}, { get: (_, name) => form.elements.namedItem(name) });
    const msg = wrap.querySelector('.srr-pick__msg');
    const saveBtn = wrap.querySelector('[data-save]');
    const savePrintBtn = wrap.querySelector('[data-save-print]');
    const printBtn = wrap.querySelector('[data-print]');
    const totalEl = wrap.querySelector('[data-total]');
    F.date.value = today();

    const close = () => {
      wrap.remove();
      document.documentElement.classList.remove('srr-pick-lock');
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => { if (e.key === 'Escape' && !wrap.dataset.busy) close(); };
    document.addEventListener('keydown', onKey);
    wrap.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => { if (!wrap.dataset.busy) close(); }));
    wrap.querySelector('[data-native]').addEventListener('click', () => { close(); openNativeForm(); });

    const rowOf = (id) => wrap.querySelector(`[data-row="${CSS.escape(id)}"]`);
    const amtOf = (id) => rowOf(id).querySelector('input[type=number]');

    // The clinic's price list (rupees text by id). Filled in when it arrives.
    let prices = {};
    const suggested = (id) => (prices[id] != null ? prices[id] : remembered[id]);
    fetch('/clinical/api/prices', { credentials: 'include', headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || !d.prices) return;
        prices = Object.fromEntries(Object.entries(d.prices).filter(([, p]) => Number.isInteger(p)).map(([id, p]) => [id, String(p / 100)]));
        for (const id of state.picked.keys()) {
          const amt = amtOf(id);
          if (!amt.value && prices[id] != null) amt.value = prices[id];
        }
        refresh();
      })
      .catch(() => {});

    // Bill details (letterhead, GSTIN, terms) and the next bill number.
    let billConfig = { centres: {}, defaults: {} };
    fetch('/clinical/api/centres', { credentials: 'include', headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) billConfig = d; })
      .catch(() => {});

    function setStatus(id, status) {
      const row = rowOf(id);
      row.querySelectorAll('[data-status]').forEach((b) => {
        const on = b.dataset.status === status;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      row.classList.toggle('is-rec', status === 'recommended');
      if (state.picked.has(id)) state.picked.set(id, status);
    }

    function setPicked(id, on) {
      const row = rowOf(id);
      if (!row) return;
      const box = row.querySelector('input[type=checkbox]');
      const amt = amtOf(id);
      box.checked = on;
      row.classList.toggle('is-on', on);
      if (on) {
        if (!state.picked.has(id)) state.picked.set(id, 'done');
        setStatus(id, state.picked.get(id));
        if (!amt.value && suggested(id) != null) amt.value = suggested(id);
      } else {
        state.picked.delete(id);
        row.classList.remove('is-rec');
      }
    }

    const doneLines = () => [...state.picked.entries()].filter(([, s]) => s === 'done').map(([id]) => id);

    function refresh() {
      let total = 0;
      let missing = 0;
      const done = doneLines();
      for (const id of done) {
        const v = amtOf(id).value;
        const n = Number(v);
        if (v === '' || !(n > 0)) missing += 1;
        else total += n;
      }
      totalEl.textContent = rupees(total);
      const n = done.length;
      const busy = !!wrap.dataset.busy;
      saveBtn.disabled = busy || n === 0 || missing > 0;
      savePrintBtn.disabled = saveBtn.disabled;
      printBtn.disabled = busy || state.picked.size === 0;
      saveBtn.textContent = n ? `Record ${n} ${n === 1 ? 'entry' : 'entries'} · ${rupees(total)}` : 'Record';
      if (!busy) {
        msg.classList.remove('is-error');
        msg.textContent = n && missing ? `Type an amount for ${missing === 1 ? 'the done line' : `all ${missing} done lines`}.`
          : state.picked.size && !n ? 'Only recommended lines: nothing to record. You can print the slip.' : '';
      }
      const comboTestsNow = [...state.picked.keys()].filter((id) => comboTests.has(id));
      wrap.querySelectorAll('[data-combo]').forEach((b) => {
        const c = cfg.combos[Number(b.dataset.combo)];
        const exact = c.ids.length === comboTestsNow.length && c.ids.every((id) => state.picked.has(id));
        b.classList.toggle('is-on', exact);
        b.setAttribute('aria-pressed', exact ? 'true' : 'false');
      });
    }

    // A combination ticks exactly its tests (other tests are unticked; items stay as they are).
    const comboTests = new Set(cfg.combos.flatMap((c) => c.ids));
    wrap.querySelectorAll('[data-combo]').forEach((b) => b.addEventListener('click', () => {
      const c = cfg.combos[Number(b.dataset.combo)];
      for (const id of comboTests) setPicked(id, c.ids.includes(id));
      state.combo = c.name;
      refresh();
      const first = c.ids.map((id) => amtOf(id)).find((i) => !i.value);
      if (first) first.focus();
    }));

    wrap.querySelectorAll('input[type=checkbox]').forEach((box) => box.addEventListener('change', () => {
      setPicked(box.value, box.checked);
      refresh();
      if (box.checked && !amtOf(box.value).value) amtOf(box.value).focus();
    }));
    wrap.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => {
      const id = b.closest('[data-row]').dataset.row;
      if (!state.picked.has(id)) setPicked(id, true);
      setStatus(id, b.dataset.status);
      refresh();
    }));
    wrap.querySelectorAll('input[type=number]').forEach((i) => i.addEventListener('input', () => {
      const id = i.closest('[data-row]').dataset.row;
      if (!state.picked.has(id) && i.value) setPicked(id, true);
      refresh();
    }));

    let clinics = [];
    getSession().then((s) => {
      clinics = s.clinics || [];
      F.clinic.innerHTML = (clinics.length === 1 ? '' : '<option value="">Choose clinic</option>')
        + clinics.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    }).catch((e) => { msg.textContent = e.message; });

    // What goes into each entry's Notes: patient, doctor, combination and any typed note.
    function notesText() {
      return [
        F.patient.value.trim() && `Patient: ${F.patient.value.trim()}`,
        F.referred.value.trim() && `Ref: Dr. ${F.referred.value.trim()}`,
        state.combo && comboStillOn() ? state.combo : '',
        F.notes.value.trim(),
      ].filter(Boolean).join(' · ');
    }
    function comboStillOn() {
      const c = cfg.combos.find((x) => x.name === state.combo);
      return c && c.ids.every((id) => state.picked.has(id));
    }

    function slipData() {
      const clinic = clinics.find((c) => String(c.id) === F.clinic.value);
      return {
        date: F.date.value,
        patient: F.patient.value.trim(),
        referred: F.referred.value.trim(),
        clinic: clinic ? clinic.name : '',
        notes: F.notes.value.trim(),
        lines: [...state.picked.entries()].map(([id, status]) => ({ id, status, amount: status === 'done' ? Number(amtOf(id).value) || 0 : 0 })),
      };
    }

    printBtn.addEventListener('click', () => printSlip(slipData()));

    async function save(andBill) {
      if (saveBtn.disabled || wrap.dataset.busy) return;
      if (!F.date.value) { msg.textContent = 'Choose the date.'; F.date.focus(); return; }
      if (!F.clinic.value) { msg.textContent = 'Choose the clinic.'; F.clinic.focus(); return; }

      const slip = slipData();
      const base = {
        collection_date: F.date.value,
        clinic_id: Number(F.clinic.value),
        method: F.method.value,
        reference: F.reference.value.trim(),
        notes: notesText(),
      };
      const lines = doneLines().map((id) => ({ id, rupees: amtOf(id).value, paise: Math.round(Number(amtOf(id).value) * 100) }));
      wrap.dataset.busy = '1';
      refresh();
      const saved = [];
      let billNo = null;
      try {
        if (andBill) {
          msg.textContent = 'Taking the next bill number\u2026';
          const r = await fetch('/clinical/api/bills/next', { method: 'POST', credentials: 'include', headers: { accept: 'application/json' } });
          const data = await r.json().catch(() => null);
          if (!r.ok || !data || !data.no) throw new Error((data && data.error && data.error.message) || 'Could not take a bill number.');
          billNo = data.no;
          base.notes = [base.notes, `Bill No. ${billNo}`].filter(Boolean).join(' \u00B7 ');
        }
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
        if (andBill) {
          showBill(wrap, {
            no: billNo,
            date: slip.date,
            name: slip.patient,
            referred: slip.referred,
            clinicId: F.clinic.value,
            clinic: slip.clinic,
            method: (METHODS.find(([v]) => v === F.method.value) || [])[1] || F.method.value,
            reference: F.reference.value.trim(),
            lines: lines.map((l) => ({ label: LABEL[l.id], qty: 1, rate: Number(l.rupees) })),
            hasHearingAid: lines.some((l) => HA_IDS.has(l.id)),
            slip,
          }, billConfig);
          return;
        }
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
    }
    form.addEventListener('submit', (e) => { e.preventDefault(); save(false); });
    savePrintBtn.addEventListener('click', () => save(true));

    refresh();
    F.patient.focus();
  }

  // ---------- the bill (cash bill / invoice) ----------
  // Shown after "Record & make bill": every field is filled in and can still be edited before printing.
  function centreDetails(cfgBill, clinicId) {
    const all = cfgBill.centres || {};
    const out = { ...(cfgBill.defaults || {}), ...(all.default || {}) };
    for (const [k, v] of Object.entries(all[String(clinicId)] || {})) if (v) out[k] = v;
    return out;
  }

  function showBill(wrap, b, cfgBill) {
    const c = centreDetails(cfgBill, b.clinicId);
    const card = wrap.querySelector('.srr-pick__card');
    const row = (l, i) => `<tr data-line>
        <td class="srr-bill__n">${i + 1}</td>
        <td><input data-k="label" value="${esc(l.label)}" aria-label="Particulars"></td>
        <td><input data-k="qty" type="number" min="0" step="1" value="${esc(l.qty)}" aria-label="Quantity"></td>
        <td><input data-k="rate" type="number" min="0" step="0.01" value="${esc(l.rate)}" aria-label="Rate"></td>
        <td class="srr-bill__amt" data-amt></td>
        <td><button type="button" class="srr-bill__del" data-del aria-label="Remove line">×</button></td>
      </tr>`;
    card.innerHTML = `
      <header class="srr-pick__head">
        <div>
          <h2 id="srr-pick-title">Bill No. ${esc(b.no)} · collection saved</h2>
          <p>Check or change anything below, then print. Changes here only change the printed bill.</p>
        </div>
        <button type="button" class="srr-pick__x" data-done aria-label="Close">×</button>
      </header>
      <div class="srr-pick__body">
        <section>
          <h3>Bill</h3>
          <div class="srr-pick__grid">
            <label>Bill no.<input data-f="no" value="${esc(b.no)}"></label>
            <label>Date<input data-f="date" type="date" value="${esc(b.date)}"></label>
            <label>Name<input data-f="name" value="${esc(b.name)}"></label>
            <label>Referred by Dr.<input data-f="referred" value="${esc(b.referred)}"></label>
            <label>Payment<input data-f="method" value="${esc(b.method)}"></label>
            <label>Reference<input data-f="reference" value="${esc(b.reference)}"></label>
          </div>
        </section>
        <section>
          <h3>Particulars</h3>
          <table class="srr-bill">
            <thead><tr><th>Sl.</th><th>Particulars</th><th>Qty</th><th>Rate (₹)</th><th>Amount</th><th></th></tr></thead>
            <tbody>${b.lines.map(row).join('')}</tbody>
            <tfoot><tr><td></td><td><button type="button" class="srr-linkbtn" data-add>+ Add a line</button></td><td></td><th>Total</th><th data-total></th><td></td></tr></tfoot>
          </table>
          <p class="srr-bill__words" data-words></p>
        </section>
        <section>
          <h3>Letterhead${b.clinic ? ` · ${esc(b.clinic)}` : ''}</h3>
          <div class="srr-pick__grid">
            <label>Name on bill<input data-f="title" value="${esc(c.title)}"></label>
            <label>GSTIN<input data-f="gstin" value="${esc(c.gstin)}"></label>
            <label>Phone<input data-f="phone" value="${esc(c.phone)}"></label>
            <label>Email<input data-f="email" value="${esc(c.email)}"></label>
            <label class="srr-pick__wide">Address<input data-f="address" value="${esc(c.address)}"></label>
            <label>Audiologist / SLP<input data-f="clinician" value="${esc(c.clinician)}"></label>
            <label>RCI / reg. no.<input data-f="reg_no" value="${esc(c.reg_no)}"></label>
          </div>
        </section>
        <section>
          <h3>Terms</h3>
          <label class="srr-bill__check"><input type="checkbox" data-f="printTerms" ${b.hasHearingAid ? 'checked' : ''}> Print the terms (ticked when the bill has a hearing aid item)</label>
          <textarea data-f="terms" rows="6" class="srr-bill__terms">${esc(c.terms)}</textarea>
          <div class="srr-pick__grid"><label class="srr-pick__wide">Note at the bottom<input data-f="footer" value="${esc(c.footer)}"></label></div>
        </section>
      </div>
      <footer class="srr-pick__foot">
        <p class="srr-pick__msg" role="status" aria-live="polite"></p>
        <button type="button" class="srr-btn srr-btn--ghost" data-done>Done</button>
        ${b.slip.lines.length ? '<button type="button" class="srr-btn srr-btn--ghost" data-slip>Print referral slip</button>' : ''}
        <button type="button" class="srr-btn srr-btn--solid" data-print-bill>Print bill</button>
      </footer>`;
    wrap.dataset.bill = '1';
    const q = (sel) => card.querySelector(sel);
    const val = (k) => { const el = q(`[data-f="${k}"]`); return el.type === 'checkbox' ? el.checked : el.value.trim(); };

    function readLines() {
      return [...card.querySelectorAll('[data-line]')].map((tr) => ({
        label: tr.querySelector('[data-k="label"]').value.trim(),
        qty: Number(tr.querySelector('[data-k="qty"]').value) || 0,
        rate: Number(tr.querySelector('[data-k="rate"]').value) || 0,
      })).filter((l) => l.label || l.rate);
    }
    function recalc() {
      let total = 0;
      card.querySelectorAll('[data-line]').forEach((tr, i) => {
        const qty = Number(tr.querySelector('[data-k="qty"]').value) || 0;
        const rate = Number(tr.querySelector('[data-k="rate"]').value) || 0;
        tr.querySelector('.srr-bill__n').textContent = i + 1;
        tr.querySelector('[data-amt]').textContent = rupees(qty * rate);
        total += qty * rate;
      });
      q('[data-total]').textContent = rupees(total);
      q('[data-words]').textContent = `Rupees in words: ${inWords(total)}`;
      return total;
    }
    const tbody = q('tbody');
    tbody.addEventListener('input', recalc);
    tbody.addEventListener('click', (e) => { const del = e.target.closest('[data-del]'); if (del) { del.closest('[data-line]').remove(); recalc(); } });
    q('[data-add]').addEventListener('click', () => {
      tbody.insertAdjacentHTML('beforeend', row({ label: '', qty: 1, rate: '' }, tbody.children.length));
      recalc();
      tbody.lastElementChild.querySelector('input').focus();
    });
    card.querySelectorAll('[data-done]').forEach((el) => el.addEventListener('click', () => location.reload()));
    const slipBtn = q('[data-slip]');
    if (slipBtn) slipBtn.addEventListener('click', () => printSlip({ ...b.slip, patient: val('name'), referred: val('referred') }));
    q('[data-print-bill]').addEventListener('click', () => {
      const lines = readLines();
      const total = lines.reduce((sum, l) => sum + l.qty * l.rate, 0);
      printFrame(billHtml({
        no: val('no'), date: val('date'), name: val('name'), referred: val('referred'), method: val('method'), reference: val('reference'),
        title: val('title'), gstin: val('gstin'), phone: val('phone'), email: val('email'), address: val('address'),
        clinician: val('clinician'), reg_no: val('reg_no'), terms: val('printTerms') ? val('terms') : '', footer: val('footer'),
        lines, total,
      }));
    });
    recalc();
    q('[data-print-bill]').focus();
  }

  // 1234567 -> "Twelve lakh thirty-four thousand five hundred sixty-seven rupees only" (same as shared/services.js).
  function inWords(amount) {
    const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
      'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    const two = (n) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? `-${ones[n % 10]}` : ''}`);
    const three = (n) => [n >= 100 ? `${ones[Math.floor(n / 100)]} hundred` : '', two(n % 100)].filter(Boolean).join(' ');
    const whole = Math.floor(Number(amount) || 0);
    const paise = Math.round(((Number(amount) || 0) - whole) * 100);
    if (whole === 0 && paise === 0) return 'Zero rupees only';
    const parts = [];
    let n = whole;
    const crore = Math.floor(n / 10000000); n %= 10000000;
    const lakh = Math.floor(n / 100000); n %= 100000;
    const thousand = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push(`${crore >= 100 ? three(crore) : two(crore)} crore`);
    if (lakh) parts.push(`${two(lakh)} lakh`);
    if (thousand) parts.push(`${two(thousand)} thousand`);
    if (n) parts.push(three(n));
    let text = parts.join(' ');
    text = text ? `${text} rupees` : '';
    if (paise) text = `${text}${text ? ' and ' : ''}${two(paise)} paise`;
    return `${text.charAt(0).toUpperCase()}${text.slice(1)} only`;
  }

  // The printed bill, laid out like the clinic's paper "Cash bill / invoice".
  function billHtml(d) {
    const terms = String(d.terms || '').split('\n').map((t) => t.trim()).filter(Boolean);
    const intro = terms.length > 1 ? terms[0] : '';
    const points = terms.length > 1 ? terms.slice(1) : terms;
    const rs = (n) => Math.floor(n).toLocaleString('en-IN');
    const ps = (n) => String(Math.round((n - Math.floor(n)) * 100)).padStart(2, '0');
    const body = d.lines.map((l, i) => {
      const amt = l.qty * l.rate;
      return `<tr><td class="c">${i + 1}</td><td>${esc(l.label)}</td><td class="c">${esc(l.qty)}</td><td class="r">${esc(l.rate.toLocaleString('en-IN', { maximumFractionDigits: 2 }))}</td><td class="r">${rs(amt)}</td><td class="c">${ps(amt)}</td></tr>`;
    }).join('');
    const filler = Math.max(0, 8 - d.lines.length);
    return `<!doctype html><html><head><meta charset="utf-8"><title>Bill ${esc(d.no)}</title><style>
      @page { size: A4; margin: 10mm 11mm 12mm; }
      * { box-sizing: border-box; }
      body { margin: 0; color: #2a1414; font-family: Carlito, Calibri, system-ui, sans-serif; font-size: 11pt; line-height: 1.3; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .sheet { border: 1.6px solid #8a2323; border-radius: 8px; padding: 10px 14px 12px; }
      .top { position: relative; text-align: center; border-bottom: 1.4px solid #8a2323; padding-bottom: 8px; }
      .gst { position: absolute; right: 0; top: 0; font-size: 8.5pt; font-weight: 700; color: #8a2323; }
      .brand { display: inline-flex; align-items: center; gap: 12px; margin-top: 10px; }
      .brand img { width: 66px; height: 66px; object-fit: contain; }
      .brand h1 { margin: 0; font-size: 21pt; letter-spacing: .03em; color: #8a2323; text-transform: uppercase; line-height: 1.05; }
      .addr { margin-top: 6px; font-size: 9.6pt; }
      .ph { font-weight: 700; font-size: 9.8pt; }
      .meta { display: flex; justify-content: space-between; align-items: center; margin: 10px 0 6px; }
      .pill { background: #8a2323; color: #fff; font-weight: 700; padding: 3px 14px; border-radius: 5px; letter-spacing: .03em; }
      .no b { font-size: 14pt; color: #1d3f8a; margin-left: 6px; }
      .line { display: flex; gap: 8px; margin: 5px 0; } .line span { color: #555; white-space: nowrap; } .line i { flex: 1; font-style: normal; border-bottom: .8px dotted #8a2323; padding: 0 4px; font-weight: 700; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th, td { border: 1px solid #8a2323; padding: 4px 6px; font-size: 10.5pt; vertical-align: top; }
      thead th { font-size: 9.5pt; text-transform: uppercase; color: #8a2323; }
      tbody td { border-top: 0; border-bottom: 0; height: 22px; }
      .c { text-align: center; } .r { text-align: right; white-space: nowrap; }
      tfoot td, tfoot th { border-top: 1px solid #8a2323; }
      .words { font-size: 10pt; } .words b { color: #555; }
      .pay { margin: 6px 0 0; font-size: 9.8pt; color: #333; }
      .terms { margin-top: 10px; border-top: 1px solid #8a2323; padding-top: 6px; font-size: 9pt; }
      .terms p { margin: 0 0 4px; text-align: justify; } .terms ol { margin: 0; padding-left: 20px; } .terms li { margin: 1.5px 0; text-align: justify; }
      .sign { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 34px; font-size: 10pt; }
      .sign b { color: #8a2323; text-transform: uppercase; }
      .sub { font-size: 8.8pt; color: #444; text-align: right; }
      .foot { margin-top: 8px; font-size: 8.5pt; color: #555; text-align: center; }
    </style></head><body><div class="sheet">
      <div class="top">
        ${d.gstin ? `<div class="gst">GSTIN : ${esc(d.gstin)}</div>` : ''}
        <div class="brand"><img src="${location.origin}/__srr/logo.jpg" alt=""><h1>${esc(d.title)}</h1></div>
        <div class="addr">${esc(d.address)}</div>
        <div class="ph">${d.phone ? `Ph : ${esc(d.phone)}` : ''}${d.email ? ` · ${esc(d.email)}` : ''}</div>
      </div>
      <div class="meta"><div class="no">Sl. No.<b>${esc(d.no)}</b></div><div class="pill">CASH BILL / INVOICE</div><div>Date : <b>${esc(dmy(d.date))}</b></div></div>
      <div class="line"><span>Name :</span><i>${esc(d.name)}</i></div>
      ${d.referred ? `<div class="line"><span>Referred by Dr. :</span><i>${esc(d.referred)}</i></div>` : ''}
      <table>
        <thead><tr><th style="width:7%">Sl. No.</th><th>Particulars</th><th style="width:8%">Qty.</th><th style="width:13%">Rate</th><th style="width:14%">Amount Rs.</th><th style="width:6%">Ps.</th></tr></thead>
        <tbody>${body}${'<tr><td></td><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(filler)}</tbody>
        <tfoot><tr><td colspan="3" class="words"><b>Rupees in words :</b> ${esc(inWords(d.total))}</td><th>TOTAL</th><td class="r"><b>${rs(d.total)}</b></td><td class="c"><b>${ps(d.total)}</b></td></tr></tfoot>
      </table>
      ${d.method || d.reference ? `<p class="pay">Paid by ${esc(d.method)}${d.reference ? ` · Ref. ${esc(d.reference)}` : ''}</p>` : ''}
      ${terms.length ? `<div class="terms">${intro ? `<p>${esc(intro)}</p>` : ''}<ol>${points.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></div>` : ''}
      <div class="sign"><div>Customer's Signature</div><div>For <b>${esc(d.title)}</b>${d.clinician ? `<div class="sub">${esc(d.clinician)}${d.reg_no ? ` · ${esc(d.reg_no)}` : ''}</div>` : ''}</div></div>
      ${d.footer ? `<div class="foot">${esc(d.footer)}</div>` : ''}
    </div></body></html>`;
  }

  // ---------- the referral slip ----------
  // Printed from a hidden frame with its own page, so the portal's screen styles never affect it.
  // Hearing tests and Speech print every box (ticked or not, like the paper slip); other groups
  // print only what was ticked. Amounts are printed for done (paid) lines.
  function slipHtml(d) {
    const picked = new Map(d.lines.map((l) => [l.id, l]));
    const total = d.lines.reduce((s, l) => s + (l.status === 'done' ? l.amount : 0), 0);
    const groups = cfg.groups.map((g) => {
      const items = SLIP_ALL.has(g.title) ? g.items : g.items.filter(([id]) => picked.has(id));
      if (!items.length) return '';
      return `<section><h3>${esc(g.title)}</h3><ul>${items.map(([id, label]) => {
        const l = picked.get(id);
        const tail = !l ? '' : l.status === 'done' ? `<em>done${l.amount ? ` · ${rupees(l.amount)}` : ''}</em>` : '<em>recommended</em>';
        return `<li class="${l ? 'on' : ''}"><span class="box">${l ? '✓' : ''}</span><span>${esc(label)}</span>${tail}</li>`;
      }).join('')}</ul></section>`;
    }).join('');
    return `<!doctype html><html><head><meta charset="utf-8"><title>Referral slip</title><style>
      @page { size: A4; margin: 12mm 13mm 14mm; }
      * { box-sizing: border-box; }
      body { margin: 0; color: #1b1b1f; font-family: Carlito, Calibri, system-ui, sans-serif; font-size: 11pt; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .head { display: flex; align-items: center; gap: 14px; }
      .head img { width: 64px; height: 64px; object-fit: contain; }
      h1 { margin: 0; font-size: 18pt; color: #5a1b1b; }
      .svc { font-size: 8.8pt; color: #7a2a2a; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; margin-top: 2px; }
      .contact { font-size: 8.5pt; color: #444; margin-top: 3px; }
      .rule { border-top: 2.2px solid #5a1b1b; border-bottom: .6px solid #5a1b1b; padding-top: 1.6px; margin: 7px 0 10px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
      th { text-align: left; width: 24%; padding: 3px 8px 3px 0; color: #444; font-size: 10.5pt; }
      td { padding: 3px 0; border-bottom: .6px dotted #bbb; font-size: 11pt; }
      h2 { text-align: center; font-size: 13pt; margin: 12px 0 8px; text-transform: uppercase; letter-spacing: .04em; color: #fff; background: #5a1b1b; border-radius: 6px; padding: 4px 0; }
      h3 { font-size: 10.3pt; color: #5a1b1b; border-bottom: 1px solid #d9c7c7; padding-bottom: 2px; margin: 10px 0 5px; text-transform: uppercase; letter-spacing: .04em; }
      ul { list-style: none; margin: 0; padding: 0; columns: 2; column-gap: 10mm; }
      li { display: flex; align-items: center; gap: 8px; padding: 2.5px 0; break-inside: avoid; }
      li.on { font-weight: 700; }
      .box { width: 13px; height: 13px; border: 1.2px solid #5a1b1b; border-radius: 2px; display: inline-grid; place-items: center; font-size: 10pt; line-height: 1; color: #5a1b1b; flex-shrink: 0; }
      em { font-style: normal; font-weight: 400; font-size: 8.5pt; color: #666; text-transform: uppercase; letter-spacing: .04em; }
      .total { text-align: right; margin-top: 10px; font-size: 11.5pt; }
      .appt { margin: 14px 0 0; padding: 6px 10px; border: 1.2px solid #5a1b1b; border-radius: 6px; text-align: center; font-weight: 700; color: #5a1b1b; }
      .foot { margin-top: 14px; padding-top: 5px; border-top: 1px solid #ccc; font-size: 7.6pt; color: #666; }
    </style></head><body>
      <div class="head"><img src="${location.origin}/__srr/logo.jpg" alt=""><div>
        <h1>${esc(CLINIC.name)}</h1><div class="svc">${esc(CLINIC.services)}</div>
        <div class="contact">${d.clinic ? `${esc(d.clinic)} centre · ` : ''}${esc(CLINIC.phone)} · ${esc(CLINIC.web)}</div>
      </div></div>
      <div class="rule"></div>
      <table><tbody>
        <tr><th>Date</th><td>${esc(dmy(d.date))}</td></tr>
        <tr><th>Referred by Dr.</th><td>${esc(d.referred)}</td></tr>
        <tr><th>Client's name</th><td>${esc(d.patient)}</td></tr>
      </tbody></table>
      <h2>Recommended</h2>
      ${groups}
      ${total ? `<p class="total">Total paid: <b>${rupees(total)}</b></p>` : ''}
      ${d.notes ? `<p><b>Notes:</b> ${esc(d.notes)}</p>` : ''}
      <p class="appt">Kindly take a prior appointment · ${esc(CLINIC.phone)} · ${esc(CLINIC.hours)}</p>
      <div class="foot">${esc(CLINIC.name)}</div>
    </body></html>`;
  }

  function printSlip(d) {
    return printFrame(slipHtml(d));
  }

  function printFrame(html) {
    return new Promise((resolve) => {
      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      document.body.appendChild(frame);
      const doc = frame.contentDocument;
      doc.open();
      doc.write(html);
      doc.close();
      let printed = false;
      const go = () => {
        if (printed) return;
        printed = true;
        try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch {}
        setTimeout(() => { frame.remove(); resolve(); }, 500);
      };
      const img = doc.querySelector('img');
      if (img && !img.complete) { img.onload = go; img.onerror = go; setTimeout(go, 2500); } else setTimeout(go, 50);
    });
  }

  function start() {
    addButtons();
    new MutationObserver(addButtons).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
