// Excel (.xlsx) and PDF (A4) downloads for the portal (added by the portal-plus Worker).
//
// 1. window.SrrExport: builds a real .xlsx workbook (no library: a small zip writer below) and an A4 PDF
//    report with the clinic letterhead (jsPDF, served from /__srr/vendor). Used by the portal sections
//    below, the Audiology / SLP patient lists and the Finance insights dashboard.
// 2. On every portal list section (Sales, HA Trials, Collections, HA Orders, Expenses, Appointments,
//    Test Reports, Attendance) the portal's "Export CSV" is hidden and "Excel" and "PDF" buttons are
//    added. They save exactly what the filters show, read from the table on screen.
//
// A report is { title, filename, clinicId, lines: ['Period: …', …], sheets: [sheet, …] } where a sheet is
// { name, columns: [{ label, type: 'text' | 'money' | 'int' }], rows: [[…]], totals: [[…]] | null, paragraphs: [] }.
// Money is in rupees (numbers). Nothing here changes any stored record.
(() => {
  if (window.SrrExport) return;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const now = () => {
    const d = new Date();
    return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const isoToDmy = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('-') : iso || '');
  const safeName = (s) => String(s || 'report').replace(/[\\/:*?"<>|#&']+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  // ---------- letterhead (per centre, from "Price list & bill details") ----------
  let centresPromise = null;
  function centres() {
    if (!centresPromise) {
      centresPromise = fetch('/clinical/api/centres', { credentials: 'include', headers: { accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((d) => d || { centres: {}, defaults: {} });
    }
    return centresPromise;
  }
  async function letterhead(clinicId) {
    const cfg = await centres();
    const all = cfg.centres || {};
    const out = { title: 'Sri Rudra Speech & Hearing Clinic', ...(cfg.defaults || {}), ...(all.default || {}) };
    if (clinicId) for (const [k, v] of Object.entries(all[String(clinicId)] || {})) if (v) out[k] = v;
    return out;
  }
  let logoPromise = null;
  function logo() {
    if (!logoPromise) {
      logoPromise = fetch('/__srr/logo.jpg').then((r) => (r.ok ? r.blob() : null)).then((b) => b && new Promise((ok) => {
        const fr = new FileReader();
        fr.onload = () => ok(fr.result);
        fr.onerror = () => ok(null);
        fr.readAsDataURL(b);
      })).catch(() => null);
    }
    return logoPromise;
  }

  // ---------- Excel: a minimal .xlsx writer ----------
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  const crc32 = (bytes) => { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  // A zip with every file stored (no compression): small, and every Excel version opens it.
  function zip(files) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(8, 0, true); local.setUint16(10, 0, true); local.setUint16(12, 0x21, true);
      local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), name, data);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true); cen.setUint16(12, 0, true); cen.setUint16(14, 0x21, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
      cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const size = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  const xml = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    // characters Excel refuses inside XML
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const colName = (i) => { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  // Style ids, matching STYLES below.
  const S = { text: 0, head: 1, title: 2, sub: 3, money: 4, int: 5, totLabel: 6, totMoney: 7, totInt: 8, wrap: 9 };
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF173451"/><name val="Calibri"/></font><font><b/><sz val="15"/><color rgb="FF173451"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF5B6F82"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3EBF3"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDEBDD"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="3"><border/><border><bottom style="thin"><color rgb="FF173451"/></bottom></border><border><top style="thin"><color rgb="FF173451"/></top></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="1" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="1" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="3" fontId="1" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  function cellXml(ref, value, style) {
    if (value === '' || value == null) return style ? `<c r="${ref}" s="${style}"/>` : '';
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  }

  function sheetXml(report, sheet, head) {
    const cols = sheet.columns || [];
    const rows = [];
    let r = 0;
    const line = (cells) => { r += 1; rows.push(`<row r="${r}">${cells.map(([v, s], i) => cellXml(`${colName(i)}${r}`, v, s)).join('')}</row>`); };
    line([[head.title || 'Sri Rudra Speech & Hearing Clinic', S.title]]);
    const contact = [head.address, head.phone && `Ph: ${head.phone}`, head.gstin && `GSTIN ${head.gstin}`].filter(Boolean).join('  ·  ');
    if (contact) line([[contact, S.sub]]);
    line([[sheet.title || report.title, S.title]]);
    for (const l of report.lines || []) line([[l, S.sub]]);
    line([[`Generated on ${now()}`, S.sub]]);
    r += 1; rows.push(`<row r="${r}"/>`);
    let headerRow = 0;
    const widths = cols.map((c) => Math.min(48, Math.max(8, String(c.label).length + 2)));
    if (sheet.paragraphs && sheet.paragraphs.length) {
      for (const p of sheet.paragraphs) line([[p, S.wrap]]);
      widths[0] = 110;
    }
    if (cols.length) {
      line(cols.map((c) => [c.label, S.head]));
      headerRow = r;
      for (const row of sheet.rows || []) {
        line(cols.map((c, i) => {
          const v = row[i];
          const str = v == null ? '' : String(v);
          widths[i] = Math.min(48, Math.max(widths[i], str.length + 2));
          return [v, c.type === 'money' && typeof v === 'number' ? S.money : c.type === 'int' && typeof v === 'number' ? S.int : S.text];
        }));
      }
      for (const tot of sheet.totals || []) {
        line(cols.map((c, i) => [tot[i] == null ? '' : tot[i], c.type === 'money' && typeof tot[i] === 'number' ? S.totMoney : c.type === 'int' && typeof tot[i] === 'number' ? S.totInt : S.totLabel]));
      }
    }
    const colsXml = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const pane = headerRow ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}<sheetFormatPr defaultRowHeight="15"/>${colsXml}<sheetData>${rows.join('')}</sheetData><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${cols.length > 8 ? 'landscape' : 'portrait'}" fitToHeight="0"/></worksheet>`;
  }

  async function excel(report) {
    const head = await letterhead(report.clinicId);
    const sheets = report.sheets.filter(Boolean);
    const used = new Set();
    const names = sheets.map((s, i) => {
      let n = String(s.name || `Sheet ${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || `Sheet ${i + 1}`;
      while (used.has(n.toLowerCase())) n = `${n.slice(0, 28)} ${i + 1}`;
      used.add(n.toLowerCase());
      return n;
    });
    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: STYLES },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(report, s, head) })),
    ];
    download(zip(files), `${safeName(report.filename || report.title)}.xlsx`);
  }

  // ---------- PDF (A4) ----------
  const loaded = {};
  function loadScript(src) {
    if (!loaded[src]) {
      loaded[src] = new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = ok;
        s.onerror = () => { delete loaded[src]; fail(new Error('The PDF maker could not load. Check the internet connection and try again.')); };
        document.head.appendChild(s);
      });
    }
    return loaded[src];
  }
  // The PDF's built-in font only has Western letters: ₹ becomes "Rs.", dashes and quotes are simplified.
  const latin = (v) => String(v == null ? '' : v)
    .replace(/₹\s?/g, 'Rs. ').replace(/[–—−]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/…/g, '...').replace(/[▴▾]/g, '').replace(/[^\u0000-ÿ]/g, '?');
  const money = (n) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
  const show = (v, c) => (typeof v === 'number' && (c.type === 'money' || c.type === 'int') ? (c.type === 'money' ? money(v) : v.toLocaleString('en-IN')) : latin(v));

  async function pdf(report, { print = false } = {}) {
    await loadScript('/__srr/vendor/jspdf.umd.min.js');
    await loadScript('/__srr/vendor/jspdf.plugin.autotable.min.js');
    const { jsPDF } = window.jspdf;
    const head = await letterhead(report.clinicId);
    const img = await logo();
    const sheets = report.sheets.filter(Boolean);
    const wide = sheets.some((s) => (s.columns || []).length > 8);
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: wide ? 'landscape' : 'portrait' });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const M = 12;
    const NAVY = [23, 52, 81];
    const ORANGE = [244, 107, 32];
    const GREY = [91, 111, 130];

    // Letterhead
    let y = M;
    if (img) { try { doc.addImage(img, 'JPEG', M, y, 20, 20); } catch {} }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(...NAVY);
    doc.text(latin(head.title || 'Sri Rudra Speech & Hearing Clinic').toUpperCase(), W / 2, y + 7, { align: 'center' });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...GREY);
    doc.text('AUDIOLOGY  ·  HEARING AIDS  ·  SPEECH-LANGUAGE PATHOLOGY', W / 2, y + 12, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(40, 40, 40);
    const addr = doc.splitTextToSize(latin(head.address || ''), W - 2 * M - 60);
    doc.text(addr, W / 2, y + 16.5, { align: 'center' });
    const contact = [head.phone && `Ph: ${head.phone}`, head.email, head.gstin && `GSTIN ${head.gstin}`].filter(Boolean).join('  ·  ');
    if (contact) doc.text(latin(contact), W / 2, y + 16.5 + addr.length * 3.6, { align: 'center' });
    y += Math.max(24, 20 + addr.length * 3.6 + (contact ? 3.6 : 0));
    doc.setDrawColor(...NAVY); doc.setLineWidth(0.7); doc.line(M, y, W - M, y);
    doc.setDrawColor(...ORANGE); doc.setLineWidth(0.3); doc.line(M, y + 1.1, W - M, y + 1.1);
    y += 7;

    // Report title and filters
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13.5); doc.setTextColor(...NAVY);
    doc.text(latin(report.title), M, y);
    y += 5.5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...GREY);
    for (const l of report.lines || []) {
      const wrapped = doc.splitTextToSize(latin(l), W - 2 * M);
      doc.text(wrapped, M, y);
      y += wrapped.length * 4.2;
    }
    y += 2;

    for (const sheet of sheets) {
      if (sheets.length > 1 || sheet.paragraphs) {
        if (y > H - 40) { doc.addPage(); y = M + 4; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...NAVY);
        doc.text(latin(sheet.title || sheet.name), M, y);
        y += 2.5;
      }
      if (sheet.paragraphs && sheet.paragraphs.length) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(30, 30, 30);
        y += 3;
        for (const p of sheet.paragraphs) {
          const wrapped = doc.splitTextToSize(latin(p), W - 2 * M);
          if (y + wrapped.length * 4.4 > H - 16) { doc.addPage(); y = M + 4; }
          doc.text(wrapped, M, y);
          y += wrapped.length * 4.4 + 1.6;
        }
        y += 3;
      }
      const cols = sheet.columns || [];
      if (!cols.length) continue;
      const right = {};
      cols.forEach((c, i) => { if (c.type === 'money' || c.type === 'int') right[i] = { halign: 'right' }; });
      doc.autoTable({
        startY: y,
        margin: { left: M, right: M, bottom: 14 },
        head: [cols.map((c) => latin(c.label))],
        body: (sheet.rows || []).map((row) => cols.map((c, i) => show(row[i], c))),
        foot: (sheet.totals || []).length ? sheet.totals.map((t) => cols.map((c, i) => show(t[i], c))) : undefined,
        showFoot: 'lastPage',
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: cols.length > 11 ? 7 : cols.length > 8 ? 7.8 : 8.6, cellPadding: 1.6, lineColor: [210, 220, 230], lineWidth: 0.15, textColor: [27, 50, 74], overflow: 'linebreak' },
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold' },
        footStyles: { fillColor: [253, 235, 221], textColor: NAVY, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [246, 248, 251] },
        columnStyles: right,
        didParseCell: (d) => { if ((d.section === 'head' || d.section === 'foot') && right[d.column.index]) d.cell.styles.halign = 'right'; },
      });
      y = doc.lastAutoTable.finalY + 8;
      if (!(sheet.rows || []).length) {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...GREY);
        doc.text('No records for these filters.', M, y - 3);
        y += 3;
      }
    }

    // Footer on every page
    const pages = doc.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...GREY);
      doc.setDrawColor(210, 220, 230); doc.setLineWidth(0.2); doc.line(M, H - 10, W - M, H - 10);
      doc.text(latin(`${head.title || 'Sri Rudra Speech & Hearing Clinic'} · ${report.title} · Generated on ${now()}`), M, H - 6.5);
      doc.text(`Page ${p} of ${pages}`, W - M, H - 6.5, { align: 'right' });
    }
    if (print) return printPdf(doc);
    doc.save(`${safeName(report.filename || report.title)}.pdf`);
  }

  // Print: the same A4 PDF, opened straight in the browser's print window (no file to find).
  function printPdf(doc) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(doc.output('blob'));
      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
      frame.src = url;
      frame.onload = () => {
        setTimeout(() => {
          try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { window.open(url, '_blank'); }
          resolve();
        }, 300);
      };
      document.body.appendChild(frame);
      // Leave the frame long enough for the print window to finish with it.
      setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120000);
    });
  }

  // Button icons and labels, shared with the clinical pages (clinical/src/ExportButtons.jsx).
  const ICONS = {
    excel: '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>',
    pdf: '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M12 11v6M9.5 14.5 12 17l2.5-2.5"/></svg>',
    print: '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/></svg>',
  };
  const BUTTONS = [
    ['excel', 'Excel', 'Download what is shown as an Excel file'],
    ['pdf', 'PDF', 'Download what is shown as an A4 PDF report with the letterhead'],
    ['print', 'Print', 'Print what is shown as an A4 report with the letterhead'],
  ];
  const buttonsHtml = () => BUTTONS.map(([kind, label, title]) => `<button type="button" class="srr-xbtn srr-xbtn--${kind}" data-kind="${kind}" title="${title}" aria-label="${title}"><span class="srr-xbtn__icon">${ICONS[kind]}</span><span class="srr-xbtn__label">${label}</span></button>`).join('');
  async function runKind(kind, report) {
    if (kind === 'excel') return excel(report);
    return pdf(report, { print: kind === 'print' });
  }

  window.SrrExport = { excel, pdf, print: (r) => pdf(r, { print: true }), run: runKind, buttonsHtml, letterhead, isoToDmy };

  // ---------- the portal's list sections ----------
  const SECTIONS = {
    '/sales': 'Hearing Aid Sales',
    '/trials': 'Hearing Aid Trials',
    '/collections': 'Collections',
    '/orders': 'Hearing Aid Orders',
    '/expenses': 'Expenses',
    '/appointments': 'Appointments',
    '/reports': 'Test Reports',
    '/attendance': 'Staff Attendance',
  };
  const section = () => SECTIONS[location.pathname.replace(/\/+$/, '')] || null;

  // The filters as chosen: "Period: 01-12-2026 to 03-12-2026", "Centre: …", other choices, search.
  function filterInfo() {
    const bar = document.querySelector('main .toolbar');
    const lines = [];
    let clinicId = null;
    if (!bar) return { lines, period: '', clinicId };
    const fields = [...bar.querySelectorAll('.field')].map((f) => ({ label: (f.querySelector('label') || {}).textContent || '', el: f.querySelector('input, select') })).filter((f) => f.el);
    const dates = fields.filter((f) => f.el.type === 'date').map((f) => f.el.value).filter(Boolean);
    const period = dates.length === 2 ? `${isoToDmy(dates[0])} to ${isoToDmy(dates[1])}` : dates.map(isoToDmy).join(' ');
    if (period) lines.push(`Period: ${period}`);
    for (const f of fields) {
      const label = f.label.trim();
      if (f.el.tagName === 'SELECT') {
        if (!f.el.value) continue;
        const text = (f.el.selectedOptions[0] || {}).textContent || f.el.value;
        if (/^clinic|centre/i.test(label)) { clinicId = f.el.value; lines.push(`Centre: ${text.trim()}`); } else lines.push(`${label}: ${text.trim()}`);
      } else if (f.el.type !== 'date' && f.el.value.trim()) lines.push(`${label || 'Search'}: "${f.el.value.trim()}"`);
    }
    if (!fields.some((f) => /^clinic|centre/i.test(f.label.trim()) && f.el.value)) lines.push('Centre: All centres');
    return { lines, period, clinicId };
  }

  const MONEY_CELL = /^-?\s*₹\s?-?[\d,]+(\.\d+)?$/;
  // "03 Dec 26" (and "03 Dec 26, 10:30 AM") as the portal shows dates -> "03-12-2026" (Excel-friendly).
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const portalDate = (t) => String(t).replace(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*,?\s+(\d{4}|\d{2})\b/, (m, d, mon, y) => (MON[mon.toLowerCase()]
    ? `${pad(d)}-${pad(MON[mon.toLowerCase()])}-${y.length === 2 ? `20${y}` : y}` : m));
  const INT_CELL = /^-?\d+$/;
  const toNumber = (t) => Number(String(t).replace(/[^\d.-]/g, '')) || 0;

  // The portal's table as shown (its own, not our "By bill" table), without the Edit / Delete column.
  function readTable() {
    const t = [...document.querySelectorAll('main table.data')].find((x) => !x.dataset.srrBills);
    if (!t) return null;
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    const keep = heads.map((h, i) => (h ? i : -1)).filter((i) => i >= 0);
    const rows = [...(t.tBodies[0] ? t.tBodies[0].rows : [])].filter((tr) => tr.cells.length === heads.length)
      .map((tr) => keep.map((i) => tr.cells[i].textContent.replace(/\s+/g, ' ').trim().replace(/^—$/, '')));
    const columns = keep.map((i, k) => {
      const vals = rows.map((r) => r[k]).filter(Boolean);
      const type = vals.length && vals.every((v) => MONEY_CELL.test(v)) ? 'money'
        : vals.length && vals.every((v) => INT_CELL.test(v)) && /qty|mins|units|count|no\.?$/i.test(heads[i]) ? 'int' : 'text';
      return { label: heads[i], type };
    });
    const body = rows.map((r) => r.map((v, k) => (columns[k].type !== 'text' && v !== '' ? toNumber(v) : portalDate(v))));
    let totals = null;
    if (columns.some((c) => c.type !== 'text')) {
      const tot = columns.map((c, k) => (c.type !== 'text' ? body.reduce((s, r) => s + (typeof r[k] === 'number' ? r[k] : 0), 0) : ''));
      const first = columns.findIndex((c) => c.type === 'text');
      if (first >= 0) tot[first] = `TOTAL · ${body.length} ${body.length === 1 ? 'record' : 'records'}`;
      totals = [tot];
    }
    return { columns, rows: body, totals };
  }

  function buildReport() {
    const title = section();
    const info = filterInfo();
    let sheet = null;
    if (location.pathname.startsWith('/collections') && typeof window.__srrCollectionsSheet === 'function') sheet = window.__srrCollectionsSheet();
    if (!sheet) sheet = readTable();
    if (!sheet) return null;
    const view = sheet.view ? ` (${sheet.view})` : '';
    return {
      title: `${title}${view}`,
      filename: `${title}${view} ${info.period || ''}`,
      clinicId: info.clinicId,
      lines: info.lines,
      sheets: [{ name: title, ...sheet }],
    };
  }

  async function run(kind, btn) {
    const report = buildReport();
    if (!report) { alert('Open the list first, then download.'); return; }
    if (!report.sheets[0].rows.length && !confirm('No records for these filters. Download an empty report?')) return;
    const labelEl = btn.querySelector('.srr-xbtn__label') || btn;
    const label = labelEl.textContent;
    btn.disabled = true;
    labelEl.textContent = 'Preparing…';
    try {
      await runKind(kind, report);
    } catch (err) {
      console.error(err);
      alert(`Could not make the ${kind === 'excel' ? 'Excel file' : 'PDF'}: ${err.message}`);
    } finally {
      btn.disabled = false;
      labelEl.textContent = label;
    }
  }


  function addButtons() {
    if (!section()) return;
    const head = document.querySelector('main .head');
    const table = document.querySelector('main table.data');
    let box = head && head.querySelector('[data-srr-export]');
    if (!head || !table) { if (box) box.remove(); return; }
    // The portal's "Export CSV" is replaced by the two buttons below.
    for (const el of head.querySelectorAll('a, button')) {
      if (/^export csv$/i.test(el.textContent.trim()) && !el.hidden) el.hidden = true;
    }
    if (box) return;
    let actions = head.querySelector('.head__actions');
    if (!actions) {
      actions = document.createElement('div');
      actions.className = 'head__actions';
      actions.dataset.srrExportActions = '';
      head.appendChild(actions);
    }
    box = document.createElement('span');
    box.className = 'srr-export';
    box.dataset.srrExport = '';
    box.innerHTML = buttonsHtml();
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-kind]');
      if (b && !b.disabled) run(b.dataset.kind, b);
    });
    actions.prepend(box);
  }

  function start() {
    let queued = false;
    const tick = () => { queued = false; try { addButtons(); } catch (err) { console.error('srr export', err); } };
    tick();
    new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(tick); } }).observe(document.body, { childList: true, subtree: true });
  }
  if (location.pathname.startsWith('/clinical/')) return; // the clinical app adds its own buttons
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
