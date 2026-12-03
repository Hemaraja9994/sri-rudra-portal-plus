import React, { useState } from 'react';

// "Excel", "PDF" and "Print" buttons, made by /__srr/exports.js (window.SrrExport): a real .xlsx file,
// an A4 PDF report with the centre's letterhead, or that report sent straight to the printer.
// `report` is a function returning the report to save. The raised "3D" look is .srr-xbtn (clinical.css).
const ICONS = {
  excel: <><rect x="3" y="3" width="18" height="18" rx="2.5" /><path d="M3 9h18M3 15h18M9 3v18" /></>,
  pdf: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M12 11v6M9.5 14.5 12 17l2.5-2.5" /></>,
  print: <><path d="M6 9V2h12v7" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 14h12v8H6z" /></>,
};
const BUTTONS = [
  ['excel', 'Excel', 'Download what is shown as an Excel file'],
  ['pdf', 'PDF', 'Download what is shown as an A4 PDF report with the letterhead'],
  ['print', 'Print', 'Print what is shown as an A4 report with the letterhead'],
];

export default function ExportButtons({ report }) {
  const [busy, setBusy] = useState('');
  async function run(kind) {
    const lib = window.SrrExport;
    if (!lib) { alert('The download tool is still loading. Please try again in a moment.'); return; }
    setBusy(kind);
    try {
      const r = report();
      if (!r) return;
      await lib.run(kind, r);
    } catch (err) {
      console.error(err);
      alert(`Could not make the ${kind === 'excel' ? 'Excel file' : 'PDF'}: ${err.message}`);
    } finally {
      setBusy('');
    }
  }
  return (
    <span className="clin-export">
      {BUTTONS.map(([kind, label, title]) => (
        <button key={kind} type="button" className={`srr-xbtn srr-xbtn--${kind}`} disabled={!!busy} onClick={() => run(kind)} title={title} aria-label={title}>
          <span className="srr-xbtn__icon">
            <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONS[kind]}</svg>
          </span>
          <span className="srr-xbtn__label">{busy === kind ? 'Preparing…' : label}</span>
        </button>
      ))}
    </span>
  );
}
