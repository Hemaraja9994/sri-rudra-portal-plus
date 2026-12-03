import React, { useState } from 'react';

import { Icon } from './ui.jsx';

// "Excel" and "PDF" downloads, made by /__srr/exports.js (window.SrrExport): a real .xlsx file and an
// A4 PDF report with the centre's letterhead. `report` is a function returning the report to save.
export default function ExportButtons({ report, small }) {
  const [busy, setBusy] = useState('');
  async function run(kind) {
    const lib = window.SrrExport;
    if (!lib) { alert('The download tool is still loading. Please try again in a moment.'); return; }
    setBusy(kind);
    try {
      const r = report();
      if (!r) return;
      await (kind === 'pdf' ? lib.pdf(r) : lib.excel(r));
    } catch (err) {
      console.error(err);
      alert(`Could not make the ${kind === 'pdf' ? 'PDF' : 'Excel file'}: ${err.message}`);
    } finally {
      setBusy('');
    }
  }
  const cls = `btn btn--secondary${small ? ' btn--sm' : ''}`;
  return (
    <span className="clin-export">
      <button type="button" className={cls} disabled={!!busy} onClick={() => run('excel')} title="Download what is shown as an Excel file">
        <Icon name="download" size={16} />{busy === 'excel' ? 'Preparing…' : 'Excel'}
      </button>
      <button type="button" className={cls} disabled={!!busy} onClick={() => run('pdf')} title="Download what is shown as an A4 PDF report with the letterhead">
        <Icon name="download" size={16} />{busy === 'pdf' ? 'Preparing…' : 'PDF'}
      </button>
    </span>
  );
}
