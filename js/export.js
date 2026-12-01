/* ==========================================================
   Report export: Excel (.xlsx) and PDF, made in the browser.
   Both read the report as it is on screen (titles, the balance
   verdict and its tables) into one simple model:
     { title: [lines], verdict: {text, ok} | null,
       tables: [{ ncols, rows: [{ kind, indent, cells: [{ col, span, text, num }] }] }] }
   ========================================================== */
(function () {
  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  /* ---------- Read a report element ---------- */
  function rowKind(tr) {
    const sec = tr.parentElement && tr.parentElement.tagName;
    if (sec === 'THEAD') return 'head';
    if (sec === 'TFOOT') return 'foot';
    if (tr.classList.contains('grand') || tr.classList.contains('grand-row')) return 'grand';
    if (tr.classList.contains('subtotal') || tr.classList.contains('group-plain')) return 'sub';
    if (tr.classList.contains('group') || tr.classList.contains('entry-head') || tr.querySelector('.group-row')) return 'group';
    return '';
  }
  /** Table rows → a grid (colspan and rowspan placed like the browser does). */
  function readTable(tbl) {
    const rows = [], taken = {};
    let ncols = 0;
    [...tbl.querySelectorAll('tr')].forEach((tr, ri) => {
      if (tr.closest('.no-print') || tr.style.display === 'none') return;
      const cells = [];
      let col = 0;
      [...tr.children].forEach(td => {
        if (td.tagName !== 'TD' && td.tagName !== 'TH') return;
        while (taken[ri + ':' + col]) col++;
        const span = Math.max(1, +td.getAttribute('colspan') || 1), rs = Math.max(1, +td.getAttribute('rowspan') || 1);
        for (let r = 1; r < rs; r++) for (let c = 0; c < span; c++) taken[(ri + r) + ':' + (col + c)] = true;
        cells.push({ col, span, text: clean(td.textContent), num: td.classList.contains('num') });
        col += span;
      });
      ncols = Math.max(ncols, col);
      if (cells.length && cells.some(c => c.text) ) rows.push({ kind: rowKind(tr), indent: !!tr.querySelector('td.indent'), cells });
      else if (cells.length && rowKind(tr) === 'head') rows.push({ kind: 'head', indent: false, cells });
    });
    // a column that holds only empty cells (e.g. the action buttons) is dropped
    const used = new Set();
    rows.forEach(r => r.cells.forEach(c => { if (c.text) for (let k = 0; k < c.span; k++) used.add(c.col + k); }));
    const keep = [...Array(ncols).keys()].filter(c => used.has(c));
    const map = {}; keep.forEach((c, i) => { map[c] = i; });
    rows.forEach(r => {
      r.cells = r.cells.map(c => {
        const cols = [...Array(c.span).keys()].map(k => c.col + k).filter(k => k in map);
        return cols.length ? { ...c, col: map[cols[0]], span: cols.length } : null;
      }).filter(Boolean);
    });
    return { ncols: keep.length, rows: rows.filter(r => r.cells.length) };
  }
  /** A T-account (ledger) as a two-column table. */
  function readTAccount(el) {
    const title = clean((el.querySelector('.t-title') || {}).textContent);
    const cols = [...el.querySelectorAll('.t-col')].map(c => [...c.children].map(x => clean(x.textContent)).filter(Boolean));
    const n = Math.max(...cols.map(c => c.length), 0);
    const heads = [...el.querySelectorAll('.t-title span')].map(s => clean(s.textContent));
    const rows = [{ kind: 'head', indent: false, cells: [{ col: 0, span: 1, text: heads[0] || '', num: false }, { col: 1, span: 1, text: heads[1] || '', num: false }] }];
    for (let i = 0; i < n; i++) rows.push({ kind: '', indent: false, cells: [{ col: 0, span: 1, text: cols[0] && cols[0][i] || '', num: false }, { col: 1, span: 1, text: cols[1] && cols[1][i] || '', num: false }] });
    return { ncols: 2, rows, caption: title };
  }
  /** Text of an element without its buttons (e.g. the "?" help button next to a title). */
  const textOf = el => { const c = el.cloneNode(true); c.querySelectorAll('button, .help-q').forEach(x => x.remove()); return clean(c.textContent); };
  function read(root, org) {
    const m = { title: [], verdict: null, tables: [] };
    const head = root.querySelector('.statement-title');
    if (head) head.querySelectorAll('h3, p').forEach(x => { const s = textOf(x); if (s) m.title.push(s); });
    else {
      if (org) m.title.push(org);
      const h = root.querySelector('.card-head h3'), s = root.querySelector('.card-head .sub');
      if (h) m.title.push(textOf(h));
      if (s) m.title.push(textOf(s));
    }
    const v = root.querySelector('.verdict');
    if (v) {
      const b = v.querySelector('b'), s = v.querySelector('span');
      m.verdict = { text: b ? clean(b.textContent) + (s && clean(s.textContent) ? ' — ' + clean(s.textContent) : '') : clean(v.textContent), ok: v.classList.contains('ok') };
    }
    root.querySelectorAll('table').forEach(tb => {
      if (tb.closest('.no-print')) return;
      const t = readTable(tb);
      // a table inside an element with data-cap gets that caption (e.g. each closing entry)
      const cap = tb.closest('[data-cap]');
      if (cap && root.contains(cap)) t.caption = cap.getAttribute('data-cap');
      if (t.rows.length) m.tables.push(t);
    });
    const ta = root.querySelector('.taccount');
    if (ta) m.tables.push(readTAccount(ta));
    return m;
  }

  /** "1,234.50" / "(1,234.50)" → number; anything else → null. */
  function numOf(s) {
    const x = String(s || '').replace(/[,\s‎‏]/g, '');
    const m = x.match(/^(\()?(-?\d+(?:\.\d+)?)(\))?$/);
    if (!m) return null;
    const v = +m[2];
    return m[1] && m[3] ? -v : v;
  }

  /* ---------- ZIP (stored, no compression) ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    let offset = 0;
    files.forEach(f => {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
      ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    });
    const size = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  /* ---------- Excel ---------- */
  const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const colName = n => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  // cell styles: 0 normal · 1 bold · 2 number · 3 bold number (top border) · 4 title · 5 header · 6 verdict ok · 7 verdict bad · 8 bold (top border) · 9 group
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00;(#,##0.00)"/></numFmts>
<fonts count="5"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FF15803D"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFB91C1C"/><name val="Arial"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE6F2"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F5F9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF64748B"/></top><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  function sheetXml(m, rtl) {
    const out = [], merges = [];
    const width = Math.max(1, ...m.tables.map(t => t.ncols));
    const widths = Array(width).fill(10);
    let r = 0;
    const put = (cells, ht) => {
      r++;
      out.push(`<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>` + cells.map(c => {
        const ref = colName(c.col) + r;
        if (c.span > 1) merges.push(ref + ':' + colName(c.col + c.span - 1) + r);
        if (typeof c.v === 'number') return `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>`;
        return `<c r="${ref}" t="inlineStr" s="${c.s}"><is><t xml:space="preserve">${xmlEsc(c.v)}</t></is></c>`;
      }).join('') + '</row>');
    };
    m.title.forEach((t, i) => put([{ col: 0, span: width, v: t, s: i < 2 ? 4 : 1 }], i < 2 ? 22 : null));
    if (m.verdict) put([{ col: 0, span: width, v: m.verdict.text, s: m.verdict.ok ? 6 : 7 }]);
    m.tables.forEach(tb => {
      r++; // blank row between blocks
      if (tb.caption) put([{ col: 0, span: width, v: tb.caption, s: 1 }]);
      tb.rows.forEach(row => {
        const bold = ['head', 'foot', 'sub', 'grand', 'group'].includes(row.kind);
        const cells = row.cells.map(c => {
          const n = c.num ? numOf(c.text) : null;
          if (n == null && c.span === 1 && c.col < width) widths[c.col] = Math.max(widths[c.col], Math.min(60, c.text.length * 1.1 + 2));
          if (n != null) { widths[c.col] = Math.max(widths[c.col], 16); return { col: c.col, span: c.span, v: n, s: bold ? 3 : 2 }; }
          const s = row.kind === 'head' ? 5 : row.kind === 'group' ? 9 : (row.kind === 'foot' || row.kind === 'sub' || row.kind === 'grand') ? 8 : 0;
          return { col: c.col, span: c.span, v: (row.indent && c.col === 0 ? '   ' : '') + c.text, s };
        });
        put(cells);
      });
    });
    const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.round(w)}" customWidth="1"/>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"${rtl ? ' rightToLeft="1"' : ''}/></sheetViews>
<cols>${cols}</cols>
<sheetData>${out.join('')}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map(x => `<mergeCell ref="${x}"/>`).join('')}</mergeCells>` : ''}
</worksheet>`;
  }
  /** sheets: [{name, model}] → .xlsx Blob */
  function xlsx(sheets, rtl) {
    const safe = (s, i) => (String(s || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet') + '';
    const names = [];
    sheets.forEach((s, i) => { let n = safe(s.name, i); while (names.includes(n)) n = n.slice(0, 28) + ' ' + (i + 1); names.push(n); });
    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: STYLES },
    ];
    sheets.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.model, rtl) }));
    return zip(files);
  }

  /* ---------- PDF: each page is drawn on a canvas (so Arabic is shaped by the browser), then placed in the PDF ---------- */
  const PW = 595, PH = 842, SC = 2, MG = 36;
  async function pdf(models, opt) {
    opt = opt || {};
    const rtl = !!opt.rtl, fam = `${opt.font ? '"' + opt.font + '", ' : ''}"Segoe UI", Tahoma, Arial, sans-serif`;
    try { if (document.fonts && opt.font) { await document.fonts.load(`12px "${opt.font}"`); await document.fonts.load(`600 12px "${opt.font}"`); } } catch (e) { /* fall back */ }
    const pages = [];
    let ctx, y = MG;
    const font = (size, bold) => { ctx.font = `${bold ? '600 ' : ''}${size}px ${fam}`; };
    const newPage = () => {
      const cv = document.createElement('canvas');
      cv.width = PW * SC; cv.height = PH * SC;
      ctx = cv.getContext('2d');
      ctx.scale(SC, SC);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, PW, PH);
      ctx.textBaseline = 'middle';
      pages.push(cv);
      y = MG;
    };
    const fit = (s, w) => {
      if (ctx.measureText(s).width <= w) return s;
      let t = s;
      while (t.length > 1 && ctx.measureText(t + '…').width > w) t = t.slice(0, -1);
      return t + '…';
    };
    /** Write text in a box [x, x + w]: start side (right in Arabic) for words, end side for numbers. */
    const text = (s, x, w, yy, opts) => {
      opts = opts || {};
      const pad = 5;
      if (opts.center) { ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = 'center'; ctx.fillText(fit(s, w - 2 * pad), x + w / 2, yy); return; }
      if (opts.num) { ctx.direction = 'ltr'; ctx.textAlign = rtl ? 'left' : 'right'; ctx.fillText(fit(s, w - 2 * pad), rtl ? x + pad : x + w - pad, yy); return; }
      ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = rtl ? 'right' : 'left';
      const ind = opts.indent || 0;
      ctx.fillText(fit(s, w - 2 * pad - ind), rtl ? x + w - pad - ind : x + pad + ind, yy);
    };
    const bottom = PH - MG - 18;
    newPage();
    models.forEach((m, mi) => {
      if (mi > 0) newPage();
      // titles
      m.title.forEach((tl, i) => {
        font(i === 0 ? 15 : i === 1 ? 13 : 10.5, i < 2);
        ctx.fillStyle = i < 2 ? '#0F2A4A' : '#475569';
        text(tl, MG, PW - 2 * MG, y + 9, { center: true });
        y += i < 2 ? 21 : 17;
      });
      y += 6;
      if (m.verdict) {
        font(10, true);
        const h = 24;
        ctx.fillStyle = m.verdict.ok ? '#DCFCE7' : '#FEE2E2';
        ctx.fillRect(MG, y, PW - 2 * MG, h);
        ctx.fillStyle = m.verdict.ok ? '#15803D' : '#B91C1C';
        text(m.verdict.text, MG + 4, PW - 2 * MG - 8, y + h / 2);
        y += h + 10;
      }
      m.tables.forEach(tb => {
        font(9.5, false);
        // column widths: numbers fixed, words share the rest
        const n = Math.max(1, tb.ncols), need = Array(n).fill(30), isNum = Array(n).fill(true);
        tb.rows.forEach(r => r.cells.forEach(c => {
          if (c.span !== 1) return;
          if (!c.num && c.text && r.kind !== 'head') isNum[c.col] = false;
          font(9.5, r.kind !== '');
          need[c.col] = Math.max(need[c.col], ctx.measureText(c.text).width + 12 + (r.indent ? 12 : 0));
        }));
        const avail = PW - 2 * MG;
        const w = need.map((x, i) => isNum[i] ? Math.min(Math.max(x, 64), 110) : x);
        const numW = w.reduce((s, x, i) => s + (isNum[i] ? x : 0), 0);
        const txtNeed = w.reduce((s, x, i) => s + (isNum[i] ? 0 : x), 0);
        const left = Math.max(60, avail - numW);
        if (txtNeed > 0) w.forEach((x, i) => { if (!isNum[i]) w[i] = x / txtNeed * left; });
        else { const k = avail / numW; w.forEach((x, i) => { w[i] = x * k; }); }
        const sum = w.reduce((s, x) => s + x, 0), k2 = avail / sum;
        w.forEach((x, i) => { w[i] = x * k2; });
        // x of each column (columns run right-to-left in Arabic)
        const xs = []; let acc = 0;
        w.forEach((x, i) => { xs[i] = rtl ? PW - MG - acc - x : MG + acc; acc += x; });
        const cellX = c => rtl ? xs[c.col + c.span - 1] : xs[c.col];
        const cellW = c => w.slice(c.col, c.col + c.span).reduce((s, x) => s + x, 0);
        const heads = tb.rows.filter(r => r.kind === 'head');
        const RH = 17;
        const drawRow = r => {
          if (y + RH > bottom) { newPage(); if (r.kind !== 'head') heads.forEach(drawRow); }
          const bold = r.kind !== '';
          if (r.kind === 'head') { ctx.fillStyle = '#DCE6F2'; ctx.fillRect(MG, y, avail, RH); }
          if (r.kind === 'group') { ctx.fillStyle = '#F2F5F9'; ctx.fillRect(MG, y, avail, RH); }
          if (r.kind === 'grand') { ctx.fillStyle = '#E8EEF5'; ctx.fillRect(MG, y, avail, RH); }
          if (['sub', 'grand', 'foot'].includes(r.kind)) { ctx.strokeStyle = '#64748B'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(MG, y); ctx.lineTo(PW - MG, y); ctx.stroke(); }
          font(9.5, bold);
          ctx.fillStyle = '#0F172A';
          r.cells.forEach(c => {
            if (!c.text) return;
            const isN = c.num && numOf(c.text) != null;
            text(c.text, cellX(c), cellW(c), y + RH / 2, { num: isN, center: r.kind === 'head' && c.span > 1, indent: r.indent && c.col === 0 ? 12 : 0 });
          });
          if (r.kind === '' || r.kind === 'head') { ctx.strokeStyle = '#E2E8F0'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(MG, y + RH); ctx.lineTo(PW - MG, y + RH); ctx.stroke(); }
          y += RH;
        };
        if (tb.caption) { if (y + 20 > bottom) newPage(); font(10.5, true); ctx.fillStyle = '#0F2A4A'; text(tb.caption, MG, avail, y + 9, { center: true }); y += 20; }
        tb.rows.forEach(drawRow);
        y += 14;
      });
    });
    // page numbers and the date it was made
    pages.forEach((cv, i) => {
      ctx = cv.getContext('2d');
      font(8.5, false); ctx.fillStyle = '#64748B';
      text((opt.footer || '') + '   ' + (i + 1) + ' / ' + pages.length, MG, PW - 2 * MG, PH - MG + 4, { center: true });
    });
    const images = pages.map(cv => {
      const b64 = cv.toDataURL('image/jpeg', 0.9).split(',')[1], bin = atob(b64), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { bytes, w: cv.width, h: cv.height };
    });
    return buildPdf(images);
  }
  function buildPdf(images) {
    const enc = new TextEncoder(), chunks = [], offs = [];
    let len = 0;
    const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
    const obj = (id, body) => { offs[id] = len; push(id + ' 0 obj\n' + body + '\nendobj\n'); };
    push('%PDF-1.4\n');
    push(new Uint8Array([37, 226, 227, 207, 211, 10]));
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${images.map((_, i) => (3 + 3 * i) + ' 0 R').join(' ')}] /Count ${images.length} >>`);
    images.forEach((im, i) => {
      const p = 3 + 3 * i;
      obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`);
      const cs = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`;
      obj(p + 1, `<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`);
      offs[p + 2] = len;
      push(`${p + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`);
      push(im.bytes);
      push('\nendstream\nendobj\n');
    });
    const total = 3 + 3 * images.length, xref = len;
    let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    push(x);
    push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, { type: 'application/pdf' });
  }

  window.Exporter = { read, xlsx, pdf, numOf };
})();
