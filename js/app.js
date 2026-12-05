/* ==========================================================
   App: navigation, pages, forms, reports.
   ========================================================== */
(function () {
  const S = window.Store;
  const U = S.util;
  const TPL = window.TEMPLATES;
  S.load();
  const tt = (ar, en) => ({ ar, en });
  const CYCLE = [
    { n: 1, t: tt('التسجيل في دفتر اليومية', 'Journal'), when: 'daily', link: '#journal' },
    { n: 2, t: tt('الترحيل إلى دفتر الأستاذ', 'Ledger'), when: 'daily', link: '#reports/ledger' },
    { n: 3, t: tt('ميزان المراجعة قبل التسويات', 'Trial balance before adjustments'), when: 'end', link: '#reports/trial' },
    { n: 4, t: tt('التسويات الجردية', 'Adjusting entries'), when: 'end', link: '#period' },
    { n: 5, t: tt('ميزان المراجعة بعد التسويات (ورقة العمل)', 'Adjusted trial balance (worksheet)'), when: 'end', link: '#reports/worksheet' },
    { n: 6, t: tt('القوائم المالية وقيود الإقفال', 'Financial statements & closing'), when: 'end', link: '#reports/income' },
  ];

  /* ---------- UI state ---------- */
  const pref = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* blocked */ } },
  };
  let lang = pref.get('uniacc.lang') || 'ar';
  // dark by default; the light look is remembered in this browser
  let theme = pref.get('uniacc.theme') === 'light' ? 'light' : 'dark';
  const applyTheme = () => { document.documentElement.dataset.theme = theme; };
  applyTheme();
  const themeLabel = () => theme === 'dark' ? '☀ ' + (lang === 'ar' ? 'الوضع الفاتح' : 'Light mode') : '☾ ' + (lang === 'ar' ? 'الوضع الداكن' : 'Dark mode');
  // periods: the four quarters of the financial year, or all of it
  const PERIODS = ['q1', 'q2', 'q3', 'q4', 'all'];
  let period = PERIODS.includes(pref.get('uniacc.period')) ? pref.get('uniacc.period') : null;
  // Inside a frame (published page) printing is not available
  const FRAMED = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
  if (FRAMED) document.documentElement.classList.add('framed');
  const ui = {
    invFilter: 'all', expFilter: 'all', jeFilter: 'all', ctTab: 'customer',
    repTab: 'income', tbMode: 'after', ledgerAcc: '1101', ledgerView: 'list', bankAcc: '1101', opFilter: 'all',
    chartTable: false, vatYear: new Date().getFullYear(), vatQ: null, closeDate: null,
  };
  const $ = id => document.getElementById(id);
  const view = $('view');

  /* ---------- i18n + formatting ---------- */
  function t(k, ...a) {
    let s = (I18N[lang] && I18N[lang][k]) || I18N.ar[k] || k;
    a.forEach((v, i) => { s = s.split('{' + i + '}').join(v); });
    return s;
  }
  const L2 = (ar, en) => lang === 'ar' ? ar : en;
  const tx = v => v == null ? '' : typeof v === 'object' ? (v[lang] || v.ar || v.en || '') : String(v);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const locale = () => lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US';
  const nf = () => new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt = n => { n = +n || 0; const s = nf().format(Math.abs(n)); return n < -0.004 ? '(' + s + ')' : s; };
  const money = (n, cls) => `<span class="num${n < -0.004 ? ' neg' : ''}${cls ? ' ' + cls : ''}" dir="ltr">${fmt(n)}</span>`;
  const compact = n => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  const cur = () => t('currency');
  const monthLabel = (y, m) => new Intl.DateTimeFormat(locale(), { month: 'short', year: '2-digit' }).format(new Date(y, m, 1));
  const dateLabel = s => s ? `<span class="num" dir="ltr">${s}</span>` : '—';
  const daysBetween = (a, b) => Math.round((U.parse(b) - U.parse(a)) / 86400000);

  const contact = id => S.state.contacts.find(c => c.id === id);
  const contactName = id => { const c = contact(id); return c ? tx(c.name) : '—'; };
  const accLabel = code => { const a = S.account(code); return a ? (lang === 'ar' ? (a.ar || a.en) : (a.en || a.ar)) : code; };
  const accName = code => code + ' – ' + accLabel(code);
  const descText = d => d && d.key ? t(d.key, d.args[0], contactName(d.args[1])) : tx(d);

  /* ---------- Periods: Q1–Q4 of the financial year (every company starts on 1 January), or all periods ---------- */
  const som = (y, m) => U.iso(new Date(y, m, 1));
  const eom = (y, m) => U.iso(new Date(y, m + 1, 0));
  const FY = () => +((S.state.settings || {}).year) || S.FY;
  /** The accounting period (calendar year unless set in Settings); quarters are 3-month blocks from its start. */
  const PER = () => S.periodOf();
  function quarterOf(i) {
    const p = PER();
    const from = U.addMonths(p.start, i * 3);
    if (from > p.end) return null;
    let to = U.addDays(U.addMonths(p.start, i * 3 + 3), -1);
    if (to > p.end) to = p.end;
    return { from, to };
  }
  const periodOk = p => p === 'all' || !!quarterOf({ q1: 0, q2: 1, q3: 2, q4: 3 }[p]);
  const defaultPeriod = () => {
    const d = U.today();
    for (let i = 0; i < 4; i++) { const q = quarterOf(i); if (q && d >= q.from && d <= q.to) return 'q' + (i + 1); }
    return 'all';
  };
  function range(p) {
    const q = { q1: 0, q2: 1, q3: 2, q4: 3 }[p];
    const cur = q == null ? null : quarterOf(q);
    if (!cur) { const P = PER(); return P.custom ? { from: P.start, to: P.end } : { from: null, to: null }; }
    const prev = q ? quarterOf(q - 1) : null;
    return { from: cur.from, to: cur.to, pFrom: prev ? prev.from : null, pTo: prev ? prev.to : null };
  }
  /** Label of a quarter in the period menu (year for a calendar year, months otherwise). */
  function quarterLabel(p) {
    const q = quarterOf({ q1: 0, q2: 1, q3: 2, q4: 3 }[p]);
    if (!q) return '';
    if (!PER().custom) return ' ' + q.from.slice(0, 4);
    const f = d => new Intl.DateTimeFormat(locale(), { month: 'short', year: 'numeric' }).format(U.parse(d));
    return ' (' + f(q.from) + (q.from.slice(0, 7) === q.to.slice(0, 7) ? '' : ' – ' + f(q.to)) + ')';
  }
  const inRange = (d, r) => (!r.from || d >= r.from) && (!r.to || d <= r.to);
  const periodText = r => r.from ? t('rep.period', r.from, r.to) : t('rep.allTime', U.today());

  /* ---------- Icons ---------- */
  const ICONS = {
    dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    invoices: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
    expenses: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    journal: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 19.5v-15"/><path d="M9 7h7M9 11h5"/>',
    period: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/><path d="M9 15l2 2 4-4"/>',
    accounts: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    contacts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
    banks: '<path d="M3 10l9-6 9 6"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8"/><path d="M3 21h18"/>',
    reports: '<path d="M3 21h18"/><rect x="5" y="11" width="3" height="7"/><rect x="10.5" y="6" width="3" height="12"/><rect x="16" y="13" width="3" height="5"/>',
    vat: '<path d="M19 5L5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
    help: '<circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    start: '<path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16"/><path d="M15 10h4a1 1 0 0 1 1 1v10"/><path d="M8 8h3M8 12h3M8 16h3"/><path d="M2 21h20"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    inArrow: '<path d="M12 4v12"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/>',
    outArrow: '<path d="M12 20V8"/><path d="M7 13l5-5 5 5"/><path d="M5 4h14"/>',
    cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L21 7H6"/>',
    position: '<path d="M12 3v18"/><path d="M5 7h14"/><path d="M5 7l-3 7a3.5 3.5 0 0 0 6 0z"/><path d="M19 7l-3 7a3.5 3.5 0 0 0 6 0z"/><path d="M8 21h8"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    up: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><rect x="3" y="7" width="18" height="13" rx="2"/><circle cx="16" cy="13.5" r="1.3"/>',
    operations: '<path d="M4 6h16M4 12h9M4 18h6"/><circle cx="17.5" cy="16.5" r="3.8"/><path d="M17.5 14.6v2l1.3 1"/>',
    returns: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    accrual: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/><path d="M12 12v6M9 15l3 3 3-3"/>',
    share: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6.4 6.4"/><path d="M12 12H3"/>',
    print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>',
    equation: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 9.5h4M7 14.5h4M14 12h4M16 10v4"/>',
    inventory: '<path d="M3 8l9-5 9 5-9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  };
  const icon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] || ''}</svg>`;
  // The menu in three plain groups; the chart of accounts sits at the bottom, under Help
  const NAV_GROUPS = () => [
    [L2('الرئيسية', 'Overview'), ['dashboard', 'operations', 'position', 'equation']],
    [L2('التسجيل اليومي', 'Daily recording'), ['invoices', 'expenses', 'journal', 'contacts', 'banks', 'inventory']],
    [L2('نهاية الفترة والتقارير', 'Period end & reports'), ['period', 'reports']],
  ];
  const NAV = NAV_GROUPS().flatMap(g => g[1]);
  // The settings page lives at #options (the word "settings" is reserved by the published-page host)
  const NAV_BOTTOM = ['start', 'options', 'help', 'accounts'];
  const ROUTES = NAV.concat(NAV_BOTTOM);
  const rk = r => r === 'options' ? 'settings' : r; // label / icon key
  const APP_NAME = () => L2('نظام المحاسبة', 'Accounting system');

  /* ---------- Shell ---------- */
  function renderShell() {
    const html = document.documentElement;
    html.lang = lang; html.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = S.current ? tx(S.state.org) : APP_NAME();
    $('orgName').textContent = tx(S.state.org);
    $('orgSub').textContent = APP_NAME();
    const link = r => `<a href="#${r}" data-route="${r}">${icon(rk(r))}<span>${r === 'start' ? L2('الشركات', 'Companies') : t('nav.' + rk(r))}</span></a>`;
    $('navMain').innerHTML = NAV_GROUPS().map(([title, items]) => `<div class="nav-group">${esc(title)}</div>` + items.map(link).join('')).join('');
    $('navBottom').innerHTML = NAV_BOTTOM.map(link).join('');
    $('searchInput').placeholder = t('search.placeholder');
    if (!PERIODS.includes(period) || !periodOk(period)) period = defaultPeriod();
    $('periodSelect').innerHTML = PERIODS.filter(periodOk)
      .map(p => `<option value="${p}"${p === period ? ' selected' : ''}>${t('period.' + p)}${p === 'all' ? '' : quarterLabel(p)}</option>`).join('');
    $('langBtn').textContent = t('lang.toggle');    setHeaderButton();
    $('themeBtn').textContent = themeLabel();
    $('modalCancel').textContent = t('act.cancel');
    renderMazen();
  }

  function parseHash() {
    const [r, sub] = location.hash.replace('#', '').split('/');
    // with no company open, everything leads to the start page
    if (!S.current) return { route: 'start', sub: null };
    const route = r === 'guide' ? 'help' : r === 'settings' ? 'options' : (ROUTES.includes(r) ? r : 'dashboard');
    return { route, sub };
  }

  /** The header's main button follows the page: sale on Invoices, purchase on Expenses, entry on Journal, any operation elsewhere. */
  function setHeaderButton() {
    const { route } = parseHash();
    $('newInvoiceBtn').textContent = route === 'invoices' ? t('btn.newInvoice') : route === 'expenses' ? t('exp.new') : route === 'journal' ? t('je.new') : L2('+ عملية جديدة', '+ New operation');
  }

  function render() {
    const { route, sub } = parseHash();
    document.body.classList.toggle('on-start', route === 'start');
    if (route === 'start') {
      if (S.current) { S.closeCompany(); renderShell(); }
      view.innerHTML = startPage();
      return;
    }
    if (sub && route === 'reports') ui.repTab = sub;
    setHeaderButton();
    document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('active', a.dataset.route === route));
    $('pageTitle').textContent = t('nav.' + rk(route));
    const hr = new Date().getHours();
    $('pageSub').textContent = route === 'dashboard'
      ? (hr < 12 ? t('greet.morning') : t('greet.evening')) + ' — ' + t('sub.dashboard')
      : t('sub.' + rk(route));
    view.innerHTML = PAGES[route]();
    if (route === 'dashboard' && !ui.chartTable) bindChart();
    applySearch();
  }

  /* ---------- Search (filters table rows on the current page) ---------- */
  function applySearch() {
    const q = $('searchInput').value.trim().toLowerCase();
    const rows = view.querySelectorAll('tbody tr');
    const groups = {};
    rows.forEach(tr => {
      if (tr.dataset.nosearch != null) return;
      const g = tr.dataset.g;
      const hit = !q || tr.textContent.toLowerCase().includes(q);
      if (g) { groups[g] = groups[g] || hit; } else tr.style.display = hit ? '' : 'none';
    });
    rows.forEach(tr => { if (tr.dataset.g) tr.style.display = groups[tr.dataset.g] ? '' : 'none'; });
  }

  /* ---------- Small view helpers ---------- */
  const STATUS_TXT = {
    paid: () => t('status.paid'), pending: () => t('status.pending'), overdue: () => t('status.overdue'),
    partial: () => L2('محصلة جزئياً', 'Part-collected'),
    void: () => L2('ملغاة', 'Cancelled'),
  };
  const voidBadge = () => `<span class="badge neutral">${L2('ملغى', 'Cancelled')}</span>`;
  /** The delete button that sits next to every Edit button. */
  const delBtn = id => `<button type="button" class="btn btn-danger btn-sm" data-action="deleteEntry" data-id="${esc(id)}">${L2('حذف', 'Delete')}</button>`;
  const badge = st => st === 'void' ? voidBadge() : `<span class="badge ${st}">${STATUS_TXT[st]()}</span>`;
  const expBadge = st => st === 'void' ? voidBadge() : st === 'paid' ? `<span class="badge paid">${t('exp.paid')}</span>`
    : st === 'overdue' ? `<span class="badge overdue">${t('status.overdue')}</span>`
    : st === 'partial' ? `<span class="badge partial">${L2('مدفوع جزئياً', 'Part-paid')}</span>`
    : `<span class="badge pending">${L2('غير مسدد', 'Unpaid')}</span>`;
  const empty = cols => `<tr data-nosearch><td class="empty" colspan="${cols}">${t('empty')}</td></tr>`;
  const card = (title, body, opts = {}) => `
    <section class="card ${opts.cls || ''}">
      <div class="card-head"><div><h3>${title}</h3>${opts.sub ? `<div class="sub">${opts.sub}</div>` : ''}</div>${opts.right || ''}</div>
      ${opts.raw ? body : `<div class="card-body">${body}</div>`}
    </section>`;
  const table = (head, rows, foot, cls) => `<div class="table-wrap"><table class="${cls || ''}"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table></div>`;
  const chip = (label, value, plain) => `<div class="card chip"><span>${label}</span><strong>${plain ? `<span class="num">${value}</span>` : `${money(value)} <small class="muted">${cur()}</small>`}</strong></div>`;
  const tabs = (action, items, active) => `<div class="tabs">${items.map(([v, l]) => `<button type="button" data-action="${action}" data-id="${v}" class="${v === active ? 'active' : ''}">${l}</button>`).join('')}</div>`;
  const kindTag = k => k === 'adjusting' ? `<span class="tag adj">${L2('تسوية', 'Adjusting')}</span>` : k === 'closing' ? `<span class="tag close">${L2('إقفال', 'Closing')}</span>` : '';

  /** Small journal-entry table (used in previews and closing). */
  function entryTable(lines) {
    const rows = lines.map(l => `<tr data-nosearch><td style="padding-inline-start:${l.cr > 0 ? 30 : 12}px">${l.cr > 0 ? L2('إلى حـ/ ', 'Cr ') : L2('من حـ/ ', 'Dr ')}${esc(accLabel(l.acc))}</td>
      <td class="num">${l.dr ? money(l.dr) : ''}</td><td class="num">${l.cr ? money(l.cr) : ''}</td></tr>`).join('');
    const dr = lines.reduce((s, l) => s + (+l.dr || 0), 0), cr = lines.reduce((s, l) => s + (+l.cr || 0), 0);
    return `<div class="example"><table><thead><tr><th>${t('col.account')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><td>${t('je.totals')}</td><td class="num">${money(dr)}</td><td class="num">${money(cr)}</td></tr></tfoot></table></div>`;
  }

  /** Effect of a set of lines on Assets = Liabilities + Equity. */
  function eqEffect(lines) {
    let A = 0, Lb = 0, Eq = 0;
    lines.forEach(l => {
      const a = S.account(l.acc); if (!a) return;
      const d = (+l.dr || 0) - (+l.cr || 0);
      if (a.type === 'asset') A += d; else if (a.type === 'liability') Lb -= d; else Eq -= d;
    });
    const sg = v => (v > 0.004 ? '+' : v < -0.004 ? '−' : '') + fmt(Math.abs(v));
    const ok = Math.abs(A - Lb - Eq) < 0.01;
    return `<div class="eq-effect ${ok ? 'ok' : 'bad'}"><span>${L2('الأصول', 'Assets')} <b dir="ltr">${sg(A)}</b></span><span>=</span>
      <span>${L2('الالتزامات', 'Liabilities')} <b dir="ltr">${sg(Lb)}</b></span><span>+</span>
      <span>${L2('حقوق الملكية', 'Equity')} <b dir="ltr">${sg(Eq)}</b></span><span>${ok ? '✓' : '✗'}</span></div>`;
  }

  /* ==========================================================
     PAGES
     ========================================================== */
  const PAGES = {};

  /* ---------- Dashboard ---------- */
  PAGES.dashboard = function () {
    const r = range(period);
    const E = S.ledger();
    const now = S.incomeStatement(E, r.from, r.to);
    const prev = r.pFrom ? S.incomeStatement(E, r.pFrom, r.pTo) : null;
    const cashAt = d => S.CASH_CODES.reduce((s, c) => s + S.balOf(c, S.sums(E, null, d)), 0);
    const kpis = `<div class="kpis">
      ${kpi(t('kpi.revenue'), 'up', now.totalRev, prev && prev.totalRev, true)}
      ${kpi(t('kpi.expenses'), 'wallet', now.totalExp, prev && prev.totalExp, false)}
      ${kpi(now.net < 0 ? t('kpi.netLoss') : t('kpi.net'), 'reports', now.net, prev && prev.net, true)}
      ${kpi(L2('النقدية المتاحة', 'Cash available'), 'banks', cashAt(r.to), r.pTo ? cashAt(r.pTo) : null, true)}
    </div>`;
    // the everyday operations, one click away
    const quick = `<div class="quick">${QUICK().map(([a, ic, l]) => `<button type="button" class="quick-btn" data-action="${a}">${icon(ic)}<span>${l}</span></button>`).join('')}</div>`;

    const months = monthsSeries(E);
    const chartRight = `<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
        <div class="legend"><span><i style="background:var(--series-rev)"></i>${t('kpi.revenue')}</span><span><i style="background:var(--series-exp)"></i>${t('kpi.expenses')}</span></div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="chartToggle">${ui.chartTable ? t('chart.asChart') : t('chart.asTable')}</button></div>`;
    const chartBody = ui.chartTable ? chartTable(months) : `<div class="chart-wrap" id="chartWrap">${chartSVG(months)}<div class="tooltip" id="tooltip"></div></div>`;
    const chart = card(t('chart.title') + helpBtn('chart'), chartBody, { sub: chartSub() + ' · ' + cur(), right: chartRight });

    // latest operations, whatever their kind
    const recent = E.slice(-6).reverse();
    const rows = recent.map(e => `<tr><td>${dateLabel(e.date)}</td><td class="ref">${esc(e.ref)}</td><td>${esc(descText(e.desc))}</td>
        <td class="num">${money(e.lines.reduce((s, l) => s + (+l.dr || 0), 0))}</td></tr>`).join('') || empty(4);
    const recentCard = card(L2('آخر العمليات', 'Latest operations'), table(
      `<th>${t('col.date')}</th><th>${t('col.ref')}</th><th>${t('col.desc')}</th><th class="num">${t('col.amount')} (${cur()})</th>`, rows),
      { raw: true, right: `<a class="btn-link" href="#journal">${t('act.viewAll')}</a>` });

    const asOf = r.to && r.to < U.today() ? r.to : U.today();
    const issues = S.audit(asOf).filter(i => i.sev !== 'info');
    const alerts = issues.length ? card(L2('تحتاج انتباهك', 'Needs attention'), `<ul class="issues">${issues.slice(0, 4).map(issueLi).join('')}</ul>`,
      { right: `<a class="btn-link" href="#period">${L2('عرض الكل', 'See all')}</a>` }) : '';
    // every company needs its capital first (older companies may not have it yet)
    const hasCapital = E.some(e => e.lines.some(l => l.acc === '3101'));
    const capNote = hasCapital ? '' : `<div class="cap-note"><div><b>${L2('لم يُسجل رأس المال بعد', 'No capital recorded yet')}</b><br><span class="muted">${L2('سجّله أولاً حتى تُبنى عليه بقية العمليات النقدية.', 'Record it first so cash operations have funds to rest on.')}</span></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-primary" data-action="capital">${L2('تسجيل رأس المال', 'Record capital')}</button><button type="button" class="btn btn-ghost" data-action="opening">${L2('أرصدة أول المدة', 'Opening balances')}</button></div></div>`;
    return capNote + agentBox() + kpis + quick + alerts + (() => { const c = bookChecks(r); return `<div class="row-even dash-row">${statusCard(r, c)}${cycleCard(r, c)}</div>`; })() + chart + recentCard;
  };

  /** The checks that say whether the books balance, for the chosen period. */
  function bookChecks(r) {
    const E = S.ledger();
    const asOf = r.to || U.today();
    const inP = e => inRange(e.date, r);
    const tbB = S.trialBalance(E, asOf, 'before', r.from), tbA = S.trialBalance(E, asOf, 'after', r.from);
    const bs = S.balanceSheet(E, asOf, r.from);
    const closings = E.filter(e => inP(e) && e.kind === 'closing');
    const posted = closings.length > 0;
    let pc;
    if (posted) {
      const last = closings.reduce((d, e) => e.date > d ? e.date : d, '');
      const tb = S.trialBalance(E, last, 'post');
      pc = { ok: tb.ok && tb.temp < 0.01, preview: false };
    } else pc = { ok: S.postClosingTB(E, asOf, S.closingPreview(E, asOf)).ok, preview: true };
    const n = k => E.filter(e => inP(e) && e.kind === k && e.source !== 'void').length;
    return { E, asOf, inP, tbB, tbA, bs, pc, posted, nReg: n('regular'), nAdj: n('adjusting'), nClose: closings.length };
  }
  function statusCard(r, c) {
    const item = (ok, label, note, link) => `<a class="st-item ${ok ? 'ok' : 'bad'}" href="${link}"><span class="st-mark">${ok ? '✓' : '✗'}</span><span>${label}${note ? `<small>${note}</small>` : ''}</span></a>`;
    const body = `<div class="st-grid">
        ${item(c.tbB.ok, L2('ميزان المراجعة قبل التسويات', 'Trial balance before adjustments'), '', '#reports/trial')}
        ${item(c.tbA.ok, L2('ميزان المراجعة بعد التسويات', 'Trial balance after adjustments'), '', '#reports/worksheet')}
        ${item(c.bs.ok, L2('الأصول = الالتزامات + حقوق الملكية', 'Assets = Liabilities + Equity'), '', '#reports/balance')}
        ${item(c.pc.ok, L2('ميزان المراجعة بعد الإقفال', 'Post-closing trial balance'), c.pc.preview ? L2('معاينة — الإقفال لم يُرحّل', 'Preview — closing not posted') : '', '#period')}</div>
      <div class="st-counts">
        <span>${L2('قيود اليومية', 'Journal entries')} <b class="num">${c.nReg}</b></span>
        <span>${L2('قيود التسوية', 'Adjusting entries')} <b class="num">${c.nAdj}</b></span>
        <span>${L2('قيود الإقفال', 'Closing entries')} <b>${c.posted ? L2('مرحّلة', 'posted') + ' (' + c.nClose + ')' : L2('غير مرحّلة', 'not posted')}</b></span></div>`;
    return card(L2('حالة التوازن', 'Balance status') + helpBtn('status'), body, { sub: periodText(r) });
  }
  /** Arabic count: 3–10 take the plural (6 قيود), 11–99 the singular accusative (12 قيداً), the rest the singular. */
  const arN = (n, one, plural, acc) => { const k = n % 100; return n + ' ' + (k >= 3 && k <= 10 ? plural : k >= 11 ? acc : one); };
  function cycleCard(r, c) {
    const has = c.E.some(e => c.inP(e));
    const pend = S.autoAdjustments(c.asOf).length;
    const used = new Set(); c.E.filter(c.inP).forEach(e => e.lines.forEach(l => used.add(l.acc)));
    const hasCap = c.E.some(e => e.lines.some(l => l.acc === '3101'));
    const steps = [
      [hasCap, L2('مراجعة دليل الحسابات وأرصدة أول المدة', 'Review the chart of accounts and opening balances'), L2(arN(S.state.accounts.length, 'حساب', 'حسابات', 'حساباً'), S.state.accounts.length + ' accounts'), '#accounts'],
      [c.nReg > 0, L2('تسجيل العمليات', 'Record transactions'), L2(arN(c.nReg, 'قيد', 'قيود', 'قيداً'), c.nReg + ' entries'), '#journal'],
      [has, L2('مراجعة دفتر الأستاذ', 'Review the ledger'), L2(arN(used.size, 'حساب', 'حسابات', 'حساباً') + ' بحركة', used.size + ' accounts with movements'), '#reports/ledger'],
      [has && c.tbB.ok, L2('التحقق من ميزان المراجعة', 'Check the trial balance'), c.tbB.ok ? L2('متوازن', 'balanced') : L2('غير متوازن', 'not balanced'), '#reports/trial'],
      [c.nAdj > 0 && !pend, L2('تسجيل قيود التسوية', 'Record adjusting entries'), L2(arN(c.nAdj, 'قيد', 'قيود', 'قيداً'), c.nAdj + ' entries') + (pend ? L2(' · ' + arN(pend, 'تسوية مستحقة', 'تسويات مستحقة', 'تسويةً مستحقة'), ' · ' + pend + ' due') : ''), '#period'],
      [c.nAdj > 0 && c.tbA.ok, L2('مراجعة ورقة العمل', 'Review the worksheet'), c.tbA.ok ? L2('متوازنة', 'balanced') : L2('غير متوازنة', 'not balanced'), '#reports/worksheet'],
      [has && c.bs.ok, L2('عرض القوائم المالية', 'View the financial statements'), c.bs.ok ? L2('المركز المالي متوازن', 'balance sheet balances') : L2('المركز المالي غير متوازن', 'balance sheet does not balance'), '#reports/income'],
      [c.posted, L2('ترحيل قيود الإقفال', 'Post the closing entries'), c.posted ? L2(arN(c.nClose, 'قيد', 'قيود', 'قيداً'), c.nClose + ' entries') : L2('لم تُرحّل', 'not posted'), '#period'],
    ];
    const done = steps.filter(s => s[0]).length;
    const body = `<ol class="cycle-list">${steps.map(([ok, label, note, link], i) => `<li class="${ok ? 'done' : ''}"><span class="cy-n">${ok ? '✓' : i + 1}</span><a href="${link}">${label}</a><small>${note}</small></li>`).join('')}</ol>`;
    return card(L2('خطوات الدورة المحاسبية', 'Accounting cycle steps') + helpBtn('cycle'), body, { sub: L2(`أُنجز ${done} من ${steps.length}`, `${done} of ${steps.length} done`) });
  }

  /* ---------- "?" help: a short note on what a section is and how to use it ---------- */
  const helpBtn = key => `<button type="button" class="help-q" data-action="helpQ" data-id="${key}" title="${L2('ما هذا؟', 'What is this?')}" aria-label="${L2('شرح', 'Help')}">?</button>`;
  const HELP = {
    chart: ['الإيرادات مقابل المصروفات', 'Revenue vs. expenses',
      'يعرض إيرادات ومصروفات كل شهر من الفترة المحاسبية من قائمة الدخل. الفرق بينهما هو صافي الربح أو الخسارة. مرّر المؤشر على الشهر لرؤية الأرقام، أو اعرضه جدولاً.',
      'Each month of the accounting period: revenue and expenses from the income statement; the gap is the net profit or loss. Hover a month for its figures, or show it as a table.'],
    status: ['حالة التوازن', 'Balance status',
      'أربعة فحوص: ميزان المراجعة قبل التسويات وبعدها (المدين = الدائن)، معادلة الميزانية (الأصول = الالتزامات + حقوق الملكية)، وميزان المراجعة بعد الإقفال (لا يبقى رصيد في أي حساب مؤقت). اضغط على أي فحص لفتح التقرير.',
      'Four checks: the trial balance before and after adjustments (debits = credits), the balance-sheet equation (assets = liabilities + equity), and the post-closing trial balance (no temporary account keeps a balance). Click a check to open its report.'],
    cycle: ['الدورة المحاسبية', 'The accounting cycle',
      'خطوات العمل بالترتيب: من دليل الحسابات وتسجيل العمليات، إلى التسويات والقوائم المالية، وأخيراً قيود الإقفال. تظهر ✓ عندما تكتمل الخطوة في الفترة المختارة.',
      'The steps in order: chart of accounts and recording, then adjustments and statements, and finally closing. A ✓ shows when the step is done for the chosen period.'],
    reports: ['القوائم المالية', 'Financial statements',
      'قائمة الدخل (الإيرادات − المصروفات)، المركز المالي (الأصول = الالتزامات + حقوق الملكية)، التغير في حقوق الملكية، التدفقات النقدية، ميزان المراجعة وورقة العمل ودفتر الأستاذ. كل قائمة تقول هل هي متوازنة. تُطبع أو تُصدّر PDF وExcel.',
      'Income statement (revenue − expenses), financial position (assets = liabilities + equity), changes in equity, cash flows, trial balance, worksheet and ledger. Each says whether it balances, and can be printed or exported to PDF / Excel.'],
    adjust: ['التسويات الجردية', 'Adjusting entries',
      'في نهاية الفترة تُسجل التسويات حتى تظهر الإيرادات والمصروفات في الفترة التي تخصها (أساس الاستحقاق): المصروفات والإيرادات المستحقة، المقدمة، المهمات المستخدمة، الإهلاك والفوائد. التلقائية منها تُحسب من سجل الأصول والمهل.',
      'At period end, adjustments put revenue and expenses in the period they belong to (accrual basis): accrued and prepaid items, supplies used, depreciation and interest. The automatic ones come from the asset register and the periods you set.'],
    closing: ['قيود الإقفال', 'Closing entries',
      'تصفّر الحسابات المؤقتة (الإيرادات، المصروفات، ملخص الدخل، المسحوبات) وتنقل النتيجة إلى رأس المال أو الأرباح المبقاة، فتبدأ الفترة القادمة من صفر وتبقى الحسابات الدائمة فقط. بعد الترحيل تُقفل الفترة حتى تاريخ الإقفال.',
      'They empty the temporary accounts (revenues, expenses, Income Summary, drawings) and move the result to capital or retained earnings, so the next period starts from zero and only permanent accounts remain. Afterwards the books are locked through the closing date.'],
    equation: ['المعادلة المحاسبية', 'The accounting equation',
      'الأصول = الالتزامات + حقوق الملكية، وحقوق الملكية = رأس المال + الإيرادات − المصروفات − المسحوبات. في «تمرين مستقل» تكتب أثر كل عملية على كل بند بنفسك، وفي «أثر القيود» يُبنى الجدول من قيودك. عمود «متوازن» يتحقق أن الطرفين متساويان.',
      'Assets = liabilities + equity, where equity = capital + revenues − expenses − drawings. In "Standalone exercise" you enter each transaction\'s effect; in "Effect of journal entries" the table is built from your entries. The "Balanced" column checks both sides are equal.'],
    inventory: ['تكلفة المخزون', 'Inventory costing',
      'في الجرد المستمر تُحسب تكلفة كل بيع عند حدوثه: الوارد أولاً صادر أولاً (FIFO) يبيع أقدم الطبقات، والمتوسط المرجح المتحرك يعيد حساب متوسط التكلفة بعد كل شراء، والوارد أخيراً صادر أولاً (LIFO) يبيع أحدث الطبقات. أدخل بضاعة أول المدة والحركات ثم اختر الطريقة.',
      'With a perpetual system each sale is costed when it happens: FIFO sells the oldest layers, the moving weighted average recomputes the unit cost after every purchase, and LIFO sells the newest layers. Enter the beginning inventory and the movements, then pick a method.'],
    lcm: ['الأقل من التكلفة أو السوق', 'Lower of cost or market',
      'يُقيّم المخزون في نهاية الفترة بالأقل من تكلفته أو سعره في السوق، إما لكل صنف أو على الإجمالي. الفرق تخفيض يُسجل: من حـ/ تكلفة البضاعة المباعة إلى حـ/ المخزون.',
      'At period end inventory is valued at the lower of its cost or market price, item by item or on the total. The difference is a write-down: Dr cost of goods sold, Cr inventory.'],
  };
  function helpModal(key) {
    const h = HELP[key]; if (!h) return;
    openModal({ title: L2(h[0], h[1]), body: `<p style="margin:0;line-height:1.9">${esc(L2(h[2], h[3]))}</p>` });
  }

  /* ---------- Start page: open a company or start a new one ---------- */
  function startPage() {
    const list = S.companies();
    const last = S.lastCompany();
    const items = list.map(c => {
      const info = S.companyInfo(c.id);
      return `<div class="co-item${c.id === last ? ' last' : ''}">
        <button type="button" class="co-open" data-action="openCo" data-id="${esc(c.id)}">${icon('start')}<span><b>${esc(c.name)}</b><small>${info ? L2(info.docs + ' عملية', info.docs + ' operations') : ''}${c.id === last ? ' · ' + L2('آخر شركة فُتحت', 'last opened') : ''}</small></span></button>
        <button type="button" class="icon-btn" data-action="delCo" data-id="${esc(c.id)}" title="${L2('حذف الشركة', 'Delete company')}" aria-label="${L2('حذف الشركة', 'Delete company')}">&times;</button></div>`;
    }).join('');
    return `<div class="start">
      <div class="start-card">
        <div class="start-logo">${icon('reports')}</div>
        <h1>${APP_NAME()}</h1>
        <p class="muted">${L2('مبادئ المحاسبة والتقارير', 'Principles of Accounting & Reporting')}</p>
        <button type="button" class="btn btn-primary btn-lg" id="startNewBtn" data-action="startNew">${icon('plus')}${L2('ابدأ شركة جديدة', 'Start a new company')}</button>
        <form id="newCoForm" class="new-co" hidden novalidate>
          <label class="field"><span class="lbl">${L2('اسم الشركة', 'Company name')} *</span><input class="input" name="coName" autocomplete="off" required></label>
          <label class="field"><span class="lbl">${L2('رأس المال المستثمر', 'Capital invested')} *</span><input class="input" name="coCapital" type="number" min="0" step="0.01" inputmode="decimal" required></label>
          <p class="muted new-co-note">${L2(`تبدأ الشركة من بداية السنة (1 يناير ${S.FY})، ويُسجل رأس المال تلقائياً: من حـ/ النقدية، إلى حـ/ رأس المال.`, `The company starts at the beginning of the year (1 January ${S.FY}); capital is recorded automatically: Dr Cash, Cr Capital.`)}</p>
          <p class="form-error" id="newCoErr"></p>
          <div class="new-co-actions"><button type="submit" class="btn btn-primary">${L2('ابدأ', 'Start')}</button><button type="button" class="btn btn-ghost" data-action="cancelNew">${t('act.cancel')}</button></div>
        </form>
        <div class="start-samples"><span class="muted">${L2('أو جرّب شركة جاهزة بالبيانات (تُنشأ منفصلة):', 'Or try a company already filled with data (created separately):')}</span>${sampleButtons()}</div>
        ${list.length ? `<h3 class="co-title">${L2('شركاتك', 'Your companies')}</h3><div class="co-list">${items}</div>` : ''}
        <div class="start-links"><button type="button" class="btn-link start-lang" data-action="langToggle">${t('lang.toggle')}</button><button type="button" class="btn-link start-lang" data-action="themeToggle">${themeLabel()}</button></div>
      </div></div>`;
  }
  /** A new, separate company already filled with data (the user's own companies are not touched). */
  function createSample(kind) {
    if (!window.Samples || !Samples[kind]) return;
    try { Samples[kind](S, lang); }
    catch (ex) { if (!ex.user) throw ex; toast(tx(ex.user)); return; }
    ui.ai = null; ui.closeDate = null;
    // the sample's operations are in the first quarter
    period = 'q1'; pref.set('uniacc.period', period);
    renderShell();
    if (location.hash === '#dashboard') render(); else location.hash = '#dashboard';
    toast(L2('أُنشئت شركة تجريبية جديدة', 'A new sample company was created'));
  }
  const sampleButtons = () => `<button type="button" class="btn btn-ghost" data-action="sample" data-id="service">${L2('شركة خدمات تجريبية (دورة محاسبية كاملة)', 'Sample service company (full accounting cycle)')}</button>
    <button type="button" class="btn btn-ghost" data-action="sample" data-id="merch">${L2('شركة تجارية تجريبية', 'Sample merchandising company')}</button>`;
  function openCo(id) {
    S.openCompany(id);
    ui.ai = null; ui.closeDate = null;
    renderShell();
    if (location.hash === '#dashboard') render(); else location.hash = '#dashboard';
  }
  const issueLi = i => `<li class="issue ${i.sev}"><span class="dot"></span><span>${esc(lang === 'ar' ? i.ar : i.en)}</span>${i.link ? ` <a class="btn-link" href="${esc(i.link)}">${L2('اذهب', 'Go')}</a>` : ''}</li>`;

  /* ---------- Assets & liabilities ---------- */
  PAGES.position = function () {
    const E = S.ledger(), asOf = U.today(), m = S.sums(E, null, asOf);
    const bs = S.balanceSheet(E, asOf, null);
    const ratio = (a, b) => b > 0.004 ? (a / b).toFixed(2) : '—';
    const kpis = `<div class="chips">${chip(L2('إجمالي الأصول', 'Total assets'), bs.totA)}${chip(t('rep.totalLiabilities'), bs.totL)}${chip(t('rep.totalEquity'), bs.totE)}
      <div class="card chip"><span>${L2('نسبة التداول · نسبة المديونية', 'Current ratio · Debt ratio')}</span><strong class="num" dir="ltr">${ratio(bs.totACur, bs.totLCur)} · ${bs.totA > 0 ? (bs.totL / bs.totA * 100).toFixed(1) + '%' : '—'}</strong></div></div>`;
    const bars = (list, total, cls) => {
      const rows = list.filter(x => Math.abs(x.v) > 0.004);
      const max = Math.max(1, ...rows.map(x => Math.abs(x.v)));
      return rows.map(x => `<div class="hbar-row"><span>${esc(accLabel(x.a.code))}</span><div class="hbar-track"><div class="hbar-fill ${cls}" style="width:${(Math.abs(x.v) / max * 100).toFixed(1)}%"></div></div>
        <span>${money(x.v)} <span class="muted">(${total ? Math.round(x.v / total * 100) : 0}%)</span></span></div>`).join('') || `<p class="muted">${t('empty')}</p>`;
    };
    const comp = `<div class="row-even">
      ${card(L2('الأصول', 'Assets'), `<h4 class="form-h" style="margin-top:0">${L2('متداولة', 'Current')} — ${money(bs.totACur)}</h4><div class="hbars">${bars(bs.assetCur, bs.totA, 'asset')}</div>
        <h4 class="form-h">${L2('غير متداولة', 'Non-current')} — ${money(bs.totANon)}</h4><div class="hbars">${bars(bs.assetNon, bs.totA, 'asset')}</div>`, { sub: t('rep.asOf', asOf) + ' · ' + cur() })}
      ${card(L2('الالتزامات', 'Liabilities'), `<h4 class="form-h" style="margin-top:0">${L2('متداولة', 'Current')} — ${money(bs.totLCur)}</h4><div class="hbars">${bars(bs.liabCur, bs.totL, '')}</div>
        <h4 class="form-h">${L2('غير متداولة', 'Non-current')} — ${money(bs.totLNon)}</h4><div class="hbars">${bars(bs.liabNon, bs.totL, '')}</div>`, { sub: t('rep.asOf', asOf) + ' · ' + cur() })}</div>`;

    // fixed asset register
    const regs = S.state.schedules.filter(s => s.type === 'depr' && !s.void);
    const regRows = regs.map(s => {
      const cost = S.schedCost(s), acc = S.assetAccum(s), due = s.disposed ? 0 : S.schedDue(s, asOf);
      const yearly = s.life > 0 ? (cost - (s.salvage || 0)) / s.life : 0;
      return `<tr><td><b>${esc(s.name)}</b><br><span class="muted" style="font-size:12px">${esc(accLabel(s.acc))}</span></td><td>${dateLabel(s.start)}</td><td class="num">${esc(String(s.life))}</td>
        <td class="num">${money(cost)}</td><td class="num">${money(acc)}</td><td class="num"><b>${money(cost - acc)}</b></td><td class="num">${money(yearly)}</td>
        <td>${s.disposed ? `<span class="badge neutral">${L2('مباع', 'Sold')} ${esc(s.disposed)}</span>` : due > 0.004 ? `<span class="badge pending">${L2('إهلاك مستحق', 'Due')} ${fmt(due)}</span>` : `<span class="badge paid">${L2('محدّث', 'Up to date')}</span>`}</td>
        <td class="actions-cell">${s.disposed ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-action="sellAsset" data-id="${s.id}">${L2('بيع', 'Sell')}</button>`}</td></tr>`;
    }).join('') || empty(9);
    const register = card(L2('سجل الأصول الثابتة', 'Fixed asset register'), table(
      `<th>${L2('الأصل', 'Asset')}</th><th>${L2('بداية الإهلاك', 'Starts')}</th><th class="num">${L2('العمر', 'Life')}</th><th class="num">${L2('التكلفة', 'Cost')}</th><th class="num">${L2('مجمع الإهلاك', 'Accumulated')}</th><th class="num">${L2('القيمة الدفترية', 'Book value')}</th><th class="num">${L2('الإهلاك السنوي', 'Per year')}</th><th>${t('col.status')}</th><th></th>`, regRows),
      { raw: true, right: `<button type="button" class="btn btn-ghost btn-sm" data-action="registerAsset">${L2('+ أصل قائم', '+ Existing asset')}</button>` });

    // what is due: customers, suppliers, instalments, notes (overdue and next 30 days)
    const soon = U.addDays(asOf, 30), due = [];
    S.state.invoices.forEach(i => { if (i.voided) return; const o = S.docOpen('invoice', i); if (o <= 0.004) return; const n = S.nextDue('invoice', i); if (n && n.date <= soon) due.push({ side: 'in', who: contactName(i.customerId), ref: i.number, date: n.date, amount: Math.min(o, n.amount || o), note: n.no ? L2(`قسط ${n.no}/${n.of}`, `Instalment ${n.no}/${n.of}`) : i.recv === '1202' ? L2('كمبيالة', 'Note') : '' }); });
    S.state.expenses.forEach(e => { if (e.voided) return; const o = S.docOpen('bill', e); if (o <= 0.004) return; const n = S.nextDue('bill', e); if (n && n.date <= soon) due.push({ side: 'out', who: e.supplierId ? contactName(e.supplierId) : tx(e.desc), ref: e.number, date: n.date, amount: Math.min(o, n.amount || o), note: n.no ? L2(`قسط ${n.no}/${n.of}`, `Instalment ${n.no}/${n.of}`) : ['2102', '2502'].includes(e.liab) ? L2('كمبيالة', 'Note') : '' }); });
    S.state.schedules.forEach(s => { if (s.type === 'interest' && s.loanAcc && !s.settled && !s.void && s.end && s.end <= soon) due.push({ side: 'out', who: s.name, ref: '', date: s.end, amount: s.principal, note: L2('قرض', 'Loan') }); });
    due.sort((a, b) => a.date.localeCompare(b.date));
    const dueRows = due.map(d => `<tr><td>${d.side === 'in' ? `<span class="badge paid">${L2('تحصيل', 'In')}</span>` : `<span class="badge overdue">${L2('سداد', 'Out')}</span>`}</td><td>${esc(d.who)}</td><td class="ref">${esc(d.ref)}</td>
      <td>${dateLabel(d.date)}${d.date < asOf ? ` <span class="badge overdue">${t('status.overdue')}</span>` : ''}</td><td>${esc(d.note)}</td><td class="num">${money(d.amount)}</td></tr>`).join('') || empty(6);
    const dueCard = card(L2('المستحقات: المتأخرة والـ 30 يوماً القادمة', 'Due: overdue and the next 30 days'), table(
      `<th></th><th>${L2('الجهة', 'Party')}</th><th>${t('col.number')}</th><th>${t('col.due')}</th><th></th><th class="num">${t('col.amount')}</th>`, dueRows), { raw: true });

    // supplier discounts still available
    const disc = S.state.expenses.map(e => ({ e, ti: S.termsInfo(e) })).filter(x => x.ti && !x.e.plan && !x.e.voided && x.ti.deadline >= asOf && S.docOpen('bill', x.e) > 0.004);
    const discCard = disc.length ? card(L2('خصومات نقدية متاحة لدى الموردين', 'Supplier cash discounts still available'), table(
      `<th>${t('col.number')}</th><th>${t('col.supplier')}</th><th>${L2('آخر يوم للخصم', 'Last day')}</th><th class="num">${L2('النسبة', 'Rate')}</th><th class="num">${L2('قيمة الخصم', 'Discount')}</th><th></th>`,
      disc.map(x => { const o = S.docOpen('bill', x.e); return `<tr><td class="ref">${esc(x.e.number)}</td><td>${esc(contactName(x.e.supplierId))}</td><td>${dateLabel(x.ti.deadline)}</td><td class="num">${x.ti.pct}%</td><td class="num">${money(o * x.ti.pct / 100)}</td>
        <td class="actions-cell"><button type="button" class="btn btn-ghost btn-sm" data-action="pay" data-id="${x.e.id}">${t('act.pay')}</button></td></tr>`; }).join('')), { raw: true }) : '';

    // notes & loans with interest
    const ints = S.state.schedules.filter(s => s.type === 'interest' && !s.settled && !s.void);
    const intCard = ints.length ? card(L2('الكمبيالات والقروض بفائدة', 'Interest-bearing notes & loans'), table(
      `<th>${L2('البيان', 'Item')}</th><th>${L2('النوع', 'Type')}</th><th class="num">${L2('الأصل', 'Principal')}</th><th class="num">${L2('النسبة', 'Rate')}</th><th>${L2('من', 'From')}</th><th>${t('col.due')}</th><th class="num">${L2('الفائدة حتى اليوم', 'Interest to date')}</th><th class="num">${L2('المسجل منها', 'Accrued')}</th><th></th>`,
      ints.map(s => { const ii = S.interestAt(s, asOf); return `<tr><td>${esc(s.name)}</td><td>${s.side === 'rev' ? L2('إيراد فوائد', 'Interest revenue') : L2('مصروف فوائد', 'Interest expense')}</td><td class="num">${money(s.principal)}</td><td class="num">${s.rate}%</td>
        <td>${dateLabel(s.start)}</td><td>${dateLabel(s.end)}</td><td class="num">${money(ii.interest)}</td><td class="num">${money(ii.accrued)}</td>
        <td class="actions-cell">${s.loanAcc ? `<button type="button" class="btn btn-ghost btn-sm" data-action="repayLoan" data-id="${s.id}">${L2('سداد', 'Repay')}</button>` : ''}</td></tr>`; }).join('')), { raw: true }) : '';

    // prepaid expenses & unearned revenue spread over a period
    const spreads = S.state.schedules.filter(s => (s.type === 'prepaid' || s.type === 'unearned') && !s.void);
    const spreadCard = card(L2('المصروفات المقدمة والإيرادات المقدمة', 'Prepaid expenses & unearned revenue'), spreads.length ? table(
      `<th>${L2('البيان', 'Item')}</th><th>${L2('النوع', 'Type')}</th><th class="num">${t('col.amount')}</th><th>${L2('من', 'From')}</th><th class="num">${L2('الأشهر', 'Months')}</th><th class="num">${L2('المستهلك / المكتسب', 'Used / earned')}</th><th class="num">${L2('المتبقي', 'Left')}</th>`,
      spreads.map(s => { const done = S.scheduleRecorded(s.id); return `<tr><td>${esc(s.name)}</td><td>${s.type === 'prepaid' ? L2('مصروف مقدم', 'Prepaid') : L2('إيراد مقدم', 'Unearned')} → ${esc(accLabel(s.acc))}</td><td class="num">${money(s.amount)}</td>
        <td>${dateLabel(s.start)}</td><td class="num">${s.months}</td><td class="num">${money(done)}</td><td class="num">${money(s.amount - done)}</td></tr>`; }).join('')) : `<div class="card-body muted">${t('empty')}</div>`,
      { raw: true, right: `<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-ghost btn-sm" data-action="spread" data-id="prepaid">${L2('+ مهلة مصروف مقدم', '+ Prepaid period')}</button><button type="button" class="btn btn-ghost btn-sm" data-action="spread" data-id="unearned">${L2('+ مدة إيراد مقدم', '+ Unearned period')}</button></div>` });

    return kpis + comp + dueCard + discCard + register + intCard + spreadCard;
  };

  function kpi(label, ic, value, prev, upGood) {
    let delta;
    if (prev == null) delta = `<span>${t('kpi.noPrev')}</span>`;
    else {
      let cls = 'flat', txt = '—';
      if (Math.abs(prev) > 0.004) {
        const pct = (value - prev) / Math.abs(prev) * 100;
        const rounded = Math.abs(pct) < 0.05 ? 0 : pct;
        cls = rounded === 0 ? 'flat' : ((rounded > 0) === upGood ? 'good' : 'bad');
        txt = (rounded > 0 ? '▲ ' : rounded < 0 ? '▼ ' : '') + new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(Math.abs(rounded)) + '%';
      }
      delta = `<span class="delta ${cls}" dir="ltr">${txt}</span><span>${t('kpi.vsPrev')}</span>`;
    }
    return `<div class="card kpi">
      <div class="kpi-top"><span class="kpi-label">${label}</span><span class="kpi-icon">${icon(ic)}</span></div>
      <div class="kpi-value">${money(value)}<small>${cur()}</small></div>
      <div class="kpi-delta">${delta}</div></div>`;
  }

  /** The everyday operations, one click away (dashboard and the operations window). */
  const QUICK = () => [
    ['qSale', 'invoices', L2('بيع / إيراد', 'Sale / revenue')], ['qBuy', 'cart', L2('شراء / مصروف', 'Purchase / expense')],
    ['qCollect', 'inArrow', L2('تحصيل من عميل', 'Collect from customer')], ['qPay', 'outArrow', L2('سداد لمورد', 'Pay a supplier')],
    ['qReturn', 'returns', L2('مردودات ومسموحات', 'Returns & allowances')], ['qAccrual', 'accrual', L2('تحصيل المستحقات', 'Collect accruals')],
    ['qDist', 'share', L2('التوزيعات', 'Distributions')], ['tplChooser', 'plus', L2('عمليات أخرى', 'Other operations')],
  ];

  /** Revenue and expenses month by month over the accounting period (January to December by default). */
  function monthsSeries(E) {
    const P = PER(), out = [];
    const d0 = U.parse(P.start);
    for (let k = 0; k < 12; k++) {
      const y = d0.getFullYear(), m = d0.getMonth() + k;
      const from = som(y, m);
      if (from > P.end) break;
      const s = S.incomeStatement(E, from < P.start ? P.start : from, eom(y, m) > P.end ? P.end : eom(y, m));
      const md = new Date(y, m, 1);
      out.push({ label: new Intl.DateTimeFormat(locale(), { month: 'short' }).format(md), full: monthLabel(md.getFullYear(), md.getMonth()), rev: s.totalRev, exp: s.totalExp, net: s.net });
    }
    return out;
  }
  const chartSub = () => {
    const P = PER(), f = d => new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(U.parse(d));
    return L2('من ', 'From ') + f(P.start) + L2(' إلى ', ' to ') + f(P.end);
  };

  function niceMax(v) {
    if (v <= 0) return 4;
    const raw = v / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    const nfv = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return nfv * mag * 4;
  }

  function chartSVG(data) {
    const rtl = lang === 'ar';
    const W = 640, H = 270, top = 22, bottom = 32, axis = 52, edge = 8;
    const x0 = rtl ? edge : axis, x1 = rtl ? W - axis : W - edge;
    const y0 = H - bottom, yTop = top;
    const max = niceMax(Math.max(1, ...data.map(d => Math.max(d.rev, d.exp))));
    const y = v => y0 - (Math.max(0, v) / max) * (y0 - yTop);
    const gw = (x1 - x0) / data.length;
    const bw = Math.min(24, gw * 0.3);
    let g = '';
    for (let k = 0; k <= 4; k++) {
      const val = max * k / 4, yy = y(val);
      g += `<line x1="${x0}" x2="${x1}" y1="${yy}" y2="${yy}" style="stroke:${k === 0 ? 'var(--axis)' : 'var(--grid)'}" stroke-width="1"/>`;
      g += `<text class="tick" x="${rtl ? x1 + 8 : x0 - 8}" y="${yy + 4}" text-anchor="${rtl ? 'start' : 'end'}">${compact(val)}</text>`;
    }
    const bar = (x, v, color) => {
      const h = y0 - y(v);
      if (h <= 0.5) return '';
      const r = Math.min(4, h, bw / 2), yy = y(v);
      return `<path d="M${x},${y0} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${y0} Z" fill="${color}"/>`;
    };
    data.forEach((d, i) => {
      const c = rtl ? x1 - gw * (i + 0.5) : x0 + gw * (i + 0.5);
      const revX = rtl ? c + 1 : c - 1 - bw;
      const expX = rtl ? c - 1 - bw : c + 1;
      g += bar(revX, d.rev, 'var(--series-rev)') + bar(expX, d.exp, 'var(--series-exp)');
      g += `<text class="tick" x="${c}" y="${y0 + 20}" text-anchor="middle">${esc(d.label)}</text>`;
      g += `<rect class="hit" data-i="${i}" x="${c - gw / 2}" y="${yTop - 10}" width="${gw}" height="${y0 - yTop + 10}" rx="6"/>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('chart.title'))}">${g}</svg>`;
  }

  function chartTable(data) {
    const rows = data.map(d => `<tr><td>${esc(d.full)}</td><td class="num">${money(d.rev)}</td><td class="num">${money(d.exp)}</td><td class="num">${money(d.net)}</td></tr>`).join('');
    return table(`<th>${t('chart.month')}</th><th class="num">${t('kpi.revenue')}</th><th class="num">${t('kpi.expenses')}</th><th class="num">${t('chart.net')}</th>`, rows);
  }

  function bindChart() {
    const wrap = $('chartWrap'), tip = $('tooltip');
    if (!wrap) return;
    const data = monthsSeries(S.ledger());
    wrap.querySelectorAll('.hit').forEach(h => {
      h.addEventListener('mouseenter', () => {
        const d = data[+h.dataset.i];
        tip.innerHTML = `<strong>${esc(d.full)}</strong>
          <div class="tt-row"><span><i style="background:var(--series-rev)"></i>${t('kpi.revenue')}</span>${money(d.rev)}</div>
          <div class="tt-row"><span><i style="background:var(--series-exp)"></i>${t('kpi.expenses')}</span>${money(d.exp)}</div>
          <div class="tt-row" style="margin-top:4px;padding-top:4px;border-top:1px solid var(--border)"><span>${t('chart.net')}</span><b>${money(d.net)}</b></div>`;
        const wr = wrap.getBoundingClientRect(), hr = h.getBoundingClientRect();
        tip.classList.add('show');
        let left = hr.left - wr.left + hr.width / 2 - tip.offsetWidth / 2;
        left = Math.max(0, Math.min(left, wr.width - tip.offsetWidth));
        tip.style.left = left + 'px';
        tip.style.top = Math.max(0, hr.top - wr.top - 6) + 'px';
      });
      h.addEventListener('mouseleave', () => tip.classList.remove('show'));
    });
  }

  function currentQuarter(year, q) {
    const now = new Date();
    year = year || now.getFullYear();
    q = q || Math.floor(now.getMonth() / 3) + 1;
    const m0 = (q - 1) * 3;
    return { year, q, from: som(year, m0), to: eom(year, m0 + 2), deadline: eom(year, m0 + 3), key: year + '-Q' + q };
  }

  /* ---------- Invoices ---------- */
  PAGES.invoices = function () {
    const r = range(period);
    const all = S.state.invoices.filter(i => inRange(i.date, r)).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    let tot = 0, coll = 0, due = 0, over = 0;
    all.forEach(i => { if (i.voided) return; const c = S.invCalc(i), o = S.docOpen('invoice', i); tot += c.total; coll += c.total - o; due += o; if (S.invoiceStatus(i) === 'overdue') over += o; });
    const chips = `<div class="chips">${chip(t('inv.total'), tot)}${chip(t('inv.collected'), coll)}${chip(t('inv.outstanding'), due)}${chip(t('inv.overdueSum'), over)}</div>`;
    const list = ui.invFilter === 'all' ? all : all.filter(i => S.invoiceStatus(i) === ui.invFilter);
    const rows = list.map(i => {
      const c = S.invCalc(i), st = S.invoiceStatus(i), o = S.docOpen('invoice', i), terms = termsText(i, 'invoice');
      return `<tr>
        <td class="ref">${esc(i.number)}</td><td>${i.customerId ? esc(contactName(i.customerId)) : `<span class="muted">${L2('نقدي', 'Cash')}</span>`}</td>
        <td>${esc(tx(i.desc))}<br><span class="muted" style="font-size:12px">${esc(accLabel(i.account))}${i.vatRate ? ' · ' + L2('ضريبة', 'VAT') + ' ' + money(c.vat) : ''}${terms ? ' · ' + esc(terms) : ''}</span></td>
        <td>${dateLabel(i.date)}</td><td>${dateLabel(i.dueDate)}</td>
        <td class="num"><b>${money(c.total)}</b></td><td class="num">${money(c.total - o)}</td><td class="num">${money(o)}</td>
        <td>${badge(st)}</td>
        <td class="actions-cell">${o > 0.004 && i.customerId ? `<button type="button" class="btn btn-ghost btn-sm" data-action="collect" data-id="${i.id}">${t('act.markPaid')}</button>` : ''}
          ${i.voided ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-action="editEntry" data-id="${i.id}:i">${L2('تعديل', 'Edit')}</button>${delBtn(i.id + ':i')}<button type="button" class="btn btn-danger btn-sm" data-action="voidInvoice" data-id="${i.id}">${L2('إلغاء', 'Cancel')}</button>`}</td></tr>`;
    }).join('') || empty(10);
    const toolbar = `<div class="toolbar">${tabs('invFilter', [['all', t('filter.all')], ['paid', t('status.paid')], ['partial', STATUS_TXT.partial()], ['pending', t('status.pending')], ['overdue', t('status.overdue')]], ui.invFilter)}
      <button type="button" class="btn btn-primary" data-action="newInvoice">${t('btn.newInvoice')}</button></div>`;
    return chips + toolbar + card(t('nav.invoices'), table(
      `<th>${t('col.number')}</th><th>${t('col.customer')}</th><th>${t('col.desc')}</th><th>${t('col.date')}</th><th>${t('col.due')}</th>
       <th class="num">${t('col.total')}</th><th class="num">${t('inv.collected')}</th><th class="num">${L2('المتبقي', 'Balance due')}</th><th>${t('col.status')}</th><th></th>`, rows),
      { raw: true, sub: periodText(r) + ' · ' + cur() });
  };

  /* ---------- Expenses ---------- */
  PAGES.expenses = function () {
    const r = range(period);
    const all = S.state.expenses.filter(e => inRange(e.date, r)).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    let total = 0, owed = 0;
    all.forEach(e => { if (e.voided) return; total += S.expCalc(e).total; owed += S.docOpen('bill', e); });
    const chips = `<div class="chips chips-3">${chip(t('exp.total'), total)}${chip(t('exp.unpaidSum'), owed)}${chip(t('exp.count'), all.length, true)}</div>`;

    const byCat = {};
    all.forEach(e => { if (!e.voided) byCat[e.account] = (byCat[e.account] || 0) + e.amount; });
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const maxC = cats.length ? cats[0][1] : 1;
    const bars = cats.map(([code, v]) => `<div class="hbar-row"><span>${esc(accLabel(code))}</span>
      <div class="hbar-track"><div class="hbar-fill" style="width:${(v / maxC * 100).toFixed(1)}%"></div></div>
      <span>${money(v)} <span class="muted">(${total ? Math.round(v / total * 100) : 0}%)</span></span></div>`).join('') || `<p class="muted">${t('empty')}</p>`;

    const list = ui.expFilter === 'all' ? all : all.filter(e => S.expenseStatus(e) === ui.expFilter);
    const rows = list.map(e => {
      const c = S.expCalc(e), st = S.expenseStatus(e), o = S.docOpen('bill', e), terms = termsText(e, 'bill');
      return `<tr>
        <td class="ref">${esc(e.number)}</td><td>${dateLabel(e.date)}</td><td>${esc(e.supplierId ? contactName(e.supplierId) : '—')}</td>
        <td>${esc(tx(e.desc))}<br><span class="muted" style="font-size:12px">${esc(accLabel(e.account))}${terms ? ' · ' + esc(terms) : ''}</span></td>
        <td class="num"><b>${money(c.total)}</b></td>
        <td class="num">${money(c.total - o)}</td><td class="num">${money(o)}</td>
        <td>${expBadge(st)}</td>
        <td class="actions-cell">${o > 0.004 ? `<button type="button" class="btn btn-ghost btn-sm" data-action="pay" data-id="${e.id}">${t('act.pay')}</button>` : ''}
          ${e.voided ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-action="editEntry" data-id="${e.id}:e">${L2('تعديل', 'Edit')}</button>${delBtn(e.id + ':e')}<button type="button" class="btn btn-danger btn-sm" data-action="voidExpense" data-id="${e.id}">${L2('إلغاء', 'Cancel')}</button>`}</td></tr>`;
    }).join('') || empty(9);

    return chips +
      `<div class="toolbar">${tabs('expFilter', [['all', t('filter.all')], ['paid', t('exp.paid')], ['partial', L2('مدفوع جزئياً', 'Part-paid')], ['unpaid', L2('غير مسدد', 'Unpaid')], ['overdue', t('status.overdue')]], ui.expFilter)}
        <button type="button" class="btn btn-primary" data-action="newExpense">${t('exp.new')}</button></div>` +
      card(t('nav.expenses'), table(
        `<th>${t('col.number')}</th><th>${t('col.date')}</th><th>${t('col.supplier')}</th><th>${t('col.desc')}</th>
         <th class="num">${t('col.amount')}</th><th class="num">${L2('المدفوع', 'Paid')}</th><th class="num">${L2('المتبقي', 'Balance due')}</th><th>${t('col.status')}</th><th></th>`, rows),
        { raw: true, sub: periodText(r) + ' · ' + cur() }) +
      (cats.length ? card(t('exp.byCategory'), `<div class="hbars">${bars}</div>`, { sub: periodText(r) + ' · ' + cur() }) : '');
  };

  /* ---------- Journal entries ---------- */
  function journalRows(E) {
    let dr = 0, cr = 0, rows = '';
    E.forEach((e, n) => {
      const g = 'g' + n;
      const lines = e.lines.slice().sort((a, b) => (b.dr > 0) - (a.dr > 0));
      rows += `<tr data-g="${g}" class="entry-head">
        <td>${dateLabel(e.date)}</td><td class="ref">${esc(e.ref)}</td><td colspan="3"><b>${esc(descText(e.desc))}</b></td>
        <td><span class="tag">${e.source === 'void' ? L2('إلغاء', 'Cancellation') : e.opening ? L2('أول المدة', 'Opening') : e.auto ? L2('تلقائي', 'Automatic') : t('src.' + e.source)}</span> ${kindTag(e.kind)}${e.reversedBy ? ` <span class="tag">${L2('معكوس', 'Reversed')}</span>` : ''}${e.reverses ? ` <span class="tag">${L2('قيد عكسي', 'Reversal')}</span>` : ''}</td>
        <td class="actions-cell">${canEdit(e) ? `<button type="button" class="btn btn-ghost btn-sm" data-action="editEntry" data-id="${esc(e.id)}">${L2('تعديل', 'Edit')}</button>${delBtn(e.id)}` : ''}${e.source === 'manual' && !e.reversedBy && !e.reverses && e.kind !== 'closing' && !e.vatSettle ? `<button type="button" class="btn btn-danger btn-sm" data-action="reverseJournal" data-id="${e.docId}">${L2('عكس', 'Reverse')}</button>` : ''}</td></tr>`;
      lines.forEach(l => {
        dr += +l.dr || 0; cr += +l.cr || 0;
        rows += `<tr data-g="${g}"><td></td><td></td>
          <td style="padding-inline-start:${l.cr > 0 ? 48 : 16}px">${l.cr > 0 ? L2('إلى حـ/ ', 'To ') : L2('من حـ/ ', '')}${esc(accName(l.acc))}</td>
          <td class="num">${l.dr ? money(l.dr) : ''}</td><td class="num">${l.cr ? money(l.cr) : ''}</td><td></td><td></td></tr>`;
      });
    });
    return { rows, dr, cr };
  }

  PAGES.journal = function () {
    const r = range(period);
    const E = S.ledger().filter(e => inRange(e.date, r) && (ui.jeFilter === 'all' || e.kind === ui.jeFilter)).reverse();
    const { rows, dr, cr } = journalRows(E);
    const foot = `<tr><td colspan="3">${t('je.totals')} · ${t('je.count', E.length)}</td><td class="num">${money(dr)}</td><td class="num">${money(cr)}</td><td colspan="2"></td></tr>`;
    return agentBox() + `<div class="toolbar">${tabs('jeFilter', [['all', t('filter.all')], ['regular', L2('قيود يومية', 'Daily entries')], ['adjusting', L2('قيود التسوية', 'Adjusting')], ['closing', L2('قيود الإقفال', 'Closing')]], ui.jeFilter)}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-primary" data-action="tplChooser">${L2('+ عملية جديدة (قيد تلقائي)', '+ New operation (automatic entry)')}</button>
          <button type="button" class="btn btn-ghost" data-action="newJournal">${L2('قيد يدوي', 'Manual entry')}</button>
          <button type="button" class="btn btn-ghost btn-icon" data-action="printPage">${icon('print')}${L2('طباعة / PDF', 'Print / PDF')}</button></div></div>` +
      card(t('nav.journal'), table(
        `<th>${t('col.date')}</th><th>${t('col.ref')}</th><th>${t('col.account')} / ${t('col.desc')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th><th>${t('col.source')}</th><th></th>`, rows || empty(7), foot),
        { raw: true, sub: periodText(r) + ' · ' + cur() });
  };

  /** Can this ledger entry be changed? (closing entries, cancellations and reversal pairs cannot) */
  function canEdit(e) {
    if (e.kind === 'closing' || e.source === 'void') return false;
    if (e.source === 'manual') return !e.reversedBy && !e.reverses && !e.vatSettle;
    const [docId, part] = String(e.id).split(':');
    const doc = S.state.invoices.find(x => x.id === docId) || S.state.expenses.find(x => x.id === docId);
    if (!doc || doc.voided) return false;
    if (/^[rp]\d+$/.test(part || '')) { const r = ((doc.receipts || doc.payments) || []).filter(x => !x.initial)[+part.slice(1)]; return !!r && !(+r.interest > 0); }
    return true;
  }

  /* ---------- Operations: everything recorded, changed or cancelled, newest first ---------- */
  const OP_KINDS = {
    sale: ['بيع / إيراد', 'Sale / revenue', 'paid'], purchase: ['شراء / مصروف', 'Purchase / expense', 'overdue'],
    collect: ['تحصيل', 'Collection', 'paid'], pay: ['سداد', 'Payment', 'overdue'], return: ['مردودات ومسموحات', 'Returns & allowances', 'pending'],
    accrual: ['مستحقات', 'Accruals', 'pending'], distribution: ['توزيعات', 'Distributions', 'pending'], capital: ['رأس المال', 'Capital', 'paid'],
    company: ['بدء الشركة', 'Company start', 'paid'], journal: ['قيد يومية', 'Journal entry', 'neutral'], opening: ['أرصدة أول المدة', 'Opening balances', 'neutral'],
    advance: ['دفعة مقدمة', 'Advance', 'pending'], loan: ['قرض', 'Loan', 'neutral'], repay: ['سداد قرض', 'Loan repayment', 'neutral'], asset: ['أصول ثابتة', 'Fixed assets', 'neutral'],
    adjust: ['تسوية', 'Adjustment', 'pending'], closing: ['إقفال', 'Closing', 'neutral'], edit: ['تعديل', 'Edit', 'partial'], delete: ['حذف', 'Deletion', 'overdue'], void: ['إلغاء', 'Cancellation', 'overdue'],
    reverse: ['قيد عكسي', 'Reversal', 'overdue'], contact: ['جهة جديدة', 'New contact', 'neutral'], settings: ['إعدادات', 'Settings', 'neutral'],
  };
  const OP_GROUPS = { sales: ['sale', 'collect'], purchases: ['purchase', 'pay'], other: ['return', 'accrual', 'distribution', 'capital', 'company', 'journal', 'opening', 'advance', 'loan', 'repay', 'asset', 'adjust', 'closing', 'contact', 'settings'], changes: ['edit', 'delete', 'void', 'reverse'] };
  /** The entry an operation points at (for its Edit button). */
  function opTarget(x) {
    if (!x.t || !x.tid) return null;
    if (x.t === 'je') { const j = S.state.journals.find(j => j.id === x.tid); return j ? j.id : null; }
    const doc = (x.t === 'inv' ? S.state.invoices : S.state.expenses).find(d => d.id === x.tid);
    return doc && !doc.voided ? doc.id + (x.t === 'inv' ? ':i' : ':e') : null;
  }
  PAGES.operations = function () {
    const r = range(period);
    const all = (S.state.log || []).filter(x => !x.date || inRange(x.date, r)).slice().reverse();
    const list = ui.opFilter === 'all' ? all : all.filter(x => (OP_GROUPS[ui.opFilter] || []).includes(x.kind));
    const when = s => { if (!s) return '—'; const d = new Date(s); return isNaN(d) ? '—' : `<span class="num" dir="ltr">${U.iso(d)} ${U.pad(d.getHours())}:${U.pad(d.getMinutes())}</span>`; };
    const rows = list.map(x => {
      const k = OP_KINDS[x.kind] || [x.kind, x.kind, 'neutral'];
      const tgt = opTarget(x), e = tgt && S.ledger().find(en => en.id === tgt);
      return `<tr><td>${when(x.at)}</td><td>${dateLabel(x.date)}</td><td><span class="badge ${k[2]}">${esc(L2(k[0], k[1]))}</span></td>
        <td>${esc(lang === 'ar' ? x.ar : (x.en || x.ar))}</td><td class="ref">${esc(x.ref || '')}</td><td class="num">${x.amount != null ? money(x.amount) : ''}</td>
        <td class="actions-cell">${tgt && e && canEdit(e) ? `<button type="button" class="btn btn-ghost btn-sm" data-action="editEntry" data-id="${esc(tgt)}">${L2('تعديل', 'Edit')}</button>${delBtn(tgt)}` : ''}</td></tr>`;
    }).join('') || empty(7);
    const count = k => all.filter(x => (OP_GROUPS[k] || []).includes(x.kind)).length;
    const chips = `<div class="chips">${chip(L2('كل العمليات', 'All operations'), all.length, true)}${chip(L2('مبيعات وتحصيل', 'Sales & collections'), count('sales'), true)}${chip(L2('مشتريات وسداد', 'Purchases & payments'), count('purchases'), true)}${chip(L2('تعديلات وإلغاءات', 'Edits & cancellations'), count('changes'), true)}</div>`;
    return chips + `<div class="toolbar">${tabs('opFilter', [['all', t('filter.all')], ['sales', L2('المبيعات والتحصيل', 'Sales & collections')], ['purchases', L2('المشتريات والسداد', 'Purchases & payments')], ['other', L2('عمليات أخرى', 'Other')], ['changes', L2('التعديلات والإلغاءات', 'Edits & cancellations')]], ui.opFilter)}
        <button type="button" class="btn btn-primary" data-action="tplChooser">${L2('+ عملية جديدة', '+ New operation')}</button></div>` +
      card(L2('سجل العمليات', 'Operations log'), table(
        `<th>${L2('وقت التسجيل', 'Recorded at')}</th><th>${t('col.date')}</th><th>${L2('العملية', 'Operation')}</th><th>${t('col.desc')}</th><th>${t('col.ref')}</th><th class="num">${t('col.amount')}</th><th></th>`, rows),
        { raw: true, sub: periodText(r) + ' · ' + cur() });
  };

  /* ---------- Adjustments & closing ---------- */
  function cycleSteps() {
    return `<div class="steps">${CYCLE.map(s => `<a class="step ${s.when}" href="${s.link}"><span class="step-n">${s.n}</span><span class="step-t">${tx(s.t)}</span><small>${s.when === 'daily' ? L2('يومياً خلال الفترة', 'Daily, during the period') : L2('في نهاية الفترة', 'At period end')}</small></a>`).join('')}</div>`;
  }

  /** Period-end date for adjustments and closing: the end of the chosen period (today for "all"). */
  function closeDefault() {
    const r = range(period);
    return ui.closeDate || r.to || U.today();
  }

  PAGES.period = function () {
    const r = range(period);
    const adj = TPL.LIST.filter(x => x.cat === 'adjust' && !x.hidden).map(x => `<div class="card adj-card">
        <h4>${tx(x.title)}</h4>
        <button type="button" class="btn btn-ghost btn-sm" data-action="tpl" data-id="${x.id}">${L2('تسجيل التسوية', 'Record adjustment')}</button></div>`).join('');

    const asOf = closeDefault();
    const LE = S.ledger();
    const ci = S.closingInfo(LE, asOf);
    const prev = ci.list;
    const summary = ci.method === 'summary';
    const closeBody = prev.length
      ? `<div class="close-grid${summary ? ' four' : ''}">${prev.map((p, i) => `<div data-cap="${esc((i + 1) + '. ' + tx(p.desc))}"><h4>${i + 1}. ${esc(tx(p.desc))}</h4>${entryTable(p.lines)}${p.why ? `<p class="why">${esc(tx(p.why))}</p>` : ''}</div>`).join('')}</div>`
      : `<p class="muted">${L2('لا توجد أرصدة للإقفال', 'Nothing to close')}</p>`;
    // the figures around closing: Income Summary before it is closed, capital before and after
    const fig = (label, v, note) => `<div class="cf-item"><span>${label}</span><b>${money(Math.abs(v))}</b>${note ? `<small>${note}</small>` : ''}</div>`;
    const figures = !prev.length ? '' : summary
      ? `<div class="close-figs">${fig(L2('رصيد ملخص الدخل قبل إقفاله', 'Income Summary before it is closed'), ci.isBal, ci.isBal >= 0 ? L2('دائن = صافي ربح', 'credit = net profit') : L2('مدين = صافي خسارة', 'debit = net loss'))}
          ${fig(L2('المسحوبات (التوزيعات)', 'Drawings (distributions)'), ci.draw, L2('تُقفل في رأس المال مباشرة', 'closed straight to capital'))}
          ${fig(L2('رأس المال قبل الإقفال', 'Capital before closing'), ci.capBefore, '')}
          ${fig(L2('رأس المال بعد الإقفال', 'Capital after closing'), ci.capAfter, L2('= قبل الإقفال + الربح (أو − الخسارة) − المسحوبات', '= before + profit (or − loss) − drawings'))}</div>`
      : `<div class="close-figs">${fig(L2('صافي الربح (الخسارة) قبل الإقفال', 'Net profit (loss) before closing'), ci.profit, ci.profit >= 0 ? L2('ربح', 'profit') : L2('خسارة', 'loss'))}
          ${fig(L2('الأرباح المبقاة قبل الإقفال', 'Retained earnings before closing'), ci.reBefore, '')}
          ${fig(L2('الأرباح المبقاة بعد الإقفال', 'Retained earnings after closing'), ci.reAfter, '')}</div>`;
    const methodSel = `<label class="field" style="max-width:330px"><span class="lbl">${L2('طريقة الإقفال', 'Closing method')}</span>
      <select class="select" data-change="closeMethod">${[['summary', L2('ملخص الدخل ثم رأس المال (منشأة فردية)', 'Income Summary, then Capital (sole proprietorship)')], ['retained', L2('مباشرة إلى الأرباح المبقاة', 'Directly to retained earnings')]]
        .map(([v, l]) => `<option value="${v}"${ci.method === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    const closeCard = card(L2('قيود الإقفال', 'Closing entries') + helpBtn('closing'), `
      <div class="toolbar" style="margin:0 0 12px">${methodSel}<label class="field" style="max-width:220px"><span class="lbl">${L2('تاريخ الإقفال', 'Closing date')}</span><input class="input" type="date" data-change="closeDate" value="${asOf}"></label>
        ${prev.length ? `<button type="button" class="btn btn-primary" data-action="closeRecord">${L2('تسجيل قيود الإقفال', 'Record closing entries')}</button>` : ''}</div>
      ${S.lockDate() ? `<p class="je-status ok" style="margin:0 0 12px">${esc(L2('الفترة مقفلة حتى ' + S.lockDate(), 'Books closed through ' + S.lockDate()))}</p>` : ''}
      ${figures}${closeBody}`);

    // temporary accounts (closed) and permanent accounts (carried forward), as of the closing date
    const cls = S.accountClasses(LE, asOf);
    const clsTable = (rows, cap) => {
      const dr = rows.reduce((s, x) => s + x.dr, 0), cr = rows.reduce((s, x) => s + x.cr, 0);
      return `<div data-cap="${esc(cap)}"><h4 class="form-h" style="margin-top:0">${esc(cap)}</h4>${table(`<th>${t('col.code')}</th><th>${t('col.account')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th>`,
        rows.map(x => `<tr><td class="num">${esc(x.a.code)}</td><td>${esc(accLabel(x.a.code))}</td><td class="num">${x.dr ? money(x.dr) : ''}</td><td class="num">${x.cr ? money(x.cr) : ''}</td></tr>`).join('') || empty(4),
        `<tr><td colspan="2">${t('je.totals')}</td><td class="num">${money(dr)}</td><td class="num">${money(cr)}</td></tr>`)}</div>`;
    };
    const classCard = card(L2('الحسابات المؤقتة والدائمة', 'Temporary and permanent accounts'),
      `<div class="row-even">${clsTable(cls.temp, L2('حسابات مؤقتة (تُقفل)', 'Temporary accounts (closed)'))}${clsTable(cls.perm, L2('حسابات دائمة (أرصدتها تُرحّل للفترة القادمة)', 'Permanent accounts (balances carried forward)'))}</div>`,
      { sub: t('rep.asOf', asOf) + ' · ' + cur() });

    // post-closing trial balance: a preview before posting, or the real one once closing is posted
    const pcTb = S.postClosingTB(LE, asOf, prev);
    const isPreview = prev.length > 0;
    const pcRows = pcTb.rows.map(x => `<tr><td class="num">${esc(x.a.code)}</td><td>${esc(accLabel(x.a.code))}</td><td class="num">${x.dr ? money(x.dr) : ''}</td><td class="num">${x.cr ? money(x.cr) : ''}</td></tr>`).join('') || empty(4);
    const pcCard = `<section class="card"><div class="card-head"><div><h3>${L2('ميزان المراجعة بعد الإقفال', 'Post-closing trial balance')}</h3><div class="sub">${t('rep.asOf', asOf)} · ${cur()}${isPreview ? ' · ' + L2('معاينة', 'Preview') : ''}</div></div>
        ${isPreview ? `<span class="badge pending">${L2('معاينة — قيود الإقفال لم تُرحّل', 'Preview — closing entries not posted')}</span>` : ''}</div>
      ${verdict(pcTb.ok, L2(`مجموع المدين ${fmt(pcTb.dr)} = مجموع الدائن ${fmt(pcTb.cr)}، ولا رصيد في أي حساب مؤقت`, `Debits ${fmt(pcTb.dr)} = credits ${fmt(pcTb.cr)}, and no temporary account keeps a balance`), (pcTb.dr - pcTb.cr) || pcTb.temp)}
      ${table(`<th>${t('col.code')}</th><th>${t('col.account')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th>`, pcRows,
        `<tr><td colspan="2">${t('je.totals')}</td><td class="num">${money(pcTb.dr)}</td><td class="num">${money(pcTb.cr)}</td></tr>`)}</section>`;

    const E = S.ledger().filter(e => inRange(e.date, r) && (e.kind === 'adjusting' || e.kind === 'closing')).reverse();
    const { rows } = journalRows(E);
    const list = card(L2('قيود التسوية والإقفال في الفترة', 'Adjusting & closing entries in the period'), table(
      `<th>${t('col.date')}</th><th>${t('col.ref')}</th><th>${t('col.account')} / ${t('col.desc')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th><th>${t('col.source')}</th><th></th>`, rows || empty(7)),
      { raw: true, sub: periodText(r) + ' · ' + cur() });

    // automatic adjustments from the registers (assets, prepaids, unearned, interest)
    const autos = S.autoAdjustments(asOf);
    const TYPE_TXT = { depr: L2('إهلاك', 'Depreciation'), prepaid: L2('مصروف مقدم', 'Prepaid'), unearned: L2('إيراد مقدم', 'Unearned'), interest: L2('فوائد مستحقة', 'Accrued interest') };
    const autoCard = card(L2('التسويات التلقائية حتى ', 'Automatic adjustments to ') + asOf, autos.length ? table(
      `<th><input type="checkbox" id="autoAll" checked></th><th>${L2('النوع', 'Type')}</th><th>${L2('البيان', 'Item')}</th><th>${L2('القيد', 'Entry')}</th><th class="num">${t('col.amount')}</th>`,
      autos.map(a => `<tr><td><input type="checkbox" class="auto-pick" value="${a.sid}" checked></td><td>${TYPE_TXT[a.type]}</td><td>${esc(a.name)}</td>
        <td style="font-size:12.5px">${L2('من حـ/ ', 'Dr ')}${esc(accLabel(a.lines[0].acc))}<br>${L2('إلى حـ/ ', 'Cr ')}${esc(accLabel(a.lines[1].acc))}</td><td class="num">${money(a.amount)}</td></tr>`).join(''),
      `<tr><td colspan="4">${t('je.totals')}</td><td class="num">${money(autos.reduce((s, a) => s + a.amount, 0))}</td></tr>`)
      + `<div class="card-body" style="padding-top:12px"><button type="button" class="btn btn-primary" data-action="recordAuto">${L2('تسجيل التسويات المحددة', 'Record selected adjustments')}</button></div>`
      : `<div class="card-body muted">${(() => {
          const live = S.state.schedules.filter(s => !s.void && !s.settled && !s.disposed);
          return live.length
            ? L2(`لديك ${live.length} بنداً تُحسب تسوياته تلقائياً (أصول، مقدمات، فوائد)، ولا شيء مستحق منها حتى ${asOf}. غيّر التاريخ إلى نهاية الفترة لرؤيتها.`, `${live.length} items are adjusted automatically (assets, prepaids, interest); nothing is due by ${asOf}. Change the date to the period end to see them.`)
            : L2('تظهر هنا تلقائياً تسويات: إهلاك الأصول المشتراة، المصروفات المقدمة، الإيرادات المقدمة، وفوائد الكمبيالات والقروض — بعد تسجيلها من «شراء / مصروف» أو «بيع / إيراد».', 'Adjustments appear here automatically for assets bought, prepaid expenses, revenue received in advance and interest on notes and loans — once recorded through Purchase / Sale.');
        })()}</div>`,
      { raw: true, sub: L2('تُحسب من سجل الأصول والمهل والفوائد', 'Computed from the asset register, periods and interest'),
        right: `<label class="field" style="max-width:190px"><span class="lbl">${L2('حتى تاريخ', 'Up to')}</span><input class="input" type="date" data-change="closeDate" value="${asOf}"></label>` });

    // error check: automatic rules, plus an AI review on the published page
    const issues = S.audit(asOf);
    const ai = ui.ai || {};
    const aiBody = ai.busy ? `<p class="muted">${L2('جارٍ المراجعة… قد يستغرق دقيقة.', 'Reviewing… this can take a minute.')}</p>`
      : ai.err ? `<p class="check-bad">${esc(ai.err)}</p>`
      : ai.items ? (ai.items.length ? `<ul class="issues">${ai.items.map(x => `<li class="issue ${['error', 'warning', 'info'].includes(x && x.severity) ? x.severity : 'info'}"><span class="dot"></span><span><b>${esc(x && x.title)}</b>${x && x.ref ? ` <span class="tag">${esc(x.ref)}</span>` : ''}<br>${esc(x && x.detail)}${x && x.fix ? `<br><span class="muted">${L2('التصحيح: ', 'Fix: ')}${esc(x.fix)}</span>` : ''}</span></li>`).join('')}</ul>`
        : `<p class="check-ok">${L2('✓ لم يجد الذكاء الاصطناعي أخطاء.', '✓ The AI found no mistakes.')}</p>`) : '';
    const auditCard = card(L2('فحص الأخطاء المحاسبية', 'Accounting error check'),
      (issues.length ? `<ul class="issues">${issues.map(issueLi).join('')}</ul>` : `<p class="check-ok">${L2('✓ لا توجد أخطاء ظاهرة.', '✓ No visible errors.')}</p>`) +
      `<div class="ai-only" style="margin-top:14px;border-top:1px solid var(--border);padding-top:14px"><div class="ai-row"><button type="button" class="btn btn-ghost" data-action="aiReview" ${ai.busy ? 'disabled' : ''}>${L2('مراجعة بالذكاء الاصطناعي', 'Review with AI')}</button></div>${aiBody}</div>`,
      { sub: t('rep.asOf', asOf) });

    return pageBar() + card(L2('الدورة المحاسبية', 'The accounting cycle'), cycleSteps()) +
      autoCard +
      card(L2('التسويات الجردية', 'Adjusting entries') + helpBtn('adjust'), `<div class="adj-grid">${adj}</div>`) +
      closeCard + classCard + pcCard + auditCard + list;
  };

  /* ---------- Chart of accounts ---------- */
  PAGES.accounts = function () {
    const m = S.sums(S.ledger(), null, null);
    let rows = '';
    const groupTxt = a => a.group === 'noncurrent' ? L2('غير متداول', 'Non-current') : a.group === 'current' ? L2('متداول', 'Current') : '';
    const temp = a => ['revenue', 'expense'].includes(a.type) || a.code === '3301';
    S.TYPES.forEach(type => {
      const accs = S.state.accounts.filter(a => a.type === type);
      if (!accs.length) return;
      rows += `<tr data-nosearch><td colspan="7" class="group-row">${t('type.' + type)}</td></tr>`;
      accs.forEach(a => {
        const x = m[a.code];
        const used = !!x;
        const removable = !S.SYSTEM_CODES.has(a.code) && !used;
        rows += `<tr><td class="ref num">${esc(a.code)}</td><td>${esc(accLabel(a.code))}${a.contra ? ` <span class="tag">${L2('مقابل', 'contra')}</span>` : ''}</td>
          <td>${groupTxt(a) || t('type.' + a.type)}</td>
          <td>${S.debitNormal(a) ? t('col.debit') : t('col.credit')} · <span class="muted">${temp(a) ? L2('مؤقت', 'temporary') : L2('دائم', 'permanent')}</span></td>
          <td class="num">${used ? x.n : 0}</td><td class="num">${money(S.balance(a, m))}</td>
          <td class="actions-cell">${removable ? `<button type="button" class="btn btn-danger btn-sm" data-action="delAccount" data-id="${esc(a.code)}">${t('act.delete')}</button>`
            : (S.SYSTEM_CODES.has(a.code) ? `<span class="muted" style="font-size:12px">${t('acc.system')}</span>` : '')}</td></tr>`;
      });
    });
    return `<div class="toolbar"><span></span><button type="button" class="btn btn-primary" data-action="newAccount">${t('acc.new')}</button></div>` +
      card(t('nav.accounts'), table(`<th>${t('col.code')}</th><th>${t('col.name')}</th><th>${t('col.type')}</th><th>${L2('الطبيعة', 'Normal side')}</th><th class="num">${t('col.count')}</th><th class="num">${t('col.balance')} (${cur()})</th><th></th>`, rows), { raw: true });
  };

  /* ---------- Customers & suppliers ---------- */
  PAGES.contacts = function () {
    const kind = ui.ctTab;
    const list = S.state.contacts.filter(c => c.kind === kind);
    // Balances come from the ledger (Debtors / notes, Creditors / notes, advances), so they always agree with those accounts
    const E = S.ledger(), m = S.sums(E, null, null);
    const accs = S.CONTACT_ACCS[kind], advAcc = S.ADVANCE_ACC[kind];
    let assigned = 0, assignedAdv = 0;
    const rows = list.map(c => {
      const docs = E.filter(e => e.contactId === c.id && ['invoice', 'expense', 'manual'].includes(e.source)).length;
      const due = S.contactBalance(c.id, kind), adv = S.contactBalance(c.id, kind, 'advance');
      assigned += due; assignedAdv += adv;
      return `<tr><td><b>${esc(tx(c.name))}</b></td><td><span class="num" dir="ltr">${esc(c.phone || '—')}</span></td><td>${esc(c.email || '—')}</td>
        <td class="num">${docs}</td><td class="num">${money(due)}</td><td class="num">${money(adv)}</td>
        <td class="actions-cell"><button type="button" class="btn btn-ghost btn-sm" data-action="statement" data-id="${c.id}">${L2('كشف حساب', 'Statement')}</button>
          ${due > 0.004 ? `<button type="button" class="btn btn-ghost btn-sm" data-action="${kind === 'customer' ? 'collectFrom' : 'payTo'}" data-id="${c.id}">${kind === 'customer' ? t('act.markPaid') : t('act.pay')}</button>` : ''}
          ${S.contactUsed(c.id) ? '' : `<button type="button" class="btn btn-danger btn-sm" data-action="delContact" data-id="${c.id}">${t('act.delete')}</button>`}</td></tr>`;
    }).join('');
    const ctrl = U.r2(accs.reduce((s, a) => s + S.balOf(a, m), 0)), ctrlAdv = S.balOf(advAcc, m);
    const rest = U.r2(ctrl - assigned);
    const restRow = Math.abs(rest) > 0.004 ? `<tr><td><b>${L2('غير محدد الجهة', 'No contact named')}</b></td><td>—</td><td>—</td><td></td><td class="num">${money(rest)}</td><td class="num">${money(ctrlAdv - assignedAdv)}</td><td></td></tr>` : '';
    const foot = `<tr><td colspan="4">${L2('الإجمالي = رصيد ', 'Total = balance of ') + esc(accs.map(accLabel).join(' + '))}</td><td class="num">${money(ctrl)}</td><td class="num">${money(ctrlAdv)}</td><td></td></tr>`;
    const body = (rows + restRow) || empty(7);
    return `<div class="toolbar">${tabs('ctTab', [['customer', t('ct.customers')], ['supplier', t('ct.suppliers')]], kind)}
      <button type="button" class="btn btn-primary" data-action="newContact">${t('ct.new')}</button></div>` +
      card(kind === 'customer' ? t('ct.customers') : t('ct.suppliers'), table(
        `<th>${t('col.name')}</th><th>${t('col.phone')}</th><th>${t('col.email')}</th><th class="num">${t('ct.docs')}</th><th class="num">${t('ct.due')} (${cur()})</th><th class="num">${L2('دفعات مقدمة', 'Advances')}</th><th></th>`, body, foot), { raw: true });
  };

  /* ---------- Banks & cash ---------- */
  PAGES.banks = function () {
    const E = S.ledger();
    const all = S.sums(E, null, null);
    const cashAccs = S.state.accounts.filter(a => S.CASH_CODES.includes(a.code));
    const total = cashAccs.reduce((s, a) => s + S.balance(a, all), 0);
    // one cash account and the capital it rests on (plus what the owner took out)
    const cards = `<div class="chips chips-3">${chip(accLabel('3101'), S.balOf('3101', all))}${chip(L2('النقدية', 'Cash'), total)}${chip(accLabel('3301'), S.balOf('3301', all))}</div>
      <div class="toolbar"><span></span><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-ghost" data-action="capital">${L2('+ زيادة رأس المال', '+ Add capital')}</button><button type="button" class="btn btn-ghost" data-action="qDist">${L2('+ توزيعات', '+ Distribution')}</button></div></div>`;

    const r = range(period);
    const acc = S.account(ui.bankAcc) || cashAccs[0];
    let bal = r.from ? S.balance(acc, S.sums(E, null, U.addDays(r.from, -1))) : 0;
    let rows = r.from ? `<tr data-nosearch><td>${dateLabel(U.addDays(r.from, -1))}</td><td></td><td><b>${t('rep.opening')}</b></td><td></td><td></td><td class="num"><b>${money(bal)}</b></td></tr>` : '';
    E.filter(e => inRange(e.date, r)).forEach(e => {
      e.lines.filter(l => l.acc === acc.code).forEach(l => {
        bal += (+l.dr || 0) - (+l.cr || 0);
        rows += `<tr><td>${dateLabel(e.date)}</td><td class="ref">${esc(e.ref)}</td><td>${esc(descText(e.desc))}</td>
          <td class="num">${l.dr ? money(l.dr, 'pos') : ''}</td><td class="num">${l.cr ? money(l.cr) : ''}</td><td class="num">${money(bal)}</td></tr>`;
      });
    });
    const sel = cashAccs.length > 1 ? `<div style="display:flex;gap:10px;flex-wrap:wrap">
      <select class="select" data-change="bankAcc">${cashAccs.map(a => `<option value="${a.code}"${a.code === acc.code ? ' selected' : ''}>${esc(accName(a.code))}</option>`).join('')}</select>
      <button type="button" class="btn btn-primary" data-action="transfer">${t('bank.transfer')}</button></div>` : '';
    return cards + card(L2('حركة النقدية', 'Cash movements'), table(
      `<th>${t('col.date')}</th><th>${t('col.ref')}</th><th>${t('col.desc')}</th><th class="num">${t('col.in')}</th><th class="num">${t('col.out')}</th><th class="num">${t('col.balance')}</th>`,
      rows || empty(6)), { raw: true, sub: periodText(r) + ' · ' + cur(), right: sel });
  };

  /* ---------- The accounting equation: a standalone transaction analysis, and the effect of the entries ---------- */
  const EQ_SECS = () => [['A', L2('الأصول', 'Assets')], ['L', L2('الالتزامات', 'Liabilities')], ['E', L2('حقوق الملكية', 'Equity')]];
  const EQ_DEFAULT = () => ({ cols: [
    { id: 'c1', ar: 'النقدية', en: 'Cash', sec: 'A' }, { id: 'c2', ar: 'المدينون', en: 'Accounts receivable', sec: 'A' },
    { id: 'c3', ar: 'المهمات', en: 'Supplies', sec: 'A' }, { id: 'c4', ar: 'المعدات', en: 'Equipment', sec: 'A' },
    { id: 'c5', ar: 'الدائنون', en: 'Accounts payable', sec: 'L' },
    { id: 'c6', ar: 'رأس المال', en: 'Capital', sec: 'E' }, { id: 'c7', ar: 'الإيرادات', en: 'Revenues', sec: 'E' },
    { id: 'c8', ar: 'المصروفات', en: 'Expenses', sec: 'E', neg: true }, { id: 'c9', ar: 'المسحوبات', en: 'Drawings', sec: 'E', neg: true },
  ], rows: [] });
  const eqData = () => { const d = S.state.eqx; return d && Array.isArray(d.cols) && d.cols.length ? JSON.parse(JSON.stringify(d)) : EQ_DEFAULT(); };
  const eqColName = c => c.name || L2(c.ar, c.en) || '—';
  /** Assets, liabilities and equity for one set of values {colId: n}; subtracted columns lower equity. */
  function eqSides(cols, v) {
    let A = 0, Lb = 0, Eq = 0;
    cols.forEach(c => { const n = +v[c.id] || 0; if (c.sec === 'A') A += n; else if (c.sec === 'L') Lb += n; else Eq += c.neg ? -n : n; });
    return { A: U.r2(A), L: U.r2(Lb), E: U.r2(Eq), ok: Math.abs(A - Lb - Eq) < 0.01 };
  }
  /** One row per transaction: its change in every column, and whether Assets = Liabilities + Equity. */
  function eqTable(cols, rows, editable) {
    const secs = EQ_SECS().map(([k, l]) => ({ k, l, cols: cols.filter(c => c.sec === k) })).filter(s => s.cols.length);
    const op = i => secs[i].k === 'A' ? '=' : '+';
    const head = `<tr><th rowspan="2">#</th><th rowspan="2">${L2('العملية', 'Transaction')}</th>${secs.map((s, i) => `<th colspan="${s.cols.length}" class="center eq-sec eq-${s.k}">${esc(s.l)}</th>${i < secs.length - 1 ? `<th rowspan="2" class="eq-op">${op(i)}</th>` : ''}`).join('')}<th rowspan="2" class="center">${L2('متوازن', 'Balanced')}</th>${editable ? '<th rowspan="2"></th>' : ''}</tr>
      <tr>${secs.map(s => s.cols.map(c => `<th class="num">${c.neg ? '(−) ' : ''}${esc(eqColName(c))}</th>`).join('')).join('')}</tr>`;
    const tot = {};
    const cellsOf = (v, edit, rid) => secs.map((s, si) => s.cols.map(c => {
      const val = v[c.id];
      return edit ? `<td class="num"><input class="input eq-in" type="number" step="any" inputmode="decimal" data-eq="cell" data-row="${esc(rid)}" data-col="${esc(c.id)}" data-fkey="eq:${esc(rid)}:${esc(c.id)}" value="${val == null || val === '' ? '' : +val}"></td>`
        : `<td class="num">${val ? money(val) : ''}</td>`;
    }).join('') + (si < secs.length - 1 ? '<td class="eq-op"></td>' : '')).join('');
    const mark = ok => `<td class="center ${ok ? 'check-ok' : 'check-bad'}">${ok ? '✓' : '✗'}</td>`;
    const body = rows.map((r, i) => {
      const v = r.v || {};
      cols.forEach(c => { tot[c.id] = U.r2((tot[c.id] || 0) + (+v[c.id] || 0)); });
      return `<tr><td class="num">${i + 1}</td><td class="eq-desc">${editable ? `<input class="input" data-eq="desc" data-row="${esc(r.id)}" data-fkey="eq:${esc(r.id)}:d" value="${esc(r.desc || '')}" placeholder="${L2('وصف العملية', 'What happened')}">` : esc(r.desc)}</td>
        ${cellsOf(v, editable, r.id)}${mark(eqSides(cols, v).ok)}${editable ? `<td><button type="button" class="icon-btn" data-action="eqDelRow" data-id="${esc(r.id)}" title="${L2('حذف', 'Remove')}">&times;</button></td>` : ''}</tr>`;
    }).join('');
    const T = eqSides(cols, tot);
    const ncol = cols.length + secs.length + 2 + (editable ? 1 : 0);
    const foot = `<tr><td></td><td>${L2('الإجمالي', 'Total')}</td>${cellsOf(tot, false)}${mark(T.ok)}${editable ? '<td></td>' : ''}</tr>`;
    const vd = verdict(T.ok, L2(`الأصول ${fmt(T.A)} = الالتزامات ${fmt(T.L)} + حقوق الملكية ${fmt(T.E)}`, `Assets ${fmt(T.A)} = liabilities ${fmt(T.L)} + equity ${fmt(T.E)}`), T.A - T.L - T.E);
    return vd + `<div class="table-wrap"><table class="eq-table"><thead>${head}</thead><tbody>${body || empty(ncol)}</tbody><tfoot>${foot}</tfoot></table></div>`;
  }
  /** The same analysis built from the ledger: one row per entry, one column per account used. */
  function eqFromLedger(r) {
    const E = S.ledger().filter(e => inRange(e.date, r));
    const used = new Set();
    E.forEach(e => e.lines.forEach(l => used.add(l.acc)));
    const subtract = a => a.type === 'expense' || a.code === '3301';
    const cols = S.state.accounts.filter(a => used.has(a.code)).map(a => ({ id: a.code, name: accLabel(a.code), sec: a.type === 'asset' ? 'A' : a.type === 'liability' ? 'L' : 'E', neg: subtract(a) }));
    const rows = E.map(e => {
      const v = {};
      e.lines.forEach(l => {
        const a = S.account(l.acc); if (!a) return;
        const d = (+l.dr || 0) - (+l.cr || 0);
        v[a.code] = U.r2((v[a.code] || 0) + (a.type === 'asset' || subtract(a) ? d : -d));
      });
      return { id: e.id, desc: e.date + ' · ' + e.ref + ' · ' + descText(e.desc), v };
    });
    return { cols, rows };
  }
  PAGES.equation = function () {
    const tab = ui.eqTab === 'ledger' ? 'ledger' : 'manual';
    const formula = `<section class="card eq-formula no-export"><div class="eq-big"><span class="eq-A">${L2('الأصول', 'Assets')}</span><b>=</b><span class="eq-L">${L2('الالتزامات', 'Liabilities')}</span><b>+</b><span class="eq-E">${L2('حقوق الملكية', 'Equity')}</span>${helpBtn('equation')}</div>
      <div class="eq-small">${L2('حقوق الملكية = رأس المال + الإيرادات − المصروفات − المسحوبات', 'Equity = Capital + Revenues − Expenses − Drawings')}</div></section>`;
    const bar = pageBar(tabs('eqTab', [['manual', L2('تمرين مستقل', 'Standalone exercise')], ['ledger', L2('أثر القيود', 'Effect of journal entries')]], tab));
    if (tab === 'ledger') {
      const r = range(period), x = eqFromLedger(r);
      return bar + formula + card(L2('أثر القيود على المعادلة', 'Effect of the journal entries on the equation'), eqTable(x.cols, x.rows, false),
        { raw: true, sub: periodText(r) + ' · ' + cur() + ' · ' + L2('المصروفات والمسحوبات تُطرح من حقوق الملكية', 'Expenses and drawings are subtracted from equity') });
    }
    const d = eqData();
    return bar + formula + card(L2('تحليل العمليات', 'Transaction analysis'), eqTable(d.cols, d.rows, true),
      { raw: true, sub: L2('اكتب أثر كل عملية على كل بند (+ زيادة، − نقص). يُحفظ مع بيانات الشركة.', 'Enter each transaction\'s effect on every item (+ increase, − decrease). Saved with the company\'s data.'),
        right: `<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-ghost btn-sm" data-action="eqCols">${L2('تعديل الأعمدة', 'Edit columns')}</button><button type="button" class="btn btn-primary btn-sm" data-action="eqAddRow">${L2('＋ إضافة عملية', '＋ Add transaction')}</button></div>` });
  };
  function eqColsForm() {
    const d = eqData(), n = d.cols.length;
    const row = (c, i) => `<div class="eqc-row">
      <input class="input" name="n_${i}" value="${esc(c ? eqColName(c) : '')}" placeholder="${L2('عمود جديد…', 'New column…')}">
      <select class="select" name="s_${i}">${EQ_SECS().map(([k, l]) => `<option value="${k}"${(c ? c.sec : 'A') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <label class="check"><input type="checkbox" name="neg_${i}"${c && c.neg ? ' checked' : ''}> ${L2('يُطرح', 'Subtracted')}</label>
      ${c ? `<label class="check"><input type="checkbox" name="del_${i}"> ${L2('حذف', 'Remove')}</label>` : '<span></span>'}</div>`;
    openModal({
      title: L2('تعديل الأعمدة', 'Edit columns'), wide: true, submit: L2('حفظ', 'Save'),
      body: `<p class="muted" style="margin:0 0 10px;font-size:13px">${L2('لكل عمود اسمه وقسمه في المعادلة. «يُطرح» لبنود تُطرح من حقوق الملكية (المصروفات والمسحوبات). اكتب في السطرين الأخيرين لإضافة أعمدة.', 'Each column has a name and a section. "Subtracted" is for items taken off equity (expenses, drawings). Use the last two rows to add columns.')}</p>
        <div class="eqc-list">${d.cols.map(row).join('')}${row(null, n)}${row(null, n + 1)}</div>`,
      handler: fd => {
        const cols = [];
        for (let i = 0; i < n + 2; i++) {
          const old = d.cols[i], name = (fd.get('n_' + i) || '').trim();
          if (old && fd.get('del_' + i)) continue;
          if (!old && !name) continue;
          const c = old ? { ...old } : { id: 'c' + U.uid() };
          if (name && (!old || name !== eqColName(old))) c.name = name;
          c.sec = fd.get('s_' + i) || 'A';
          c.neg = !!fd.get('neg_' + i) && c.sec === 'E';
          cols.push(c);
        }
        if (!cols.length) return L2('أبقِ عموداً واحداً على الأقل', 'Keep at least one column');
        d.cols = cols;
        d.rows.forEach(r => Object.keys(r.v || {}).forEach(k => { if (!cols.some(c => c.id === k)) delete r.v[k]; }));
        S.setTool('eqx', d);
        toast(t('set.saved'));
      },
    });
  }
  /** Re-draw the page after an inline change, keeping the cursor in the field it moved to. */
  function renderKeep() {
    setTimeout(() => {
      const a = document.activeElement, key = a && a.dataset ? a.dataset.fkey : null;
      render();
      if (key) { const el = [...view.querySelectorAll('[data-fkey]')].find(x => x.dataset.fkey === key); if (el) { el.focus(); try { el.select(); } catch (e) { /* not selectable */ } } }
    }, 0);
  }

  /* ---------- Inventory costing (perpetual) and lower of cost or market ---------- */
  const INV_M = () => [['fifo', L2('الوارد أولاً صادر أولاً (FIFO)', 'First-in, first-out (FIFO)')], ['avg', L2('المتوسط المرجح المتحرك', 'Moving weighted average')], ['lifo', L2('الوارد أخيراً صادر أولاً (LIFO)', 'Last-in, first-out (LIFO)')]];
  const invData = () => { const d = S.state.inv; return d ? JSON.parse(JSON.stringify(d)) : { method: 'fifo', item: '', begin: { qty: 0, cost: 0 }, moves: [] }; };
  const invMethod = d => ['fifo', 'avg', 'lifo'].includes(d.method) ? d.method : 'fifo';
  const qty = n => `<span class="num" dir="ltr">${(+n || 0).toLocaleString(locale(), { maximumFractionDigits: 4 })}</span>`;
  function invCardTable(c) {
    const head = `<tr><th rowspan="2">${t('col.date')}</th><th rowspan="2">${t('col.desc')}</th><th colspan="3" class="center">${L2('الوارد', 'In')}</th><th colspan="3" class="center">${L2('الصادر (تكلفة المبيعات)', 'Out (cost of goods sold)')}</th><th colspan="3" class="center">${L2('الرصيد', 'Balance')}</th><th rowspan="2"></th></tr>
      <tr>${[0, 1, 2].map(() => `<th class="num">${L2('الكمية', 'Qty')}</th><th class="num">${L2('التكلفة', 'Unit cost')}</th><th class="num">${L2('الإجمالي', 'Total')}</th>`).join('')}</tr>`;
    let body = '';
    c.rows.forEach(r => {
      const outs = r.out || [], lays = r.bal.layers, n = Math.max(1, outs.length, lays.length);
      for (let k = 0; k < n; k++) {
        const o = outs[k], L = lays[k];
        body += `<tr class="${r.bad ? 'inv-bad' : ''}">
          <td>${k || r.kind === 'begin' ? '' : dateLabel(r.date)}</td><td>${k ? '' : esc(tx(r.desc))}${!k && r.bad ? ` <span class="badge overdue">${L2('يتجاوز المتاح', 'Exceeds stock')}</span>` : ''}</td>
          <td class="num">${!k && r.inQ ? qty(r.inQ) : ''}</td><td class="num">${!k && r.inQ ? money(r.inC) : ''}</td><td class="num">${!k && r.inQ ? money(r.inT) : ''}</td>
          <td class="num">${o ? qty(o.qty) : (!k && r.bad ? qty(r.outQ) : '')}</td><td class="num">${o ? money(o.cost) : ''}</td><td class="num">${o ? money(o.total) : ''}</td>
          <td class="num">${L ? qty(L.qty) : (!k ? qty(0) : '')}</td><td class="num">${L ? money(L.cost) : ''}</td><td class="num">${L ? money(lays.length === 1 ? r.bal.value : L.qty * L.cost) : (!k ? money(0) : '')}</td>
          <td class="actions-cell">${!k && r.id ? `<button type="button" class="icon-btn" data-action="invDel" data-id="${esc(r.id)}" title="${L2('حذف الحركة', 'Remove the movement')}">&times;</button>` : ''}</td></tr>`;
      }
      if (outs.length > 1 || lays.length > 1) body += `<tr class="subtotal"><td></td><td>${L2('المجموع', 'Total')}</td><td></td><td></td><td></td><td class="num">${outs.length ? qty(r.outQ) : ''}</td><td></td><td class="num">${outs.length ? money(r.outT) : ''}</td><td class="num">${qty(r.bal.qty)}</td><td></td><td class="num">${money(r.bal.value)}</td><td></td></tr>`;
    });
    return `<div class="table-wrap"><table class="inv-table"><thead>${head}</thead><tbody>${body || empty(12)}</tbody></table></div>`;
  }
  const lcmItems = () => (S.state.lcm && Array.isArray(S.state.lcm.items) ? S.state.lcm.items : []);
  function lcmCalc(items) {
    let cost = 0, market = 0, lower = 0;
    const rows = items.map(x => {
      const c = U.r2((+x.qty || 0) * (+x.cost || 0)), m = U.r2((+x.qty || 0) * (+x.market || 0)), l = Math.min(c, m);
      cost += c; market += m; lower += l;
      return { ...x, tc: c, tm: m, low: l };
    });
    cost = U.r2(cost); market = U.r2(market); lower = U.r2(lower);
    const total = Math.min(cost, market);
    return { rows, cost, market, lower, item: { value: lower, down: U.r2(cost - lower) }, total: { value: total, down: U.r2(cost - total) } };
  }
  PAGES.inventory = function () {
    const d = invData(), method = invMethod(d);
    const c = S.invCard(d, method);
    const m = S.sums(S.ledger(), null, null);
    const setup = `<div class="inv-setup">
        ${fldDiv(L2('طريقة التكلفة', 'Costing method'), `<select class="select" data-change="invMethod">${INV_M().map(([v, l]) => `<option value="${v}"${v === method ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`)}
        ${fldDiv(L2('الصنف (اختياري)', 'Item (optional)'), `<input class="input" data-change="invItem" data-fkey="inv:item" value="${esc(d.item || '')}">`)}
        ${fldDiv(L2('بضاعة أول المدة: الكمية', 'Beginning inventory: units'), `<input class="input" type="number" min="0" step="any" inputmode="decimal" data-change="invBeginQ" data-fkey="inv:bq" value="${+d.begin.qty || ''}">`)}
        ${fldDiv(L2('تكلفة الوحدة أول المدة', 'Beginning unit cost'), `<input class="input" type="number" min="0" step="any" inputmode="decimal" data-change="invBeginC" data-fkey="inv:bc" value="${+d.begin.cost || ''}">`)}</div>
      <div class="inv-actions"><button type="button" class="btn btn-primary btn-sm" data-action="invAdd" data-id="buy">${L2('＋ شراء (وارد)', '＋ Purchase (in)')}</button><button type="button" class="btn btn-primary btn-sm" data-action="invAdd" data-id="sell">${L2('＋ بيع (صادر)', '＋ Sale (out)')}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="invSample">${L2('بيانات تجريبية', 'Sample data')}</button>${S.state.inv ? `<button type="button" class="btn btn-danger btn-sm" data-action="invClear">${L2('مسح البطاقة', 'Clear the card')}</button>` : ''}</div>`;
    const qv = (label, x) => `<div class="card chip"><span>${label}</span><strong>${money(x.value)} <small class="muted">${cur()}</small></strong><small class="muted">${qty(x.qty)} ${L2('وحدة', 'units')}</small></div>`;
    const chips = `<div class="chips chips-3">${qv(L2('البضاعة المتاحة للبيع', 'Goods available for sale'), c.avail)}${qv(L2('تكلفة البضاعة المباعة', 'Cost of goods sold'), c.cogs)}${qv(L2('مخزون آخر المدة', 'Ending inventory'), c.end)}</div>`;
    const cardHtml = card(L2('بطاقة المخزون', 'Inventory card') + (d.item ? ' — ' + esc(d.item) : '') + helpBtn('inventory'),
      setup + (c.error ? `<div class="je-status bad">${esc(L2(c.error.ar, c.error.en))}</div>` : '') + invCardTable(c) +
      `<p class="muted" style="margin-top:10px;font-size:12.5px">${L2('رصيد حساب المخزون في الدفاتر: ', 'Inventory account balance in the books: ')}${money(S.balOf('1150', m))} ${cur()}</p>`,
      { sub: (INV_M().find(x => x[0] === method) || [])[1] + ' · ' + L2('الجرد المستمر', 'perpetual') + ' · ' + cur() });
    const cmp = ['fifo', 'avg', 'lifo'].map(k => ({ k, c: S.invCard(d, k) }));
    const cmpCard = card(L2('مقارنة الطرق الثلاث', 'The three methods compared'), table(
      `<th>${L2('الطريقة', 'Method')}</th><th class="num">${L2('البضاعة المتاحة للبيع', 'Goods available for sale')}</th><th class="num">${L2('تكلفة البضاعة المباعة', 'Cost of goods sold')}</th><th class="num">${L2('مخزون آخر المدة', 'Ending inventory')}</th>`,
      cmp.map(({ k, c: x }) => `<tr${k === method ? ' class="subtotal"' : ''}><td>${esc(INV_M().find(y => y[0] === k)[1])}</td><td class="num">${money(x.avail.value)}</td><td class="num">${money(x.cogs.value)}</td><td class="num">${money(x.end.value)}</td></tr>`).join(''))
      + `<p class="cmp-note">${L2('عند ارتفاع الأسعار: FIFO يعطي أقل تكلفة للبضاعة المباعة وأعلى مخزون آخر المدة وأعلى ربح، وLIFO العكس، والمتوسط بينهما. (LIFO غير مسموح به في المعايير الدولية IFRS المطبقة في المملكة.)', 'When prices are rising, FIFO gives the lowest cost of goods sold and the highest ending inventory and profit; LIFO does the opposite; the average is in between. (LIFO is not allowed under IFRS, which Saudi Arabia applies.)')}</p>`,
      { raw: true, sub: cur() });
    // lower of cost or market
    const L = lcmCalc(lcmItems());
    const lrows = L.rows.map(x => `<tr>
        <td><input class="input" data-lcm="name" data-id="${esc(x.id)}" data-fkey="lcm:${esc(x.id)}:n" value="${esc(x.name || '')}" placeholder="${L2('الصنف', 'Item')}"></td>
        ${['qty', 'cost', 'market'].map(f => `<td class="num"><input class="input eq-in" type="number" min="0" step="any" inputmode="decimal" data-lcm="${f}" data-id="${esc(x.id)}" data-fkey="lcm:${esc(x.id)}:${f}" value="${x[f] === '' || x[f] == null ? '' : +x[f]}"></td>`).join('')}
        <td class="num">${money(x.tc)}</td><td class="num">${money(x.tm)}</td><td class="num"><b>${money(x.low)}</b></td>
        <td><button type="button" class="icon-btn" data-action="lcmDel" data-id="${esc(x.id)}" title="${L2('حذف', 'Remove')}">&times;</button></td></tr>`).join('') || empty(9);
    const lcmCard = card(L2('الأقل من التكلفة أو السوق', 'Lower of cost or market') + helpBtn('lcm'),
      table(`<th>${L2('الصنف', 'Item')}</th><th class="num">${L2('الكمية', 'Qty')}</th><th class="num">${L2('تكلفة الوحدة', 'Unit cost')}</th><th class="num">${L2('سعر السوق للوحدة', 'Unit market price')}</th><th class="num">${L2('إجمالي التكلفة', 'Total cost')}</th><th class="num">${L2('إجمالي السوق', 'Total market')}</th><th class="num">${L2('الأقل', 'Lower')}</th><th></th>`,
        lrows, `<tr><td colspan="4">${L2('الإجمالي', 'Total')}</td><td class="num">${money(L.cost)}</td><td class="num">${money(L.market)}</td><td class="num">${money(L.lower)}</td><td></td></tr>`) +
      `<div class="card-body"><div class="lcm-sum">
          <div><b>${L2('لكل صنف على حدة', 'Item by item')}</b><span>${L2('قيمة المخزون', 'Inventory value')}: ${money(L.item.value)}</span><span>${L2('التخفيض', 'Write-down')}: <b>${money(L.item.down)}</b></span></div>
          <div><b>${L2('على الإجمالي', 'On the total')}</b><span>${L2('قيمة المخزون', 'Inventory value')}: ${money(L.total.value)}</span><span>${L2('التخفيض', 'Write-down')}: <b>${money(L.total.down)}</b></span></div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button type="button" class="btn btn-ghost btn-sm" data-action="lcmAdd">${L2('＋ صنف', '＋ Item')}</button>
          ${L.item.down > 0.004 || L.total.down > 0.004 ? `<button type="button" class="btn btn-primary btn-sm" data-action="lcmEntry">${L2('تجهيز قيد التخفيض', 'Prepare the write-down entry')}</button>` : ''}</div></div>`,
      { raw: true, sub: cur() });
    return pageBar() + chips + cardHtml + cmpCard + lcmCard;
  };
  function invMoveForm(type) {
    const d = invData();
    openModal({
      title: type === 'buy' ? L2('شراء (وارد) في بطاقة المخزون', 'Purchase (in) on the inventory card') : L2('بيع (صادر) من بطاقة المخزون', 'Sale (out) from the inventory card'), submit: L2('إضافة', 'Add'),
      body: `<div class="form-grid">${fld(t('f.date') + ' *', inp('date', 'date', U.today(), 'required'))}${fld(L2('البيان (اختياري)', 'Description (optional)'), inp('desc'))}
        ${fld(L2('الكمية', 'Quantity') + ' *', inp('qty', 'number', '', 'min="0" step="any" inputmode="decimal"'))}
        ${type === 'buy' ? fld(L2('تكلفة الوحدة', 'Unit cost') + ' *', inp('cost', 'number', '', NUM)) : ''}</div>
        <p class="muted" id="invNote" style="margin-top:10px"></p>`,
      init: b => {
        if (type !== 'sell') return;
        const upd = () => {
          const q = nOf(b, 'qty'), x = q > 0 ? S.invCostFor(d, invMethod(d), q, vOf(b, 'date')) : null;
          b.querySelector('#invNote').textContent = !x ? '' : x.error ? L2(x.error.ar, x.error.en) : L2('تكلفة هذا البيع بالطريقة المختارة: ', 'Cost of this sale with the chosen method: ') + fmt(x.cost);
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd);
      },
      handler: (fd, b) => {
        const q = nOf(b, 'qty'), date = fd.get('date');
        if (!date) return t('err.required');
        if (!(q > 0)) return L2('أدخل الكمية', 'Enter the quantity');
        if (type === 'buy' && (vOf(b, 'cost') === '' || nOf(b, 'cost') < 0)) return L2('أدخل تكلفة الوحدة', 'Enter the unit cost');
        const desc = (fd.get('desc') || '').trim();
        const mv = { id: U.uid(), date, type, qty: q };
        if (type === 'buy') mv.cost = nOf(b, 'cost');
        if (desc) mv.desc = desc;
        d.moves.push(mv);
        S.setTool('inv', d);   // refused, with the reason, if a sale is larger than the units on hand
        toast(t('set.saved'));
      },
    });
  }
  function lcmEntryForm() {
    const L = lcmCalc(lcmItems());
    const asOf = closeDefault();
    openModal({
      title: L2('قيد تخفيض المخزون (الأقل من التكلفة أو السوق)', 'Inventory write-down (lower of cost or market)'), wide: true, submit: L2('تسجيل القيد', 'Record entry'),
      body: `<div class="form-grid">
        ${fldDiv(L2('أساس التطبيق', 'Applied'), pills('basis', [['item', L2('لكل صنف: ', 'Item by item: ') + fmt(L.item.down)], ['total', L2('على الإجمالي: ', 'On the total: ') + fmt(L.total.down)]], L.item.down > 0.004 ? 'item' : 'total'), true)}
        ${fld(t('f.date') + ' *', inp('date', 'date', asOf, 'required'))}</div><div id="lcmPv"></div>`,
      init: b => {
        const upd = () => {
          const amt = vOf(b, 'basis') === 'total' ? L.total.down : L.item.down;
          const bal = S.balOf('1150', S.sums(S.ledger(), null, vOf(b, 'date') || null));
          const lines = [{ acc: '5001', dr: amt, cr: 0 }, { acc: '1150', dr: 0, cr: amt }];
          b.querySelector('#lcmPv').innerHTML = amt > 0.004 ? `<h4 class="form-h">${L2('معاينة القيد', 'Entry preview')}</h4>${entryTable(lines)}${eqEffect(lines)}` +
            (amt > bal + 0.004 ? `<div class="je-status bad">${L2('التخفيض أكبر من رصيد المخزون في الدفاتر بهذا التاريخ (' + fmt(bal) + ')', 'The write-down exceeds the inventory balance in the books on that date (' + fmt(bal) + ')')}</div>` : '')
            : `<div class="je-status ok">${L2('لا تخفيض بهذا الأساس: السوق ليس أقل من التكلفة.', 'No write-down on this basis: market is not below cost.')}</div>`;
          $('modalSubmit').disabled = !(amt > 0.004) || amt > bal + 0.004;
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        const basis = vOf(b, 'basis') === 'total' ? 'total' : 'item';
        const amt = basis === 'total' ? L.total.down : L.item.down;
        const bal = S.balOf('1150', S.sums(S.ledger(), null, fd.get('date') || null));
        if (amt > bal + 0.004) return L2('التخفيض أكبر من رصيد المخزون في الدفاتر بهذا التاريخ', 'The write-down exceeds the inventory balance in the books on that date');
        S.addLcmWriteDown(fd.get('date'), amt, basis);
        toast(t('je.saved'));
      },
    });
  }
  function invSampleData() {
    const P = PER(), at = n => U.addDays(P.start, n);
    return { method: invMethod(invData()), item: L2('صنف (مثال)', 'Item (example)'), begin: { qty: 100, cost: 10 }, moves: [
      { id: U.uid(), date: at(9), type: 'buy', qty: 200, cost: 11 }, { id: U.uid(), date: at(14), type: 'sell', qty: 150 },
      { id: U.uid(), date: at(35), type: 'buy', qty: 150, cost: 12 }, { id: U.uid(), date: at(50), type: 'sell', qty: 200 },
      { id: U.uid(), date: at(68), type: 'buy', qty: 100, cost: 13 }, { id: U.uid(), date: at(83), type: 'sell', qty: 120 }] };
  }

  /* ---------- Financial reports ---------- */
  const REP_TABS = () => [
    ['income', t('rep.income')], ['balance', t('rep.balance')], ['equity', L2('التغير في حقوق الملكية', 'Changes in equity')],
    ['cashflow', L2('التدفقات النقدية', 'Cash flows')], ['trial', t('rep.trial')], ['worksheet', L2('ورقة العمل', 'Worksheet')], ['ledger', t('rep.ledger')],
  ];

  function stmt(title, sub, rows, after, vd) {
    return `<section class="card statement">
      <div class="statement-title"><h3>${esc(tx(S.state.org))}</h3><p class="stmt-name">${title}</p><p>${sub} · ${cur()}</p></div>
      ${vd || ''}<div class="table-wrap"><table><tbody>${rows}</tbody></table></div>${after || ''}</section>`;
  }
  /** Every statement says plainly whether it balances, and how that was checked. */
  const verdict = (ok, detail, diff) => `<div class="verdict ${ok ? 'ok' : 'bad'}"><b>${ok ? L2('✓ القائمة متوازنة', '✓ The statement balances') : L2('✗ القائمة غير متوازنة', '✗ The statement does not balance')}</b>
    <span>${detail}${!ok && diff != null ? ' — ' + L2('الفرق: ', 'difference: ') + money(Math.abs(diff)) : ''}</span></div>`;
  const near = (a, b) => Math.abs(a - b) < 0.01;
  const nz = rows => rows.filter(x => Math.abs(x.v) > 0.004);
  const line = (label, v, cls) => `<tr class="${cls || ''}"><td class="${cls ? '' : 'indent'}">${label}</td><td class="num">${money(v)}</td></tr>`;
  const group = label => `<tr class="group"><td colspan="2">${label}</td></tr>`;
  const check = (ok, okTxt, badTxt) => `<p class="${ok ? 'check-ok' : 'check-bad'}" style="padding:14px 20px">${ok ? okTxt : badTxt}</p>`;

  function incomeReport(E, r) {
    const s = S.incomeStatement(E, r.from, r.to);
    let rows = '';
    if (s.hasTrading) {
      rows += group(L2('المبيعات', 'Sales')) +
        line(accLabel('4501'), s.sales) + line(L2('(−) ', '(−) ') + accLabel('4502'), -s.returns) + line(L2('(−) ', '(−) ') + accLabel('4503'), -s.discounts) +
        line(L2('صافي المبيعات', 'Net sales'), s.netSales, 'subtotal') +
        line(L2('(−) تكلفة البضاعة المباعة', '(−) Cost of goods sold'), -s.cogs) +
        line(L2('مجمل الربح', 'Gross profit'), s.gross, 'subtotal');
    }
    rows += group(s.hasTrading ? L2('(+) الإيرادات الأخرى', '(+) Other revenue') : t('type.revenue')) +
      (nz(s.otherRev).map(x => line(esc(accName(x.a.code)), x.v)).join('') || line('—', 0)) +
      line(s.hasTrading ? L2('إجمالي الإيرادات الأخرى', 'Total other revenue') : t('rep.totalRevenue'), s.totalOther, 'subtotal') +
      group(s.hasTrading ? L2('(−) المصروفات الأخرى (التشغيلية)', '(−) Other (operating) expenses') : t('type.expense')) +
      (nz(s.opExp).map(x => line(esc(accName(x.a.code)), x.v)).join('') || line('—', 0)) +
      line(s.hasTrading ? L2('إجمالي المصروفات الأخرى', 'Total other expenses') : t('rep.totalExpenses'), s.totalOpExp, 'subtotal') +
      line(s.net >= 0 ? t('rep.netProfit') : t('rep.netLoss'), s.net, 'grand');
    const margin = s.totalRev ? (s.net / s.totalRev * 100) : 0;
    rows += `<tr data-nosearch><td class="muted">${t('rep.margin')}</td><td class="num muted" dir="ltr">${margin.toFixed(1)}%</td></tr>`;
    // check: the net result equals revenues − expenses taken straight from the account balances
    const m = S.sums(E, r.from, r.to, e => e.kind !== 'closing');
    let fromAccounts = 0;
    S.state.accounts.forEach(a => { const x = m[a.code]; if (!x) return; if (a.type === 'revenue' || a.type === 'expense') fromAccounts += x.cr - x.dr; });
    fromAccounts = U.r2(fromAccounts);
    const ok = near(s.net, fromAccounts) && near(s.totalRev - s.totalExp, s.net);
    return stmt(t('rep.incomeTitle'), periodText(r), rows, '',
      verdict(ok, L2(`صافي ${s.net >= 0 ? 'الربح' : 'الخسارة'} = الإيرادات ${fmt(s.totalRev)} − المصروفات ${fmt(s.totalExp)} = ${fmt(s.net)}، ويطابق أرصدة حسابات الإيرادات والمصروفات`,
        `Net result = revenues ${fmt(s.totalRev)} − expenses ${fmt(s.totalExp)} = ${fmt(s.net)}, matching the revenue and expense account balances`), s.net - fromAccounts));
  }

  function balanceReport(E, r) {
    const asOf = r.to || U.today();
    const b = S.balanceSheet(E, asOf, r.from);
    const lines = list => nz(list).map(x => line(esc(accName(x.a.code)), x.v)).join('') || line('—', 0);
    const rows =
      group(L2('الأصول المتداولة', 'Current assets')) + lines(b.assetCur) + line(L2('إجمالي الأصول المتداولة', 'Total current assets'), b.totACur, 'subtotal') +
      group(L2('الأصول غير المتداولة', 'Non-current assets')) + lines(b.assetNon) + line(L2('إجمالي الأصول غير المتداولة', 'Total non-current assets'), b.totANon, 'subtotal') +
      line(t('rep.totalAssets'), b.totA, 'grand') +
      group(L2('الالتزامات المتداولة', 'Current liabilities')) + lines(b.liabCur) + line(L2('إجمالي الالتزامات المتداولة', 'Total current liabilities'), b.totLCur, 'subtotal') +
      group(L2('الالتزامات غير المتداولة', 'Non-current liabilities')) + lines(b.liabNon) + line(L2('إجمالي الالتزامات غير المتداولة', 'Total non-current liabilities'), b.totLNon, 'subtotal') +
      line(t('rep.totalLiabilities'), b.totL, 'subtotal') +
      group(t('type.equity')) + (b.method === 'summary'
        // sole proprietorship: capital at start + investments + net profit − drawings = capital at end (no retained earnings)
        ? line(L2('رأس المال أول الفترة', 'Capital – beginning of period'), b.own.capBegin) +
          (Math.abs(b.own.invest) > 0.004 ? line(L2('(+) استثمارات المالك في الفترة', '(+) Owner investments in the period'), b.own.invest) : '') +
          line(L2('(+) صافي ربح (خسارة) الفترة', '(+) Net profit (loss) for the period'), b.own.profit) +
          line(L2('(−) المسحوبات (التوزيعات)', '(−) Drawings (distributions)'), -b.own.dist) +
          line(L2('رأس المال آخر الفترة', 'Capital – end of period'), b.own.capEnd, 'subtotal') +
          nz(b.otherEq).map(x => line(esc(accName(x.a.code)), x.v)).join('')
        : line(accLabel('3101'), b.capital) + nz(b.otherEq).map(x => line(esc(accName(x.a.code)), x.v)).join('') +
          line(L2('الأرباح المبقاة أول الفترة', 'Retained earnings – beginning'), b.reBegin) +
          line(L2('(+) صافي ربح (خسارة) الفترة', '(+) Net profit (loss) for the period'), b.profit) +
          line(L2('(−) التوزيعات', '(−) Distributions'), -b.dist)) +
      line(t('rep.totalEquity'), b.totE, 'subtotal') +
      line(t('rep.totalLE'), b.totL + b.totE, 'grand');
    return stmt(t('rep.balanceTitle'), t('rep.asOf', asOf), rows, '',
      verdict(b.ok, L2(`الأصول ${fmt(b.totA)} = الالتزامات ${fmt(b.totL)} + حقوق الملكية ${fmt(b.totE)}`, `Assets ${fmt(b.totA)} = liabilities ${fmt(b.totL)} + equity ${fmt(b.totE)}`), b.totA - b.totL - b.totE));
  }

  function equityReport(E, r) {
    const to = r.to || U.today();
    const q = S.equityChanges(E, r.from, to);
    if (q.method === 'summary') {
      // sole proprietorship: one column, capital at start + investments + net profit − drawings = capital at end
      const rows = line(L2('رأس المال أول الفترة', 'Capital at start of period'), q.capBegin, 'group-plain') +
        line(L2('(+) استثمارات إضافية من المالك', '(+) Additional owner investment'), q.invest) +
        line(L2('(+) صافي ربح (خسارة) الفترة', '(+) Net profit (loss) for the period'), q.profit) +
        line(L2('(−) المسحوبات (التوزيعات)', '(−) Drawings (distributions)'), -q.dist) +
        line(L2('رأس المال آخر الفترة', 'Capital at end of period'), q.capEnd, 'grand');
      const bsS = S.balanceSheet(E, to, r.from);
      const ownE = U.r2(q.capEnd + bsS.otherEq.reduce((s, x) => s + x.v, 0));
      const sumOk = near(U.r2(q.capBegin + q.invest + q.profit - q.dist), q.capEnd) && near(ownE, bsS.totE);
      const vdS = verdict(sumOk, L2(`${fmt(q.capBegin)} + ${fmt(q.invest)} + ${fmt(q.profit)} − ${fmt(q.dist)} = ${fmt(q.capEnd)}، ويطابق حقوق الملكية في قائمة المركز المالي ${fmt(bsS.totE)}`,
        `${fmt(q.capBegin)} + ${fmt(q.invest)} + ${fmt(q.profit)} − ${fmt(q.dist)} = ${fmt(q.capEnd)}, matching equity on the balance sheet ${fmt(bsS.totE)}`), ownE - bsS.totE);
      return stmt(L2('قائمة التغير في حقوق الملكية (رأس المال)', 'Statement of Changes in Equity (owner\'s capital)'), periodText(r), rows, '', vdS);
    }
    const head = `<th>${L2('البيان', 'Item')}</th><th class="num">${accLabel('3101')}</th><th class="num">${accLabel('3201')}</th><th class="num">${t('col.total')}</th>`;
    const row = (label, a, b, cls) => `<tr class="${cls || ''}"><td>${label}</td><td class="num">${a == null ? '' : money(a)}</td><td class="num">${b == null ? '' : money(b)}</td><td class="num">${money((a || 0) + (b || 0))}</td></tr>`;
    const rows = row(L2('الرصيد أول الفترة', 'Balance at start of period'), q.capBegin, q.reBegin, 'group-plain') +
      row(L2('(+) استثمارات إضافية من المالك', '(+) Additional owner investment'), q.capChange, null) +
      row(L2('(+) صافي ربح (خسارة) الفترة', '(+) Net profit (loss) for the period'), null, q.profit) +
      row(L2('(−) التوزيعات (المسحوبات)', '(−) Distributions (drawings)'), null, -q.dist) +
      row(L2('الرصيد آخر الفترة', 'Balance at end of period'), q.capEnd, q.reTotal, 'grand-row');
    // check: closing equity here equals equity on the balance sheet at the same date
    const bsE = S.balanceSheet(E, to, r.from).totE, endE = U.r2(q.capEnd + q.reTotal);
    const vd = verdict(near(endE, bsE), L2(`رصيد حقوق الملكية آخر الفترة ${fmt(endE)} = حقوق الملكية في قائمة المركز المالي ${fmt(bsE)}`, `Closing equity ${fmt(endE)} = equity on the balance sheet ${fmt(bsE)}`), endE - bsE);
    return `<section class="card statement wide">
      <div class="statement-title"><h3>${esc(tx(S.state.org))}</h3><p class="stmt-name">${L2('قائمة التغير في حقوق الملكية', 'Statement of Changes in Equity')}</p><p>${periodText(r)} · ${cur()}</p></div>
      ${vd}${table(head, rows)}</section>`;
  }

  function cashflowReport(E, r) {
    const to = r.to || U.today();
    const c = S.cashFlow(E, r.from, to);
    const sec = (key, title) => group(title) +
      (c[key].items.map(x => line(esc(x.a ? accName(x.code) : x.code), x.v)).join('') || line('—', 0)) +
      line(L2('صافي التدفق من ', 'Net cash from ') + title, c[key].total, 'subtotal');
    const rows = sec('operating', L2('الأنشطة التشغيلية', 'operating activities')) +
      sec('investing', L2('الأنشطة الاستثمارية', 'investing activities')) +
      sec('financing', L2('الأنشطة التمويلية', 'financing activities')) +
      line(L2('صافي التغير في النقدية', 'Net change in cash'), c.netChange, 'subtotal') +
      line(L2('النقدية أول الفترة', 'Cash at start of period'), c.begin) +
      line(L2('النقدية آخر الفترة', 'Cash at end of period'), c.end, 'grand');
    return stmt(L2('قائمة التدفقات النقدية', 'Statement of Cash Flows'), periodText(r), rows, '',
      verdict(c.ok, L2(`النقدية أول الفترة ${fmt(c.begin)} + صافي التغير ${fmt(c.netChange)} = النقدية آخر الفترة ${fmt(c.end)}`, `Opening cash ${fmt(c.begin)} + net change ${fmt(c.netChange)} = closing cash ${fmt(c.end)}`), c.begin + c.netChange - c.end));
  }

  function trialReport(E, r) {
    const asOf = r.to || U.today();
    const tb = S.trialBalance(E, asOf, ui.tbMode, r.from);
    const rows = tb.rows.map(x => `<tr><td class="num">${esc(x.a.code)}</td><td>${esc(accLabel(x.a.code))}</td><td class="num">${x.dr ? money(x.dr) : ''}</td><td class="num">${x.cr ? money(x.cr) : ''}</td></tr>`).join('') || empty(4);
    const modes = [['before', L2('قبل التسويات', 'Before adjustments')], ['after', L2('بعد التسويات', 'After adjustments')], ['post', L2('بعد الإقفال', 'After closing')]];
    return `<section class="card statement">
      <div class="statement-title"><h3>${t('rep.trialTitle')}</h3><p>${t('rep.asOf', asOf)} · ${cur()}</p>
        <div class="no-print" style="margin-top:10px">${tabs('tbMode', modes, ui.tbMode)}</div></div>
      ${verdict(tb.ok, L2(`مجموع المدين ${fmt(tb.dr)} = مجموع الدائن ${fmt(tb.cr)}`, `Total debits ${fmt(tb.dr)} = total credits ${fmt(tb.cr)}`), tb.dr - tb.cr)}
      ${table(`<th>${t('col.code')}</th><th>${t('col.account')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th>`, rows,
        `<tr><td colspan="2">${t('je.totals')}</td><td class="num">${money(tb.dr)}</td><td class="num">${money(tb.cr)}</td></tr>`)}</section>`;
  }

  function worksheetReport(E, r) {
    const asOf = r.to || U.today();
    const w = S.worksheet(E, r.from, asOf);
    const c = v => v ? money(v) : '';
    const rows = w.rows.map(x => `<tr><td>${esc(accName(x.a.code))}</td>
      <td class="num">${c(x.b.dr)}</td><td class="num">${c(x.b.cr)}</td>
      <td class="num adj-col">${c(x.j.dr)}</td><td class="num adj-col">${c(x.j.cr)}</td>
      <td class="num">${c(x.af.dr)}</td><td class="num">${c(x.af.cr)}</td></tr>`).join('') || empty(7);
    const foot = `<tr><td>${t('je.totals')}</td><td class="num">${money(w.tot.b.dr)}</td><td class="num">${money(w.tot.b.cr)}</td><td class="num">${money(w.tot.j.dr)}</td><td class="num">${money(w.tot.j.cr)}</td><td class="num">${money(w.tot.a.dr)}</td><td class="num">${money(w.tot.a.cr)}</td></tr>`;
    const head = `<tr><th rowspan="2">${t('col.account')}</th><th colspan="2" class="center">${L2('ميزان المراجعة قبل التسويات', 'Trial balance before adjustments')}</th><th colspan="2" class="center adj-col">${L2('التسويات', 'Adjustments')}</th><th colspan="2" class="center">${L2('ميزان المراجعة بعد التسويات', 'Adjusted trial balance')}</th></tr>
      <tr><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th><th class="num adj-col">${t('col.debit')}</th><th class="num adj-col">${t('col.credit')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th></tr>`;
    return `<section class="card">
      <div class="card-head"><div><h3>${L2('ورقة العمل', 'Worksheet')}</h3><div class="sub">${periodText(r)} · ${cur()}</div></div></div>
      ${verdict(near(w.tot.b.dr, w.tot.b.cr) && near(w.tot.j.dr, w.tot.j.cr) && near(w.tot.a.dr, w.tot.a.cr),
        L2('في كل عمود: مجموع المدين = مجموع الدائن (قبل التسويات، التسويات، بعد التسويات)', 'In every column pair debits = credits (before adjustments, adjustments, after adjustments)'),
        (w.tot.b.dr - w.tot.b.cr) || (w.tot.j.dr - w.tot.j.cr) || (w.tot.a.dr - w.tot.a.cr))}
      <div class="table-wrap"><table class="worksheet"><thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></div></section>`;
  }

  function ledgerReport(E, r) {
    const a = S.account(ui.ledgerAcc) || S.state.accounts[0];
    const sign = S.debitNormal(a) ? 1 : -1;
    const open = r.from ? S.balance(a, S.sums(E, null, U.addDays(r.from, -1))) : 0;
    const mv = [];
    E.filter(e => inRange(e.date, r)).forEach(e => e.lines.filter(l => l.acc === a.code).forEach(l => mv.push({ e, l })));
    const sel = `<div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <span class="ledger-pick">${accPick('ledgerAcc', S.state.accounts.map(x => x.code), a.code, 'data-change="ledgerAcc"')}</span>
      ${tabs('ledgerView', [['list', L2('جدول', 'Table')], ['t', L2('حساب T', 'T-account')]], ui.ledgerView)}</div>`;
    let body;
    if (ui.ledgerView === 't') {
      const drItems = [], crItems = [];
      if (Math.abs(open) > 0.004) (open * sign > 0 ? drItems : crItems).push({ d: L2('رصيد أول الفترة', 'Opening balance'), v: Math.abs(open) });
      mv.forEach(({ e, l }) => { if (l.dr) drItems.push({ d: e.date, v: +l.dr }); if (l.cr) crItems.push({ d: e.date, v: +l.cr }); });
      const sum = arr => arr.reduce((s, x) => s + x.v, 0);
      const dT = sum(drItems), cT = sum(crItems), diff = U.r2(dT - cT);
      const side = items => items.map(x => `<div class="t-row"><span dir="ltr">${esc(x.d)}</span>${money(x.v)}</div>`).join('') || `<div class="t-row muted">—</div>`;
      body = `<div class="card-body"><div class="taccount">
        <div class="t-title"><span>${t('col.debit')}</span><b>${L2('حـ/ ', 'A/c ')}${esc(accLabel(a.code))}</b><span>${t('col.credit')}</span></div>
        <div class="t-cols"><div class="t-col">${side(drItems)}<div class="t-total">${money(dT)}</div>${diff > 0.004 ? `<div class="t-bal">${L2('رصيد آخر الفترة', 'Closing balance')} ${money(diff)}</div>` : ''}</div>
        <div class="t-col">${side(crItems)}<div class="t-total">${money(cT)}</div>${diff < -0.004 ? `<div class="t-bal">${L2('رصيد آخر الفترة', 'Closing balance')} ${money(-diff)}</div>` : ''}</div></div></div></div>`;
    } else {
      let bal = open, tdr = 0, tcr = 0;
      let rows = `<tr data-nosearch><td></td><td></td><td><b>${t('rep.opening')}</b></td><td></td><td></td><td class="num"><b>${money(bal)}</b></td></tr>`;
      mv.forEach(({ e, l }) => {
        tdr += +l.dr || 0; tcr += +l.cr || 0;
        bal += sign * ((+l.dr || 0) - (+l.cr || 0));
        rows += `<tr><td>${dateLabel(e.date)}</td><td class="ref">${esc(e.ref)}</td><td>${esc(descText(e.desc))} ${kindTag(e.kind)}</td>
          <td class="num">${l.dr ? money(l.dr) : ''}</td><td class="num">${l.cr ? money(l.cr) : ''}</td><td class="num">${money(bal)}</td></tr>`;
      });
      body = table(`<th>${t('col.date')}</th><th>${t('col.ref')}</th><th>${t('col.desc')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th><th class="num">${t('col.balance')}</th>`, rows,
        `<tr><td colspan="3">${t('rep.closing')}</td><td class="num">${money(tdr)}</td><td class="num">${money(tcr)}</td><td class="num">${money(bal)}</td></tr>`);
    }
    // check: every entry posted in the period has equal debits and credits
    let allDr = 0, allCr = 0;
    E.filter(e => inRange(e.date, r)).forEach(e => e.lines.forEach(l => { allDr += +l.dr || 0; allCr += +l.cr || 0; }));
    const vd = verdict(near(allDr, allCr), L2(`كل القيود المرحّلة في الفترة: مجموع المدين ${fmt(allDr)} = مجموع الدائن ${fmt(allCr)}`, `All entries posted in the period: debits ${fmt(allDr)} = credits ${fmt(allCr)}`), allDr - allCr);
    return `<section class="card"><div class="card-head"><div><h3>${t('rep.ledgerTitle', esc(accName(a.code)))}</h3><div class="sub">${periodText(r)} · ${cur()}</div></div>${sel}</div>${vd}${body}</section>`;
  }

  PAGES.reports = function () {
    const r = range(period);
    const E = S.ledger();
    const map = { income: incomeReport, balance: balanceReport, equity: equityReport, cashflow: cashflowReport, trial: trialReport, worksheet: worksheetReport, ledger: ledgerReport };
    const fn = map[ui.repTab] || incomeReport;
    return `<div class="toolbar">${tabs('repTab', REP_TABS(), ui.repTab)}
      <div style="display:flex;gap:8px;align-items:center">${helpBtn('reports')}<button type="button" class="btn btn-primary btn-icon" data-action="exportReport">${icon('print')}${L2('طباعة التقرير / PDF / Excel', 'Print report / PDF / Excel')}</button></div></div><div id="repOut">` + fn(E, r) + '</div>';
  };
  const REP_FN = () => ({ income: incomeReport, balance: balanceReport, equity: equityReport, cashflow: cashflowReport, trial: trialReport, worksheet: worksheetReport, ledger: ledgerReport });

  /* ---------- Print / export a report (current one, or every financial statement) ---------- */
  function exportForm() {
    const name = (REP_TABS().find(x => x[0] === ui.repTab) || REP_TABS()[0])[1];
    openModal({
      title: L2('طباعة التقرير وتصديره', 'Print and export the report'), submit: L2('تصدير', 'Export'),
      body: `<div class="form-grid">
        ${fldDiv(L2('التقرير', 'Report'), pills('which', [['current', name], ['all', L2('القوائم المالية كلها', 'All financial statements')]], 'current'), true)}
        ${fldDiv(L2('الصيغة', 'Format'), pills('fmt', [['pdf', 'PDF'], ['xlsx', 'Excel'], ...(FRAMED ? [] : [['print', L2('طباعة مباشرة', 'Print now')]])], 'pdf'), true)}</div>
        <p class="muted" style="margin-top:12px;font-size:12.5px">${L2('القوائم المالية كلها: قائمة الدخل، المركز المالي، التغير في حقوق الملكية، التدفقات النقدية، ميزان المراجعة وورقة العمل — للفترة المختارة. ملف PDF يمكن طباعته من أي جهاز.', 'All statements: income, financial position, changes in equity, cash flows, trial balance and worksheet — for the chosen period. A PDF can be printed from any device.')}</p>`,
      handler: (fd, b) => {
        const which = vOf(b, 'which'), fmtv = vOf(b, 'fmt');
        if (fmtv === 'print') { setTimeout(() => window.print(), 50); return; }
        runExport(which, fmtv);
      },
    });
  }
  async function runExport(which, fmtv) {
    const r = range(period), E = S.ledger(), org = tx(S.state.org);
    const keys = which === 'all' ? ['income', 'balance', 'equity', 'cashflow', 'trial', 'worksheet'] : [ui.repTab];
    const models = keys.map(k => {
      const box = document.createElement('div');
      box.innerHTML = (REP_FN()[k] || incomeReport)(E, r);
      return { key: k, name: (REP_TABS().find(x => x[0] === k) || [k, k])[1], model: Exporter.read(box, org) };
    });
    const base = (org + ' - ' + (which === 'all' ? L2('القوائم المالية', 'Financial statements') : models[0].name) + ' - ' + (r.from ? r.from + ' ' + r.to : U.today())).replace(/[\\/:*?"<>|]+/g, ' ');
    toast(L2('جارٍ تجهيز الملف…', 'Preparing the file…'));
    try {
      const blob = fmtv === 'xlsx'
        ? Exporter.xlsx(models.map(m => ({ name: m.name, model: m.model })), lang === 'ar')
        : await Exporter.pdf(models.map(m => m.model), { rtl: lang === 'ar', font: 'IBM Plex Sans Arabic', footer: org + ' · ' + U.today() });
      saveFile(base + (fmtv === 'xlsx' ? '.xlsx' : '.pdf'), blob);
    } catch (e) { console.error(e); toast(L2('تعذّر تجهيز الملف', 'Could not prepare the file')); }
  }
  /* ---------- Print / PDF / Excel of any main page (journal, adjustments & closing, equation, inventory) ---------- */
  const pageBar = extra => `<div class="toolbar page-bar">${extra || '<span></span>'}<button type="button" class="btn btn-ghost btn-icon" data-action="printPage">${icon('print')}${L2('طباعة / PDF', 'Print / PDF')}</button></div>`;
  /** The page's cards as one export model: each card's title, then its tables (form values frozen as text). */
  function pageModel() {
    const org = tx(S.state.org), { route } = parseHash(), r = range(period);
    const out = { title: [org, t('nav.' + rk(route)), periodText(r) + ' · ' + cur()], verdict: null, tables: [] };
    view.querySelectorAll('section.card').forEach(sec => {
      if (sec.closest('.no-export')) return;
      const clone = sec.cloneNode(true);
      const src = sec.querySelectorAll('input, select, textarea'), dst = clone.querySelectorAll('input, select, textarea');
      dst.forEach((el, i) => {
        const o = src[i];
        const v = o.type === 'checkbox' ? (o.checked ? '✓' : '') : o.tagName === 'SELECT' ? (o.selectedOptions[0] ? o.selectedOptions[0].textContent : '') : o.value;
        const sp = document.createElement('span'); sp.textContent = v; el.replaceWith(sp);
      });
      clone.querySelectorAll('button, .help-q, .no-print, .why').forEach(x => x.remove());
      const m = Exporter.read(clone, null);
      if (!m.tables.length) return;
      out.tables.push({ ncols: 1, rows: [], caption: m.title.filter(Boolean).join(' · ') });
      if (m.verdict) out.tables.push({ ncols: 1, rows: [], caption: m.verdict.text });
      m.tables.forEach(x => out.tables.push(x));
    });
    return out;
  }
  function pageExportForm() {
    openModal({
      title: L2('طباعة الصفحة وتصديرها', 'Print and export the page'), submit: L2('تصدير', 'Export'),
      body: `<div class="form-grid">${fldDiv(L2('الصيغة', 'Format'), pills('fmt', [['pdf', 'PDF'], ['xlsx', 'Excel'], ...(FRAMED ? [] : [['print', L2('طباعة مباشرة', 'Print now')]])], 'pdf'), true)}</div>
        <p class="muted" style="margin-top:12px;font-size:12.5px">${L2('تُصدّر جداول الصفحة كما تظهر الآن (للفترة المختارة).', 'The page\'s tables are exported as they are shown now (for the chosen period).')}</p>`,
      handler: (fd, b) => {
        const fmtv = vOf(b, 'fmt');
        if (fmtv === 'print') { setTimeout(() => window.print(), 50); return; }
        const model = pageModel(), org = tx(S.state.org), name = t('nav.' + rk(parseHash().route));
        if (!model.tables.length) { toast(L2('لا توجد جداول في الصفحة للتصدير', 'There are no tables on this page to export')); return; }
        const base = (org + ' - ' + name + ' - ' + U.today()).replace(/[\\/:*?"<>|]+/g, ' ');
        toast(L2('جارٍ تجهيز الملف…', 'Preparing the file…'));
        (async () => {
          try {
            const blob = fmtv === 'xlsx' ? Exporter.xlsx([{ name, model }], lang === 'ar')
              : await Exporter.pdf([model], { rtl: lang === 'ar', font: 'IBM Plex Sans Arabic', footer: org + ' · ' + U.today() });
            saveFile(base + (fmtv === 'xlsx' ? '.xlsx' : '.pdf'), blob);
          } catch (e) { console.error(e); toast(L2('تعذّر تجهيز الملف', 'Could not prepare the file')); }
        })();
      },
    });
  }

  /** Hand a file to the viewer: the published page asks to save it; elsewhere it downloads. */
  function saveFile(filename, data) {
    if (downloads) {
      downloads.save({ filename, data }).then(() => toast(L2('تم حفظ الملف', 'File saved'))).catch(err => {
        if (err && err.code !== 'declined') toast(L2('تعذّر حفظ الملف هنا؛ افتح الموقع من متصفح الكمبيوتر.', 'Could not save the file here; open the site in a computer browser.'));
      });
      return;
    }
    const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(L2('تم تنزيل الملف', 'File downloaded'));
  }

  /* ---------- Settings ---------- */
  const SYNC_TEXT = {
    connecting: ['جارٍ الاتصال بالحفظ عبر الإنترنت…', 'Connecting to online saving…'],
    online: ['البيانات محفوظة عبر الإنترنت في حسابك، وتظهر على كل أجهزتك.', 'Data is saved online in your account and shows on all your devices.'],
    slow: ['الاتصال بطيء؛ البيانات محفوظة في هذا الجهاز مؤقتاً.', 'Connection is slow; data is kept on this device for now.'],
    toobig: ['تعذّر الحفظ عبر الإنترنت: حجم البيانات تجاوز الحد. صدّر نسخة احتياطية.', 'Online saving failed: data is over the size limit. Export a backup.'],
    error: ['تعذّر الحفظ عبر الإنترنت؛ البيانات محفوظة في هذا الجهاز فقط.', 'Online saving failed; data is kept on this device only.'],
  };
  const storageNote = () => { const s = SYNC_TEXT[S.syncStatus]; return s ? L2(s[0], s[1]) : t('set.storage'); };
  PAGES.options = function () {
    const o = S.state.org;
    return `<div class="row-even">
      ${card(t('set.org'), `<form id="orgForm" class="form-grid">
          <label class="field full"><span class="lbl">${t('set.orgAr')}</span><input class="input" name="ar" value="${esc(o.ar)}" required></label>
          <label class="field full"><span class="lbl">${t('set.orgEn')}</span><input class="input" name="en" value="${esc(o.en)}" dir="ltr"></label>
          <div class="field full"><button class="btn btn-primary" type="submit" style="width:max-content">${t('act.save')}</button></div></form>` +
        `<h4 class="form-h">${L2('الإعدادات المحاسبية', 'Accounting settings')}</h4>
        <label class="field"><span class="lbl">${L2('الخصم النقدي المكتسب عند السداد المبكر للمورد', 'Cash discount earned on early payment to a supplier')}</span>
          <select class="select" data-change="discEarned">${[['cost', L2('يخفض تكلفة المشتريات (المخزون أو الأصل أو المصروف) — الجرد المستمر', 'Reduces the cost of what was bought (inventory, asset or expense) — perpetual')], ['account', L2('حساب مستقل: ' + accLabel('4604'), 'Separate account: ' + accLabel('4604'))]]
            .map(([v, l]) => `<option value="${v}"${(S.state.settings || {}).discEarned === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="field" style="margin-top:12px"><span class="lbl">${L2('طريقة قيود الإقفال', 'Closing entries method')}</span>
          <select class="select" data-change="closeMethod">${[['summary', L2('ملخص الدخل ثم رأس المال (منشأة فردية)', 'Income Summary, then Capital (sole proprietorship)')], ['retained', L2('مباشرة إلى الأرباح المبقاة', 'Directly to retained earnings')]]
            .map(([v, l]) => `<option value="${v}"${S.closeMethod() === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        ${(() => { const P = PER(); return `<div class="field" style="margin-top:12px"><span class="lbl">${L2('الفترة المحاسبية', 'Accounting period')}</span>
          <div class="period-set"><input class="input" type="date" id="perStart" value="${P.start}"><span>→</span><input class="input" type="date" id="perEnd" value="${P.end}">
            <button type="button" class="btn btn-ghost btn-sm" data-action="savePeriod">${t('act.save')}</button>${P.custom ? `<button type="button" class="btn-link" data-action="resetPeriod">${L2('العودة إلى السنة الميلادية', 'Back to the calendar year')}</button>` : ''}</div>
          <small class="muted">${L2('الأرباع الأربعة وكل التقارير تتبع هذه الفترة (12 شهراً كحد أقصى).', 'The four quarters and every report follow this period (at most 12 months).')}</small></div>`; })()}`)}
      ${card(t('set.data'), `<p class="muted" id="syncNote" style="margin-bottom:14px">${esc(storageNote())}</p>
        <div style="display:flex;flex-direction:column;gap:10px;align-items:flex-start">
          <button type="button" class="btn btn-ghost" data-action="export">${t('set.export')}</button>
          <button type="button" class="btn btn-ghost" data-action="import">${t('set.import')}</button>
          <input type="file" id="importFile" accept="application/json,.json" hidden>
          <button type="button" class="btn btn-danger" data-action="clear">${t('set.clear')}</button></div>`)}
      ${card(L2('شركات تجريبية', 'Sample companies'), `<p class="muted" style="margin-bottom:14px">${L2('كل زر يُنشئ شركة جديدة منفصلة مليئة بالبيانات؛ لا يمس شركاتك ولا بياناتك، ويمكن حذفها من صفحة الشركات.', 'Each button creates a new, separate company filled with data; your companies and data are not touched, and it can be deleted from the Companies page.')}</p>
        <div style="display:flex;flex-direction:column;gap:10px;align-items:flex-start">${sampleButtons()}</div>`)}
    </div>`;
  };

  /* ---------- Help (how to use the site) ---------- */
  PAGES.help = function () {
    const H = lang === 'ar' ? [
      ['مازن', '<ul><li>المساعد على يسار الشاشة: اسأله عن أي شيء في النظام.</li><li>اكتب له العملية بكلماتك فيجهز قيدها، أو «راجع القيود» فيكشف الأخطاء، أو «عدّل القيد JE-0003 المبلغ 5000».</li></ul>'],
      ['التسجيل اليومي', '<ul><li>أزرار لوحة التحكم: بيع / إيراد، شراء / مصروف، تحصيل، سداد، مردودات ومسموحات، تحصيل المستحقات، التوزيعات.</li><li>طرق السداد: نقداً، على الحساب (مع شرط الخصم)، جزئي، بكمبيالة.</li><li>الخصم النقدي يُحسب تلقائياً داخل مهلته.</li><li>كل قيد له زر «تعديل».</li><li>«العمليات» تسجل كل ما تم.</li></ul>'],
      ['نهاية الفترة', '<ul><li>التسويات الجردية وقيود الإقفال: صفحة التسويات والإقفال، مع شرح مختصر تحت كل تسوية.</li><li>طريقة الإقفال: ملخص الدخل ثم رأس المال (افتراضياً) أو الأرباح المبقاة، مع الحسابات المؤقتة والدائمة ومعاينة ميزان المراجعة بعد الإقفال.</li><li>القوائم المالية: صفحة التقارير المالية. زر «طباعة / PDF» في كل صفحة رئيسية.</li></ul>'],
      ['أدوات', '<ul><li>المعادلة المحاسبية: تحليل العمليات وأثر القيود.</li><li>المخزون وتكلفته: FIFO والمتوسط المرجح وLIFO، والأقل من التكلفة أو السوق.</li><li>زر «؟» بجانب العناوين يشرح القسم.</li><li>شركات تجريبية من صفحة الشركات أو الإعدادات.</li></ul>'],
      ['الفترة والبيانات', `<ul><li>كل شركة تبدأ من 1 يناير ${FY()} برأس مالها في النقدية.</li><li>الفترة المحاسبية من الإعدادات (الآن ${PER().start} إلى ${PER().end})، والفترة من أعلى الصفحة: الأرباع الأربعة أو جميع الفترات.</li><li>النسخ الاحتياطي من الإعدادات.</li></ul>`],
    ] : [
      ['Mazen', '<ul><li>The assistant on the left: ask him anything about the system.</li><li>Describe an operation and he prepares its entry; "review the entries" finds mistakes; "edit JE-0003 amount 5000" opens it for editing.</li></ul>'],
      ['Daily recording', '<ul><li>Dashboard buttons: sale, purchase, collection, payment, returns & allowances, accruals, distributions.</li><li>Settlement: cash, on account (with discount terms), part now, by note.</li><li>Every entry has an Edit button; Operations logs everything.</li></ul>'],
      ['Period end', '<ul><li>Adjusting and closing entries: Adjustments & Closing page, with a short explanation under each adjustment.</li><li>Closing method: Income Summary then Capital (default) or retained earnings, with temporary / permanent accounts and a post-closing trial balance preview.</li><li>Financial statements: Financial Reports page. A "Print / PDF" button is on every main page.</li></ul>'],
      ['Tools', '<ul><li>Accounting equation: transaction analysis and the effect of entries.</li><li>Inventory costing: FIFO, moving average, LIFO, and lower of cost or market.</li><li>The "?" next to titles explains the section.</li><li>Sample companies from the Companies page or Settings.</li></ul>'],
      ['Period and data', `<ul><li>Every company starts on 1 January ${FY()} with its capital in cash.</li><li>The accounting period is set in Settings (now ${PER().start} to ${PER().end}); pick a quarter or all periods at the top.</li><li>Backups are in Settings.</li></ul>`],
    ];
    return `<div class="help-grid">${H.map(([h, b]) => `<section class="card card-body help-card"><h3>${h}</h3>${b}</section>`).join('')}</div>`;
  };

  /* ==========================================================
     FORMS (modal)
     ========================================================== */
  const modal = $('modal');
  let onSubmit = null;
  function openModal({ title, body, submit, wide, init, handler }) {
    $('modalTitle').textContent = title;
    // Fresh body element each time so listeners from a previous form never pile up
    const old = $('modalBody'), fresh = old.cloneNode(false);
    old.replaceWith(fresh);
    fresh.innerHTML = body;
    $('modalSubmit').textContent = submit || t('act.save');
    $('modalSubmit').disabled = false;
    $('modalSubmit').style.display = handler ? '' : 'none';
    $('modalError').textContent = '';
    modal.classList.toggle('wide', !!wide);
    onSubmit = handler;
    if (!modal.open) modal.showModal();
    if (init) init($('modalBody'));
    const first = $('modalBody').querySelector('input:not([type=hidden]):not([type=checkbox]), select');
    if (first) first.focus();
  }
  $('modalForm').addEventListener('submit', e => {
    e.preventDefault();
    if (!onSubmit) return;
    let err;
    try { err = onSubmit(new FormData($('modalForm')), $('modalBody')); }
    catch (ex) { if (!ex.user) throw ex; err = tx(ex.user); }
    if (err) { $('modalError').textContent = err; return; }
    modal.close();
    render();
  });
  modal.addEventListener('click', e => { if (e.target.closest('[data-close]')) modal.close(); });

  const fld = (label, inner, full) => `<label class="field${full ? ' full' : ''}"><span class="lbl">${label}</span>${inner}</label>`;
  const inp = (name, type, val, attrs) => `<input class="input" name="${name}" type="${type || 'text'}" value="${esc(val == null ? '' : val)}" ${attrs || ''}>`;
  const sel = (name, opts, val, attrs) => `<select class="select" name="${name}" ${attrs || ''}>${opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const accOpts = type => S.state.accounts.filter(a => !type || a.type === type).map(a => [a.code, accName(a.code)]);
  const cashOpts = () => S.state.accounts.filter(a => S.CASH_CODES.includes(a.code)).map(a => [a.code, accName(a.code)]);
  const contactOpts = (kind, withNone) => (withNone ? [['', t('f.none')]] : [])
    .concat(S.state.contacts.filter(c => c.kind === kind).map(c => [c.id, tx(c.name)]))
    .concat([['__new', (lang === 'ar' ? '+ إضافة ' : '+ New ') + t('kind.' + kind) + '…']]);
  const amountOk = v => isFinite(v) && v > 0;

  function bindNewContact(body, selName) {
    const s = body.querySelector(`[name=${selName}]`), box = body.querySelector('#newContactBox');
    const upd = () => { box.style.display = s.value === '__new' ? '' : 'none'; };
    s.addEventListener('change', upd); upd();
  }
  function resolveContact(fd, selName, kind) {
    const v = fd.get(selName);
    if (v === '__new') {
      const name = (fd.get('newContact') || '').trim();
      if (!name) return { err: t('err.required') };
      return { id: S.addContact({ kind, name, phone: '', email: '' }).id };
    }
    return { id: v || null };
  }

  /* ==========================================================
     SMART FORMS — the user describes the operation; the entry is built automatically
     ========================================================== */
  const NUM = 'min="0" step="0.01" inputmode="decimal"';
  const PCT = 'min="0" max="100" step="0.01" inputmode="decimal"';
  /** Choice buttons (radio pills) — clearer than a drop-down for a few options. */
  const pills = (name, opts, val) => `<div class="pills" role="radiogroup">${opts.map(([v, l]) => `<label class="pill"><input type="radio" name="${name}" value="${esc(v)}"${String(v) === String(val) ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
  /** Extra, rarely needed fields folded away. */
  const more = (title, html) => `<details class="more span2"><summary>${esc(title)}</summary><div class="form-grid">${html}</div></details>`;
  const nOf = (b, n) => { const el = b.querySelector(`[name="${n}"]`); const v = el ? +el.value : 0; return isFinite(v) ? v : 0; };
  const vOf = (b, n) => {
    const el = b.querySelector(`[name="${n}"]`);
    if (el && el.type === 'radio') { const c = b.querySelector(`[name="${n}"]:checked`); return c ? c.value : ''; }
    return el ? el.value : '';
  };
  const wrap = (show, html, full) => `<div data-show="${show}"${full ? ' class="span2"' : ''}>${html}</div>`;
  /** Show only the parts of a form that fit the current choices (data-show="field:v1 v2;field2:v"). */
  function applyShow(b) {
    b.querySelectorAll('[data-show]').forEach(el => {
      const ok = el.dataset.show.split(';').every(rule => { const [k, vals] = rule.split(':'); return vals.split(' ').includes(vOf(b, k)); });
      el.style.display = ok ? '' : 'none';
    });
  }
  /** Preview of the entries a form will record. */
  function previewEntries(entries) {
    const list = entries.filter(e => e.lines && e.lines.length);
    if (!list.length) return '';
    return `<h4 class="form-h">${L2('القيد الذي سيُسجل تلقائياً', 'Entry recorded automatically')}</h4>` +
      list.map(e => `<p class="muted" style="margin:6px 0">${esc(descText(e.desc))}</p>${entryTable(e.lines)}`).join('') + eqEffect(list.flatMap(e => e.lines));
  }
  /** Account picker with type-to-search (input + datalist); read it with codeOf(). */
  let dlSeq = 0;
  function accPick(name, codes, val, attrs) {
    const id = 'dl' + (++dlSeq);
    return `<input class="input" name="${name}" list="${id}" value="${val && S.account(val) ? esc(accName(val)) : ''}" autocomplete="off" placeholder="${L2('اكتب رقم الحساب أو اسمه…', 'Type account number or name…')}" onfocus="this.select()" ${attrs || ''}><datalist id="${id}">${codes.map(c => `<option value="${esc(accName(c))}"></option>`).join('')}</datalist>`;
  }
  const codeOf = v => { const m = String(v || '').trim().match(/^(\d{3,6})/); return m && S.account(m[1]) ? m[1] : ''; };
  /** Settlement terms of a document in one line (discount period, due date, instalments, note). */
  function termsText(doc, kind) {
    const parts = [];
    const ti = S.termsInfo(doc);
    if (ti) parts.push(L2(`خصم ${ti.pct}% إن سُدد حتى ${ti.deadline}`, `${ti.pct}% discount if settled by ${ti.deadline}`));
    if (doc.plan) {
      const pr = S.planRows(doc, kind);
      if (pr) parts.push(L2(`${arN(pr.length, 'قسط', 'أقساط', 'قسطاً')} × ${fmt(pr[0].amount)} كل ${(doc.plan.every || 1) === 1 ? 'شهر' : arN(doc.plan.every, 'شهر', 'أشهر', 'شهراً')} من ${doc.plan.first}`, `${pr.length} instalments × ${fmt(pr[0].amount)} every ${doc.plan.every || 1} month(s) from ${doc.plan.first}`));
    } else if (doc.noteDue) parts.push(L2('كمبيالة تستحق ' + doc.noteDue + (+doc.noteRate ? ' بفائدة ' + doc.noteRate + '% سنوياً' : ''), 'Note due ' + doc.noteDue + (+doc.noteRate ? ' at ' + doc.noteRate + '% a year' : '')));
    else if (doc.dueDate && doc.dueDate !== doc.date) parts.push(L2('الاستحقاق ' + doc.dueDate, 'Due ' + doc.dueDate));
    return parts.join(' · ');
  }

  /** How a sale / purchase is settled: cash, on account (with discount terms), part now, by note, in instalments. */
  function payBlock(kind) {
    const sale = kind === 'sale';
    const methods = [['cash', L2('نقداً بالكامل', 'Cash in full')], ['credit', L2('على الحساب (آجل)', 'On account (credit)')], ['partial', L2('جزء نقداً والباقي على الحساب', 'Part now, rest on account')],
      ['install', L2('بالتقسيط', 'In instalments')], ['note', sale ? L2('بكمبيالة (أوراق قبض)', 'By note (notes receivable)') : L2('بكمبيالة (أوراق دفع)', 'By note (notes payable)')]];
    if (!sale) methods.push(['accrued', L2('مستحق لم يُدفع (بدون مورد)', 'Accrued, unpaid (no supplier)')]);
    // one cash account: nothing to choose
    return `<h4 class="form-h span2">${L2('طريقة السداد', 'Settlement')}</h4>
      <div class="span2">${pills('method', methods, 'cash')}<input type="hidden" name="cashAcc" value="1101">
        ${sale ? '' : '<small class="muted" id="cashAvail" style="display:block;margin-top:6px"></small>'}
        <small class="muted" data-show="method:cash note accrued" style="display:block;margin-top:6px">${L2('لشرط خصم السداد المبكر (مثل 2% إذا سُدد خلال 10 أيام) اختر «على الحساب» أو «جزء نقداً».', 'For an early-payment discount (e.g. 2% if paid within 10 days) choose "On account" or "Part now".')}</small></div>
      ${wrap('method:partial', fld(sale ? L2('المحصل الآن', 'Collected now') : L2('المدفوع الآن', 'Paid now'), inp('paidNow', 'number', '', NUM)))}
      ${wrap('method:credit partial', `<div class="terms-box"><b>${sale ? L2('شرط الخصم النقدي للعميل (خصم مسموح به)', 'Cash discount for the customer (discount allowed)') : L2('شرط الخصم النقدي من المورد (خصم مكتسب)', 'Cash discount from the supplier (discount earned)')}</b>
        <div class="terms-row">${fld(L2('نسبة الخصم %', 'Discount %'), inp('discPct', 'number', '', PCT))}
        ${fld(L2('إذا سُدد خلال (يوم)', 'If paid within (days)'), inp('discDays', 'number', '', 'min="0" step="1"'))}
        ${fld(L2('مدة السداد (يوم)', 'Credit period (days)'), inp('netDays', 'number', '30', 'min="0" step="1"'))}</div>
        <small class="muted">${L2('يُطبق الخصم تلقائياً عند ' + (sale ? 'التحصيل' : 'السداد') + ' داخل المهلة.', 'The discount applies automatically when ' + (sale ? 'collected' : 'paid') + ' within the period.')}</small></div>`, true)}
      ${wrap('method:install', `<div class="terms-box"><b>${L2('خطة التقسيط', 'Instalment plan')}</b>
        <div class="terms-row">${fld(sale ? L2('دفعة مقدمة من العميل (اختياري)', 'Down payment received (optional)') : L2('دفعة مقدمة (اختياري)', 'Down payment (optional)'), inp('down', 'number', '', NUM))}
        ${fld(L2('عدد الأقساط', 'Number of instalments') + ' *', inp('planN', 'number', '', 'min="1" step="1"'))}
        ${fld(L2('كل (شهر)', 'Every (months)'), inp('planEvery', 'number', '1', 'min="1" step="1"'))}
        ${fld(L2('تاريخ أول قسط', 'First instalment'), inp('planFirst', 'date', U.addMonths(U.today(), 1)))}</div>
        <small class="muted" id="planInfo">${L2('الباقي بعد الدفعة المقدمة يُقسم على الأقساط بالتساوي، ويُسجل على حساب ' + (sale ? 'العميل' : 'المورد') + '، ويظهر كل قسط في موعده في «ما يستحق» وعند ' + (sale ? 'التحصيل' : 'السداد') + '.', 'What is left after the down payment is split equally; each instalment shows when it is due.')}</small></div>`, true)}
      ${wrap('method:note', fld(L2('تاريخ استحقاق الكمبيالة', 'Note due date'), inp('noteDue', 'date', U.addMonths(U.today(), 3))))}
      ${wrap('method:note', fld(L2('نسبة الفائدة السنوية % (اختياري)', 'Annual interest % (optional)'), inp('noteRate', 'number', '', PCT)))}
      ${sale ? '' : wrap('method:note', fld(L2('أجل الكمبيالة', 'Note term'), sel('noteAcc', [['2102', accName('2102')], ['2502', accName('2502')]], '2102')))}`;
  }
  /** The settlement choices as document fields. */
  function readPay(b, kind, total, date) {
    const sale = kind === 'sale', m = vOf(b, 'method');
    const out = { method: m, initial: 0, cash: vOf(b, 'cashAcc'), dueDate: date };
    if (m === 'cash') out.initial = total;
    if (m === 'partial') out.initial = U.r2(nOf(b, 'paidNow'));
    if (m === 'install') out.initial = U.r2(nOf(b, 'down'));
    if (m === 'credit' || m === 'partial') {
      const dp = nOf(b, 'discPct'), dd = nOf(b, 'discDays'), nd = nOf(b, 'netDays');
      if (dp > 0) out.terms = { discPct: dp, discDays: dd, netDays: nd };
      out.dueDate = U.addDays(date, nd || 0);
    }
    if (m === 'note') { out.noteDue = vOf(b, 'noteDue'); out.noteRate = nOf(b, 'noteRate'); out.dueDate = out.noteDue || date; if (sale) out.recv = '1202'; else out.liab = vOf(b, 'noteAcc'); }
    if (m === 'install') {
      out.plan = { n: Math.round(nOf(b, 'planN')), every: Math.max(1, Math.round(nOf(b, 'planEvery'))), first: vOf(b, 'planFirst') };
      if (out.plan.n >= 1 && out.plan.first) out.dueDate = U.addMonths(out.plan.first, (out.plan.n - 1) * out.plan.every);
    }
    if (!sale && ['credit', 'partial', 'install'].includes(m)) out.liab = '2101';
    return out;
  }
  /** Problems common to the settlement block ('' = fine). */
  function payProblem(b, p, total, party) {
    if (['paidNow', 'down', 'discPct', 'discDays', 'netDays', 'noteRate', 'planN'].some(n => nOf(b, n) < 0)) return L2('لا يُقبل رقم سالب', 'No negative numbers');
    if (nOf(b, 'discPct') > 100) return L2('نسبة الخصم لا تزيد على 100', 'A discount cannot exceed 100%');
    if (p.method === 'partial' && !(p.initial > 0 && p.initial < total)) return L2('المبلغ المسدد الآن يجب أن يكون أكبر من صفر وأقل من الإجمالي', 'The amount now must be above zero and below the total');
    if (p.method === 'install' && p.initial >= total) return L2('الدفعة المقدمة أكبر من الإجمالي', 'The down payment exceeds the total');
    if (p.method === 'install' && !(p.plan.n >= 1 && p.plan.first)) return L2('حدد عدد الأقساط وتاريخ أول قسط', 'Set the number of instalments and the first date');
    if (p.method === 'install' && p.plan.first < (vOf(b, 'date') || '')) return L2('تاريخ أول قسط قبل تاريخ العملية', 'The first instalment is before the operation date');
    if (p.method === 'note' && !p.noteDue) return L2('حدد تاريخ استحقاق الكمبيالة', 'Set the note due date');
    if (!['cash', 'accrued'].includes(p.method) && !party) return L2('اختر الجهة: جزء من المبلغ على الحساب', 'Choose the party: part of the amount is on account');
    return '';
  }
  const partyVal = (b, name) => { const v = vOf(b, name); return v === '__new' ? '__new' : (v || null); };

  /** A labelled block that holds buttons (labels cannot hold other labels). */
  const fldDiv = (label, inner, full) => `<div class="field${full ? ' full' : ''}"><span class="lbl">${label}</span>${inner}</div>`;
  /** Cash paid out by the entries beyond what the treasury / bank holds on that date ('' = enough). */
  function cashShort(entries, date) {
    const out = {};
    entries.forEach(e => e.lines.forEach(l => { if (S.CASH_CODES.includes(l.acc)) out[l.acc] = (out[l.acc] || 0) + (+l.cr || 0) - (+l.dr || 0); }));
    for (const [acc, paid] of Object.entries(out)) {
      const have = S.cashOn(acc, date);
      if (paid > 0.004 && paid > have + 0.004) return L2(`الرصيد في «${accLabel(acc)}» لا يكفي: المتاح ${fmt(Math.max(0, have))} والمطلوب ${fmt(paid)}. سجّل رأس المال أو التمويل، أو اختر على الحساب أو بكمبيالة.`,
        `Not enough in ${accLabel(acc)}: ${fmt(Math.max(0, have))} available, ${fmt(paid)} needed. Record capital or financing, or buy on account or by note.`);
    }
    return '';
  }
  /** The automatic entry, shown as soon as there is an amount; problems appear above it. */
  function showEntry(b, r, entries) {
    // the preview has no document number yet: describe entries by what is being recorded
    entries = entries.map((e, i) => ({ ...e, desc: i === 0 ? r.doc.desc : descText(e.desc).replace(/\s*–\s*—\s*$/, '') }));
    b.querySelector('#pv').innerHTML = r.sum;
    b.querySelector('#entryPv').innerHTML = (r.err && r.doc.amount > 0 ? `<div class="je-status bad">${esc(r.err)}</div>` : '') +
      (r.doc.amount > 0 ? previewEntries(entries) : `<p class="muted pv-empty">${L2('اكتب المبلغ ليظهر القيد التلقائي هنا.', 'Enter the amount to see the automatic entry here.')}</p>`);
    $('modalSubmit').disabled = !!r.err;
  }
  const partyName = (b, name) => { const v = vOf(b, name); return v === '__new' ? vOf(b, 'newContact').trim() : v ? contactName(v) : ''; };

  /* ---------- Sale of goods / service ---------- */
  /** The trade discount in the form summary: list price − discount = net amount recorded. */
  const tradeSpan = (list, pct, net) => pct > 0 && list > 0
    ? `<span>${L2('الخصم التجاري', 'Trade discount')}: <b dir="ltr">${fmt(list)} − ${pct}% = ${fmt(net)}</b> <small class="muted">${L2('(لا يُسجل في الدفاتر؛ تُسجل العملية بالصافي)', '(not recorded; the operation is recorded at the net amount)')}</small></span>` : '';
  function draftSale(b) {
    const type = vOf(b, 'type'), date = vOf(b, 'date');
    // the amount is what the sale is recorded at (a trade discount is never recorded)
    const list = U.r2(nOf(b, 'list')), trade = Math.min(100, Math.max(0, nOf(b, 'tradePct')));
    // a trade discount is not recorded on its own: the operation is recorded at the net amount (as in the course)
    const amount = U.r2(list * (1 - trade / 100)), total = amount;
    const p = readPay(b, 'sale', total, date || U.today());
    const party = partyVal(b, 'party');
    const account = type === 'goods' ? '4501' : vOf(b, 'account');
    // the description is optional: without one, it says what the operation is
    const desc = vOf(b, 'desc').trim() || [type === 'goods' ? L2('بيع بضاعة', 'Sale of merchandise') : accLabel(account), partyName(b, 'party')].filter(Boolean).join(' – ');
    const doc = { customerId: party, date, dueDate: p.dueDate, account, desc, list, tradePct: trade, amount, vatRate: 0,
      receipts: p.initial > 0 ? [{ id: 'pv', date, amount: U.r2(Math.min(p.initial, total)), to: p.cash, initial: true }] : [] };
    if (type === 'goods') doc.cost = U.r2(nOf(b, 'cost'));
    if (nOf(b, 'freight') > 0) doc.freight = { amount: U.r2(nOf(b, 'freight')), from: '1101' };
    if (type === 'service' && vOf(b, 'timing') === 'period') doc.unearned = { start: vOf(b, 'earnStart') || date, months: Math.round(nOf(b, 'earnMonths')) };
    ['recv', 'terms', 'plan', 'noteDue', 'noteRate'].forEach(k => { if (p[k]) doc[k] = p[k]; });
    let err = '';
    if (!date) err = L2('أدخل التاريخ', 'Enter the date');
    else if (nOf(b, 'tradePct') < 0 || nOf(b, 'tradePct') >= 100) err = L2('نسبة الخصم التجاري بين 0 و100', 'The trade discount must be between 0 and 100%');
    else if (list < 0 || nOf(b, 'cost') < 0 || nOf(b, 'freight') < 0 || nOf(b, 'earnMonths') < 0) err = L2('لا يُقبل رقم سالب', 'No negative numbers');
    else if (!(amount > 0)) err = L2('أدخل المبلغ', 'Enter the amount');
    else if (type === 'goods' && !(doc.cost > 0)) err = L2('أدخل تكلفة البضاعة المباعة', 'Enter the cost of goods sold');
    else if (doc.unearned && !(doc.unearned.months > 0)) err = L2('حدد عدد أشهر المدة', 'Set the number of months');
    else err = payProblem(b, p, total, party) || cashShort(S.invoiceEntries({ ...doc, id: 'pv', number: '—' }), date);
    const sum = tradeSpan(list, trade, amount) + `<span>${t('col.total')}: <b>${money(amount)}</b> ${cur()}</span>` + (doc.freight ? `<span>${L2('مصروف الشحن على البائع', 'Shipping paid by the seller')}: <b>${money(doc.freight.amount)}</b></span>` : '') +
      (doc.unearned && doc.unearned.months > 0 ? `<span>${L2('يُكتسب شهرياً', 'Earned per month')}: <b>${money(amount / doc.unearned.months)}</b></span>` : '') +
      (termsText(doc, 'invoice') ? `<span>${esc(termsText(doc, 'invoice'))}</span>` : '');
    return { doc, err, sum };
  }
  function saleForm(opt) {
    opt = opt || {};
    const revOpts = S.state.accounts.filter(a => a.type === 'revenue' && !a.contra && !['4501', '4603', '4604'].includes(a.code)).map(a => [a.code, accName(a.code)]);
    openModal({
      title: L2('بيع / إيراد', 'Sale / revenue'), wide: true, submit: L2('تسجيل', 'Record'),
      body: `<div class="form-grid">
        <div class="span2">${pills('type', [['service', L2('تقديم خدمة / إيراد', 'Service / revenue')], ['goods', L2('بيع بضاعة', 'Sale of merchandise')]], opt.type || 'service')}</div>
        ${wrap('type:service', fld(t('f.revAccount'), sel('account', revOpts, opt.account || '4101')))}
        ${fld(t('f.customer'), sel('party', contactOpts('customer', true), opt.customerId || ''))}
        <div id="newContactBox">${fld(t('f.name') + ' *', inp('newContact'))}</div>
        ${fld(t('f.date') + ' *', inp('date', 'date', U.today(), 'required'))}
        ${fld(L2('البيان (اختياري)', 'Description (optional)'), inp('desc', 'text', ''))}
        ${fld(t('f.amount') + ' *', inp('list', 'number', '', NUM))}
        ${fld(L2('خصم تجاري % (اختياري)', 'Trade discount % (optional)'), inp('tradePct', 'number', '', PCT + ' placeholder="0"'))}
        ${fld(L2('الشحن والنقل (إن دفعه البائع)', 'Shipping & transport (if the seller pays)'), inp('freight', 'number', '', NUM + ' placeholder="0.00"'))}
        ${wrap('type:goods', fld(L2('تكلفة البضاعة المباعة', 'Cost of goods sold') + ' *', inp('cost', 'number', '', NUM)))}
        ${S.state.inv ? wrap('type:goods', fldDiv(L2('الكمية المباعة (لاقتراح التكلفة من بطاقة المخزون)', 'Units sold (to suggest the cost from the inventory card)'),
          `<div class="inline-btn">${inp('invQty', 'number', '', 'min="0" step="any" inputmode="decimal"')}<button type="button" class="btn btn-ghost btn-sm" id="invSuggest">${L2('اقترح التكلفة', 'Suggest cost')}</button></div><small class="muted" id="invSugNote"></small>`)) : ''}
        ${wrap('type:service', fldDiv(L2('الإيراد يخص', 'The revenue is for'), pills('timing', [['now', L2('الفترة الحالية', 'This period')], ['period', L2('مدة قادمة (مقدم، يُكتسب تلقائياً)', 'A coming period (earned automatically)')]], 'now')), true)}
        ${wrap('type:service;timing:period', fld(L2('بداية المدة', 'Period starts'), inp('earnStart', 'date', U.today())))}
        ${wrap('type:service;timing:period', fld(L2('المدة (عدد الأشهر)', 'Period (months)') + ' *', inp('earnMonths', 'number', '', 'min="1" step="1"')))}
        ${payBlock('sale')}
        </div><div class="preview-box" id="pv" style="margin-top:14px"></div><div id="entryPv"></div>`,
      init: b => {
        bindNewContact(b, 'party');
        const upd = () => {
          applyShow(b);
          const r = draftSale(b);
          showEntry(b, r, S.invoiceEntries({ ...r.doc, id: 'pv', number: '—' }));
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
        // cost of goods sold suggested from the inventory card with its costing method
        const sug = b.querySelector('#invSuggest');
        if (sug) sug.addEventListener('click', () => {
          const d = invData(), q = nOf(b, 'invQty'), note = b.querySelector('#invSugNote');
          if (!(q > 0)) { note.textContent = L2('أدخل الكمية أولاً', 'Enter the units first'); return; }
          const x = S.invCostFor(d, invMethod(d), q, vOf(b, 'date') || U.today());
          if (x.error) { note.textContent = L2(x.error.ar, x.error.en); return; }
          const el = b.querySelector('[name=cost]'); el.value = x.cost; el.dispatchEvent(new Event('input', { bubbles: true }));
          note.textContent = (INV_M().find(m => m[0] === invMethod(d)) || [])[1] + ': ' + x.parts.map(p => fmt(p.qty).replace(/\.00$/, '') + ' × ' + fmt(p.cost)).join(' + ') + ' = ' + fmt(x.cost) + L2(' — ويُضاف البيع إلى بطاقة المخزون عند التسجيل', ' — the sale is added to the inventory card when recorded');
        });
      },
      handler: (fd, b) => {
        const r = draftSale(b);
        if (r.err) return r.err;
        const c = resolveContact(fd, 'party', 'customer'); if (c.err) return c.err;
        const inv = S.addInvoice({ ...r.doc, customerId: c.id || null });
        // units entered for the cost suggestion: the sale also goes on the inventory card
        const q = vOf(b, 'type') === 'goods' ? nOf(b, 'invQty') : 0;
        if (q > 0 && S.state.inv) {
          const d = invData();
          d.moves.push({ id: U.uid(), date: inv.date, type: 'sell', qty: q, desc: inv.number });
          try { S.setTool('inv', d); } catch (ex) { if (!ex.user) throw ex; toast(tx(ex.user)); }
        }
        toast(t('inv.saved') + ' — ' + inv.number);
      },
    });
  }

  /* ---------- Purchases & expenses ---------- */
  const BUY_TYPES = () => [['expense', L2('مصروف', 'Expense')], ['goods', L2('شراء بضاعة (المخزون)', 'Merchandise (inventory)')], ['asset', L2('شراء أصل ثابت', 'Fixed asset')],
    ['supplies', L2('شراء مهمات', 'Supplies')], ['prepaid', L2('مصروف مدفوع مقدماً (بمهلة)', 'Prepaid expense (over a period)')]];
  const expAccOpts = () => S.state.accounts.filter(a => a.type === 'expense' && !['5001', '5706'].includes(a.code) && !S.DEPR_EXP_CODES.includes(a.code)).map(a => [a.code, accName(a.code)]);
  function buyAccount(b) {
    const type = vOf(b, 'type');
    // rent and insurance paid in advance have their own prepaid accounts
    return type === 'expense' ? vOf(b, 'expAcc') : type === 'goods' ? '1150' : type === 'asset' ? vOf(b, 'assetAcc') : type === 'supplies' ? '1402' : S.prepaidFor(vOf(b, 'ppAcc'));
  }
  function draftBuy(b) {
    const type = vOf(b, 'type'), date = vOf(b, 'date'), account = buyAccount(b);
    const list = U.r2(nOf(b, 'list')), trade = Math.min(100, Math.max(0, nOf(b, 'tradePct')));
    // a trade discount is not recorded on its own: the operation is recorded at the net amount (as in the course)
    const amount = U.r2(list * (1 - trade / 100)), total = amount;
    const p = readPay(b, 'buy', total, date || U.today());
    const party = partyVal(b, 'party');
    const typeLabel = (BUY_TYPES().find(x => x[0] === type) || [])[1];
    const desc = vOf(b, 'desc').trim() || [type === 'expense' || type === 'asset' ? accLabel(account) : typeLabel, partyName(b, 'party')].filter(Boolean).join(' – ');
    const doc = { supplierId: party, date, dueDate: p.dueDate, account, desc, list, tradePct: trade, amount, vatRate: 0,
      liab: p.liab || S.liabFor(account, party),
      payments: p.initial > 0 ? [{ id: 'pv', date, amount: U.r2(Math.min(p.initial, total)), from: p.cash, initial: true }] : [] };
    ['terms', 'plan', 'noteDue', 'noteRate'].forEach(k => { if (p[k]) doc[k] = p[k]; });
    if (type !== 'prepaid' && nOf(b, 'freight') > 0) doc.freight = { amount: U.r2(nOf(b, 'freight')), from: '1101' };
    const depr = type === 'asset' && !!S.ACCUM_OF[account];
    if (depr) doc.asset = { salvage: U.r2(nOf(b, 'salvage')), life: nOf(b, 'life'), start: vOf(b, 'dStart') || date };
    if (type === 'prepaid') doc.prepaid = { acc: vOf(b, 'ppAcc'), start: vOf(b, 'ppStart') || date, months: Math.round(nOf(b, 'ppMonths')) };
    let err = '';
    if (!date) err = L2('أدخل التاريخ', 'Enter the date');
    else if (nOf(b, 'tradePct') < 0 || nOf(b, 'tradePct') >= 100) err = L2('نسبة الخصم التجاري بين 0 و100', 'The trade discount must be between 0 and 100%');
    else if ([list, nOf(b, 'freight'), nOf(b, 'salvage'), nOf(b, 'life'), nOf(b, 'ppMonths')].some(v => v < 0)) err = L2('لا يُقبل رقم سالب', 'No negative numbers');
    else if (!(amount > 0)) err = L2('أدخل المبلغ', 'Enter the amount');
    else if (depr && !(doc.asset.life > 0)) err = L2('أدخل العمر الإنتاجي ليُحسب الإهلاك تلقائياً', 'Enter the useful life so depreciation is automatic');
    else if (depr && doc.asset.salvage > amount + (doc.freight ? doc.freight.amount : 0)) err = L2('قيمة الخردة أكبر من التكلفة', 'Salvage exceeds the cost');
    else if (type === 'prepaid' && !(doc.prepaid.months > 0)) err = L2('حدد المهلة بعدد الأشهر', 'Set the period in months');
    else err = payProblem(b, p, total, party) || cashShort(S.billEntries({ ...doc, id: 'pv', number: '—' }), date);
    const cost = U.r2(amount + (doc.freight ? doc.freight.amount : 0));
    const sum = tradeSpan(list, trade, amount) + `<span>${t('col.total')}: <b>${money(amount)}</b> ${cur()}</span>` +
      (doc.freight ? `<span>${L2('التكلفة مع الشحن', 'Cost with shipping')}: <b>${money(cost)}</b></span>` : '') +
      (depr && doc.asset.life > 0 ? `<span>${L2('الإهلاك السنوي (يُسجل تلقائياً)', 'Annual depreciation (automatic)')}: <b>${money((cost - doc.asset.salvage) / doc.asset.life)}</b></span>` : '') +
      (type === 'prepaid' && doc.prepaid.months > 0 ? `<span>${L2('يُستهلك شهرياً (تلقائياً)', 'Used per month (automatic)')}: <b>${money(amount / doc.prepaid.months)}</b></span>` : '') +
      (termsText(doc, 'bill') ? `<span>${esc(termsText(doc, 'bill'))}</span>` : '');
    return { doc, err, sum };
  }
  function purchaseForm(opt) {
    opt = opt || {};
    const assetAccs = S.state.accounts.filter(a => a.type === 'asset' && a.group === 'noncurrent' && !a.contra).map(a => [a.code, accName(a.code)]);
    openModal({
      title: L2('شراء / مصروف', 'Purchase / expense'), wide: true, submit: L2('تسجيل', 'Record'),
      body: `<div class="form-grid">
        <div class="span2">${pills('type', BUY_TYPES(), opt.type || 'expense')}</div>
        ${wrap('type:expense', fld(t('f.expAccount'), sel('expAcc', expAccOpts(), opt.account || '5301')))}
        ${wrap('type:asset', fld(L2('حساب الأصل', 'Asset account'), sel('assetAcc', assetAccs, '1521')))}
        ${wrap('type:prepaid', fld(L2('يصير مصروف', 'Becomes the expense'), sel('ppAcc', expAccOpts(), '5501')))}
        ${fld(t('f.supplier'), sel('party', contactOpts('supplier', true), opt.supplierId || ''))}
        <div id="newContactBox">${fld(t('f.name') + ' *', inp('newContact'))}</div>
        ${fld(t('f.date') + ' *', inp('date', 'date', U.today(), 'required'))}
        ${fld(L2('البيان (اختياري)', 'Description (optional)'), inp('desc', 'text', ''))}
        ${fld(t('f.amount') + ' *', inp('list', 'number', '', NUM))}
        ${fld(L2('خصم تجاري % (اختياري)', 'Trade discount % (optional)'), inp('tradePct', 'number', '', PCT + ' placeholder="0"'))}
        ${wrap('type:expense goods asset supplies', fld(L2('الشحن والنقل (يُضاف للتكلفة)', 'Shipping & transport (added to cost)'), inp('freight', 'number', '', NUM + ' placeholder="0.00"')))}
        <div data-show="type:asset" class="depr-only">${fld(L2('العمر الإنتاجي (سنوات)', 'Useful life (years)') + ' *', inp('life', 'number', '', 'min="0" step="0.5"'))}</div>
        <div data-show="type:asset" class="depr-only">${fld(L2('قيمة الخردة', 'Salvage value'), inp('salvage', 'number', '', NUM))}</div>
        <div data-show="type:asset" class="depr-only">${fld(L2('بداية الإهلاك', 'Depreciation starts'), inp('dStart', 'date', U.today()))}</div>
        ${wrap('type:prepaid', fld(L2('بداية المهلة', 'Period starts'), inp('ppStart', 'date', U.today())))}
        ${wrap('type:prepaid', fld(L2('المهلة (عدد الأشهر)', 'Period (months)') + ' *', inp('ppMonths', 'number', '', 'min="1" step="1"')))}
        ${payBlock('buy')}
        </div><div class="preview-box" id="pv" style="margin-top:14px"></div><div id="entryPv"></div>`,
      init: b => {
        bindNewContact(b, 'party');
        const upd = () => {
          applyShow(b);
          if (!S.ACCUM_OF[vOf(b, 'assetAcc')]) b.querySelectorAll('.depr-only').forEach(el => { el.style.display = 'none'; });
          const ca = b.querySelector('#cashAvail');
          if (ca) ca.textContent = L2('المتاح في النقدية بتاريخ العملية: ', 'Cash available on that date: ') + fmt(S.cashOn('1101', vOf(b, 'date') || U.today()));
          const r = draftBuy(b);
          showEntry(b, r, S.billEntries({ ...r.doc, id: 'pv', number: '—' }));
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        const r = draftBuy(b);
        if (r.err) return r.err;
        const c = resolveContact(fd, 'party', 'supplier'); if (c.err) return c.err;
        const doc = { ...r.doc, supplierId: c.id || null };
        // cash / accrued: the unpaid part (if any) goes to the supplier, or to accrued salaries / expenses
        if (['cash', 'accrued'].includes(vOf(b, 'method'))) doc.liab = S.liabFor(doc.account, c.id || null);
        const e = S.addExpense(doc);
        toast(t('exp.saved') + ' — ' + e.number);
      },
    });
  }

  /* ---------- Collect from a customer / pay a supplier (several documents, automatic discount) ---------- */
  function settleItems(kind, party) {
    const isC = kind === 'customer';
    const out = S.openItems(party, kind).items.filter(x => x.open > 0.004).map(x => x.doc
      ? { key: x.doc.id, docId: x.doc.id, doc: x.doc, ref: x.ref, date: x.date, open: x.open }
      : { key: 'j' + x.key, journal: true, ref: x.ref, date: x.date, open: x.open });
    const notes = isC ? S.state.invoices.filter(i => i.customerId === party && (i.recv || '1201') !== '1201')
      : S.state.expenses.filter(e => e.supplierId === party && ['2102', '2502'].includes(e.liab));
    notes.forEach(d => { const o = S.docOpen(isC ? 'invoice' : 'bill', d); if (o > 0.004) out.push({ key: d.id, docId: d.id, doc: d, ref: d.number, date: d.date, open: o, note: true }); });
    return out.sort((a, c) => a.date.localeCompare(c.date) || String(a.ref).localeCompare(String(c.ref)));
  }
  function settleForm(kind, partyId, docId) {
    const isC = kind === 'customer';
    const parties = S.state.contacts.filter(c => c.kind === kind);
    if (!parties.length) { toast(isC ? L2('أضف عميلاً أولاً', 'Add a customer first') : L2('أضف مورداً أولاً', 'Add a supplier first')); return; }
    const p0 = partyId && parties.some(c => c.id === partyId) ? partyId : parties[0].id;
    let items = [];
    openModal({
      title: isC ? L2('تحصيل من عميل', 'Collect from a customer') : L2('سداد لمورد', 'Pay a supplier'), wide: true,
      submit: isC ? L2('تسجيل التحصيل', 'Record collection') : L2('تسجيل السداد', 'Record payment'),
      body: `<div class="form-grid">
        ${fld(isC ? t('f.customer') : t('f.supplier'), sel('party', parties.map(c => [c.id, tx(c.name)]), p0))}
        ${fld(t('f.date'), inp('date', 'date', U.today(), 'required'))}
        <div class="span2" id="viaBox"></div></div>
        <div id="itemsBox" style="margin-top:12px"></div>
        <div class="preview-box" id="sumBox" style="margin-top:12px"></div><div id="entryPv"></div>`,
      init: b => {
        let first = true;
        const build = () => {
          const party = vOf(b, 'party');
          const adv = S.contactBalance(party, kind, 'advance');
          const viaOpts = cashOpts().concat(adv > 0.004 ? [[S.ADVANCE_ACC[kind], L2('من رصيد الدفعات المقدمة', 'From the advance balance') + ' (' + fmt(adv) + ')']] : []);
          b.querySelector('#viaBox').innerHTML = fld(isC ? t('f.paidTo') : t('f.payFrom'), sel('via', viaOpts, '1101'));
          items = settleItems(kind, party);
          const hasD = items.some(it => it.doc && S.termsInfo(it.doc)), hasI = items.some(it => it.doc && S.openInterest(it.doc));
          const rows = items.map((it, i) => {
            const nd = it.doc ? S.nextDue(isC ? 'invoice' : 'bill', it.doc) : null;
            const plan = it.doc && it.doc.plan && nd && nd.no;
            const def = plan ? Math.min(it.open, nd.amount) : it.open;
            const on = first && docId ? it.docId === docId : true;
            const info = it.doc ? termsText(it.doc, isC ? 'invoice' : 'bill') : L2('قيد يومية', 'Journal entry');
            return `<tr><td><input type="checkbox" name="pick_${i}" data-doc="${esc(it.docId || '')}" ${on ? 'checked' : ''}></td>
              <td class="ref">${esc(it.ref)}</td><td>${dateLabel(it.date)}</td><td class="num">${money(it.open)}</td>
              <td style="font-size:12.5px">${esc(info)}${plan ? `<br><span class="muted">${esc(L2(`القسط ${nd.no} من ${nd.of} بتاريخ ${nd.date}`, `Instalment ${nd.no} of ${nd.of} due ${nd.date}`))}</span>` : ''}</td>
              <td class="num" style="min-width:120px">${inp('amt_' + i, 'number', U.r2(def), NUM)}</td>
              ${hasD ? `<td class="num" id="disc_${i}">—</td>` : ''}${hasI ? `<td class="num" id="int_${i}">—</td>` : ''}<td class="num" id="cash_${i}"></td></tr>`;
          }).join('');
          b.querySelector('#itemsBox').innerHTML = items.length ? `<div class="table-wrap"><table class="je-lines settle-table"><thead><tr><th></th><th>${t('col.number')}</th><th>${t('col.date')}</th><th class="num">${L2('المتبقي', 'Open')}</th>
            <th>${L2('الشروط', 'Terms')}</th><th class="num">${L2('المسدد منه', 'Settle')}</th>${hasD ? `<th class="num">${L2('الخصم', 'Discount')}</th>` : ''}${hasI ? `<th class="num">${L2('الفائدة', 'Interest')}</th>` : ''}<th class="num">${isC ? L2('المحصل', 'Received') : L2('المدفوع', 'Paid')}</th></tr></thead><tbody>${rows}</tbody></table></div>`
            : `<p class="muted">${isC ? L2('لا يوجد رصيد مفتوح على هذا العميل.', 'Nothing open for this customer.') : L2('لا يوجد رصيد مفتوح لهذا المورد.', 'Nothing open for this supplier.')}</p>`;
          first = false;
        };
        const calc = () => {
          const date = vOf(b, 'date') || U.today(), via = vOf(b, 'via');
          let tS = 0, tD = 0, tI = 0, tC = 0;
          const agg = {};
          const addL = (acc, dr, cr) => { if (!acc) return; const x = agg[acc] || (agg[acc] = { dr: 0, cr: 0 }); x.dr += dr; x.cr += cr; };
          items.forEach((it, i) => {
            const on = b.querySelector(`[name="pick_${i}"]`).checked;
            const s = on ? Math.max(0, nOf(b, 'amt_' + i)) : 0;
            let dN = 0, dV = 0, cash = s, intr = 0, accr = 0, accAcc = isC ? '1204' : '2303';
            if (it.doc) {
              const d = S.discountSplit(s, S.autoDiscountPct(it.doc, date), it.doc.vatRate); dN = d.net; dV = d.vat; cash = d.cash;
              const si = S.openInterest(it.doc); if (si && on) { const ii = S.interestAt(si, date); intr = ii.interest; accr = ii.accrued; accAcc = S.intAcc(si); }
            }
            const dEl = b.querySelector('#disc_' + i), iEl = b.querySelector('#int_' + i);
            if (dEl) dEl.innerHTML = dN + dV > 0 ? money(dN + dV) : '—';
            if (iEl) iEl.innerHTML = intr > 0 ? money(intr) : '—';
            b.querySelector('#cash_' + i).innerHTML = on ? money(cash + intr) : '';
            if (!on || s <= 0) return;
            tS += s; tD += dN + dV; tI += intr; tC += cash + intr;
            const ctl = it.doc ? (isC ? (it.doc.recv || '1201') : (it.doc.liab || '2101')) : (isC ? '1201' : '2101');
            if (isC) { addL(ctl, 0, s); addL('4503', dN, 0); addL('2201', dV, 0); addL(accAcc, 0, accr); addL('4601', 0, Math.max(0, intr - accr)); }
            else { addL(ctl, s, 0); addL(S.state.settings.discEarned === 'account' ? '4604' : it.doc && it.doc.account, 0, dN); addL('1301', 0, dV); addL(accAcc, accr, 0); addL('5704', Math.max(0, intr - accr), 0); }
          });
          if (isC) addL(via, tC, 0); else addL(via, 0, tC);
          const lines = Object.entries(agg).map(([acc, x]) => ({ acc, dr: U.r2(x.dr), cr: U.r2(x.cr) })).filter(l => l.dr > 0.004 || l.cr > 0.004).sort((a, c) => (c.dr > 0) - (a.dr > 0));
          b.querySelector('#sumBox').innerHTML = `<span>${L2('المسدد من الأرصدة', 'Settled')}: <b>${money(tS)}</b></span>` + (tD > 0 ? `<span>${isC ? L2('خصم مسموح به', 'Discount allowed') : L2('خصم مكتسب', 'Discount earned')}: <b>${money(tD)}</b></span>` : '') +
            (tI ? `<span>${L2('فوائد', 'Interest')}: <b>${money(tI)}</b></span>` : '') + `<span>${isC ? L2('النقدية المحصلة', 'Cash received') : L2('النقدية المدفوعة', 'Cash paid')}: <b>${money(tC)}</b> ${cur()}</span>`;
          b.querySelector('#entryPv').innerHTML = tC > 0 ? previewEntries([{ desc: isC ? { ar: 'تحصيل من العميل', en: 'Collection' } : { ar: 'سداد للمورد', en: 'Payment' }, lines }]) : '';
          $('modalSubmit').disabled = !(tS > 0);
        };
        b.addEventListener('change', e => { if (e.target.name === 'party') build(); calc(); });
        b.addEventListener('input', calc);
        build(); calc();
      },
      handler: (fd, b) => {
        const rows = items.map((it, i) => b.querySelector(`[name="pick_${i}"]`).checked ? (it.doc ? { docId: it.docId, settle: nOf(b, 'amt_' + i) } : { journal: true, settle: nOf(b, 'amt_' + i) }) : null).filter(Boolean);
        S.settle(kind, vOf(b, 'party'), vOf(b, 'date'), vOf(b, 'via'), rows);
        toast(isC ? t('inv.collected.toast') : t('exp.paid.toast'));
      },
    });
  }

  /* ---------- Advances ---------- */
  function advanceForm(kind) {
    const isC = kind === 'customer';
    const revOpts = S.state.accounts.filter(a => a.type === 'revenue' && !a.contra && !['4501', '4603', '4604'].includes(a.code)).map(a => [a.code, accName(a.code)]);
    openModal({
      title: isC ? L2('تحصيل مقدم من عميل', 'Advance from a customer') : L2('سداد مقدم لمورد', 'Advance to a supplier'), submit: L2('تسجيل', 'Record'), wide: true,
      body: `<div class="form-grid">
        ${fld(isC ? t('f.customer') : t('f.supplier'), sel('party', contactOpts(kind), ''))}
        <div id="newContactBox">${fld(t('f.name') + ' *', inp('newContact'))}</div>
        ${fld(t('f.date') + ' *', inp('date', 'date', U.today(), 'required'))}
        ${fld(t('f.amount') + ' *', inp('amount', 'number', '', NUM))}
        ${fld(isC ? t('f.paidTo') : t('f.payFrom'), sel('cash', cashOpts(), '1101'))}
        ${fld(L2('البيان (اختياري)', 'Description (optional)'), inp('desc', 'text', ''))}
        ${isC ? `${fld(L2('يُكتسب', 'Earned'), sel('earnMode', [['apply', L2('عند إصدار فواتير العميل (يُخصم منها)', 'When the customer is invoiced (applied to invoices)')], ['time', L2('على مدة زمنية (يُسوّى تلقائياً)', 'Over a period (adjusted automatically)')]], 'apply'))}
          ${wrap('earnMode:time', fld(L2('حساب الإيراد', 'Revenue account'), sel('earnAcc', revOpts, '4602')))}
          ${wrap('earnMode:time', fld(L2('بداية المدة', 'Period starts'), inp('earnStart', 'date', U.today())))}
          ${wrap('earnMode:time', fld(L2('المدة (عدد الأشهر)', 'Period (months)'), inp('earnMonths', 'number', '', 'min="1" step="1"')))}` : ''}
        </div><div id="entryPv"></div>`,
      init: b => {
        bindNewContact(b, 'party');
        const upd = () => {
          applyShow(b);
          const amt = U.r2(nOf(b, 'amount')), adv = S.ADVANCE_ACC[kind];
          b.querySelector('#entryPv').innerHTML = amt > 0 ? previewEntries([{ desc: isC ? { ar: 'تحصيل مقدم من العميل', en: 'Advance received' } : { ar: 'سداد مقدم للمورد', en: 'Advance paid' },
            lines: isC ? [{ acc: vOf(b, 'cash'), dr: amt, cr: 0 }, { acc: adv, dr: 0, cr: amt }] : [{ acc: adv, dr: amt, cr: 0 }, { acc: vOf(b, 'cash'), dr: 0, cr: amt }] }]) : '';
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        const amt = U.r2(nOf(b, 'amount'));
        if (!(amt > 0)) return t('err.amount');
        if (isC && vOf(b, 'earnMode') === 'time' && !(nOf(b, 'earnMonths') > 0)) return L2('حدد المدة بعدد الأشهر', 'Set the period in months');
        const c = resolveContact(fd, 'party', kind); if (c.err) return c.err;
        const desc = (fd.get('desc') || '').trim();
        S.addAdvance(kind, { partyId: c.id, date: fd.get('date'), amount: amt, cash: fd.get('cash'), desc: desc || undefined,
          earn: isC && vOf(b, 'earnMode') === 'time' ? { acc: vOf(b, 'earnAcc'), start: vOf(b, 'earnStart'), months: Math.round(nOf(b, 'earnMonths')) } : null });
        toast(t('je.saved'));
      },
    });
  }

  /* ---------- Loans ---------- */
  function loanForm() {
    openModal({
      title: L2('الحصول على قرض', 'Borrow a loan'), submit: L2('تسجيل', 'Record'),
      body: `<div class="form-grid">
        ${fld(t('f.date') + ' *', inp('date', 'date', U.today(), 'required'))}
        ${fld(L2('مبلغ القرض', 'Loan amount') + ' *', inp('amount', 'number', '', NUM))}
        ${fld(L2('نوع القرض', 'Loan type'), sel('loan', [['2103', accName('2103')], ['2501', accName('2501')]], '2501'))}
        ${fld(L2('أودع في', 'Deposited to'), sel('cash', cashOpts(), '1101'))}
        ${fld(L2('نسبة الفائدة السنوية % (اختياري)', 'Annual interest % (optional)'), inp('rate', 'number', '', PCT))}
        ${fld(L2('تاريخ الاستحقاق (اختياري)', 'Maturity date (optional)'), inp('end', 'date', ''))}</div><div id="entryPv"></div>`,
      init: b => {
        const upd = () => {
          const amt = U.r2(nOf(b, 'amount'));
          b.querySelector('#entryPv').innerHTML = amt > 0 ? previewEntries([{ desc: { ar: 'الحصول على قرض', en: 'Loan received' }, lines: [{ acc: vOf(b, 'cash'), dr: amt, cr: 0 }, { acc: vOf(b, 'loan'), dr: 0, cr: amt }] }]) +
            (nOf(b, 'rate') > 0 ? `<p class="muted" style="margin-top:8px">${esc(L2('الفائدة الشهرية', 'Monthly interest'))}: ${money(amt * nOf(b, 'rate') / 100 / 12)}</p>` : '') : '';
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        S.addLoan({ date: fd.get('date'), amount: nOf(b, 'amount'), loan: fd.get('loan'), cash: fd.get('cash'), rate: nOf(b, 'rate'), end: fd.get('end') || null });
        toast(t('je.saved'));
      },
    });
  }
  function repayLoanForm(sid) {
    const loans = S.state.schedules.filter(s => s.type === 'interest' && s.loanAcc && !s.settled && !s.void);
    if (!loans.length) { tplForm('repay'); return; }
    openModal({
      title: L2('سداد قرض مع فوائده', 'Repay a loan with interest'), submit: L2('تسجيل', 'Record'),
      body: `<div class="form-grid">
        ${fld(L2('القرض', 'Loan'), sel('sid', loans.map(s => [s.id, s.name + ' — ' + fmt(s.principal) + ' @ ' + s.rate + '%']), sid || loans[0].id), true)}
        ${fld(t('f.date') + ' *', inp('date', 'date', U.today(), 'required'))}
        ${fld(L2('المسدد من أصل القرض', 'Principal repaid'), inp('principal', 'number', '', NUM))}
        ${fld(t('f.payFrom'), sel('cash', cashOpts(), '1101'))}</div>
        <div class="preview-box" id="pv" style="margin-top:12px"></div><div id="entryPv"></div>`,
      init: b => {
        const pr = b.querySelector('[name=principal]');
        const upd = e => {
          const s = loans.find(x => x.id === vOf(b, 'sid'));
          if (!e || e.target.name === 'sid') pr.value = s.principal;
          const p = U.r2(nOf(b, 'principal')), info = S.interestAt(s, vOf(b, 'date') || U.today());
          const lines = [{ acc: s.loanAcc, dr: p, cr: 0 }, { acc: S.intAcc(s), dr: info.accrued, cr: 0 }, { acc: '5704', dr: U.r2(info.interest - info.accrued), cr: 0 }, { acc: vOf(b, 'cash'), dr: 0, cr: U.r2(p + info.interest) }].filter(l => l.dr > 0.004 || l.cr > 0.004);
          b.querySelector('#pv').innerHTML = `<span>${L2('أصل القرض', 'Principal')}: <b>${money(s.principal)}</b></span><span>${L2('الفوائد حتى التاريخ', 'Interest to date')}: <b>${money(info.interest)}</b></span><span>${L2('منها مستحق سابقاً', 'Of which accrued')}: <b>${money(info.accrued)}</b></span>`;
          b.querySelector('#entryPv').innerHTML = p > 0 ? previewEntries([{ desc: { ar: 'سداد القرض وفوائده', en: 'Loan repayment' }, lines }]) : '';
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => { S.repayLoan(vOf(b, 'sid'), { date: fd.get('date'), principal: nOf(b, 'principal'), cash: fd.get('cash') }); toast(t('je.saved')); },
    });
  }

  /* ---------- Opening balances ---------- */
  function openingForm() {
    const accs = S.state.accounts.filter(a => ['asset', 'liability', 'equity'].includes(a.type) && !['1201', '2101', '3301'].includes(a.code));
    const custs = S.state.contacts.filter(c => c.kind === 'customer'), supps = S.state.contacts.filter(c => c.kind === 'supplier');
    const side = a => S.debitNormal(a) ? t('col.debit') : t('col.credit');
    const row = (name, label, sd) => `<tr><td>${label}</td><td class="muted" style="font-size:12px">${sd}</td><td class="num">${inp(name, 'number', '', NUM)}</td></tr>`;
    const newRows = (k, n) => Array.from({ length: n }, (_, i) => `<tr><td>${inp('new' + k + '_' + i, 'text', '', `placeholder="${k === 'C' ? L2('اسم عميل جديد', 'New customer name') : L2('اسم مورد جديد', 'New supplier name')}"`)}</td><td class="muted" style="font-size:12px">${k === 'C' ? t('col.debit') : t('col.credit')}</td><td class="num">${inp('newAmt' + k + '_' + i, 'number', '', NUM)}</td></tr>`).join('');
    const had = S.state.journals.some(j => j.opening && !j.reversedBy);
    const y = new Date().getFullYear();
    openModal({
      title: L2('أرصدة أول المدة', 'Opening balances'), wide: true, submit: L2('تسجيل الأرصدة', 'Record balances'),
      body: `${had ? `<div class="je-status bad" style="margin:0 0 12px">${L2('يوجد قيد أرصدة أول مدة مسجل مسبقاً.', 'Opening balances were already recorded.')}</div>` : ''}
        <div class="form-grid">${fld(t('f.date') + ' *', inp('date', 'date', y + '-01-01', 'required'))}</div>
        <div class="table-wrap" style="margin-top:12px"><table class="je-lines"><thead><tr><th>${t('col.account')}</th><th>${L2('الطبيعة', 'Side')}</th><th class="num">${L2('الرصيد', 'Balance')}</th></tr></thead><tbody>
        ${S.TYPES.filter(x => ['asset', 'liability', 'equity'].includes(x)).map(type => `<tr data-nosearch><td colspan="3" class="group-row">${t('type.' + type)}</td></tr>` +
          accs.filter(a => a.type === type).map(a => row('ob_' + a.code, esc(accName(a.code)), side(a))).join('') +
          (type === 'asset' ? `<tr data-nosearch><td colspan="3" class="group-row">${esc(accName('1201'))}</td></tr>` + custs.map(c => row('oc_' + c.id, esc(tx(c.name)), t('col.debit'))).join('') + newRows('C', 3) : '') +
          (type === 'liability' ? `<tr data-nosearch><td colspan="3" class="group-row">${esc(accName('2101'))}</td></tr>` + supps.map(c => row('os_' + c.id, esc(tx(c.name)), t('col.credit'))).join('') + newRows('S', 3) : '')).join('')}
        </tbody></table></div>
        <div class="preview-box" id="obSum" style="margin-top:12px"></div>
        <button type="button" class="btn btn-ghost btn-sm" id="obFill" style="margin-top:8px">${L2('أكمل الفرق في رأس المال', 'Put the difference in capital')}</button>
        <p class="muted" style="font-size:12.5px;margin-top:8px">${L2('لحساب إهلاك الأصول القائمة تلقائياً، أضفها بعد ذلك إلى سجل الأصول من صفحة الأصول والالتزامات.', 'To depreciate existing assets automatically, add them to the asset register on the Assets & Liabilities page afterwards.')}</p>`,
      init: b => {
        const tot = () => {
          let dr = 0, cr = 0;
          accs.forEach(a => { const v = nOf(b, 'ob_' + a.code); if (S.debitNormal(a)) dr += v; else cr += v; });
          custs.forEach(c => { dr += nOf(b, 'oc_' + c.id); }); supps.forEach(c => { cr += nOf(b, 'os_' + c.id); });
          for (let i = 0; i < 3; i++) { dr += nOf(b, 'newAmtC_' + i); cr += nOf(b, 'newAmtS_' + i); }
          return { dr: U.r2(dr), cr: U.r2(cr) };
        };
        const upd = () => {
          const x = tot(), d = U.r2(x.dr - x.cr);
          b.querySelector('#obSum').innerHTML = `<span>${t('col.debit')}: <b>${money(x.dr)}</b></span><span>${t('col.credit')}: <b>${money(x.cr)}</b></span><span>${Math.abs(d) < 0.005 ? '✓ ' + L2('متوازن', 'Balanced') : L2('الفرق', 'Difference') + ': <b>' + money(Math.abs(d)) + '</b>'}</span>`;
          $('modalSubmit').disabled = !(x.dr > 0) || Math.abs(d) > 0.004;
        };
        b.querySelector('#obFill').addEventListener('click', () => {
          const x = tot(), d = U.r2(x.dr - x.cr), cap = b.querySelector('[name=ob_3101]');
          cap.value = U.r2((+cap.value || 0) + d) || ''; upd();
        });
        b.addEventListener('input', upd); upd();
      },
      handler: (fd, b) => {
        if (accs.some(a => nOf(b, 'ob_' + a.code) < 0)) return L2('لا يُقبل رقم سالب', 'No negative numbers');
        const lines = [];
        const put = (acc, v, ct) => { if (!(v > 0)) return; const a = S.account(acc); const l = S.debitNormal(a) ? { acc, dr: U.r2(v), cr: 0 } : { acc, dr: 0, cr: U.r2(v) }; if (ct) l.ct = ct; lines.push(l); };
        accs.forEach(a => put(a.code, nOf(b, 'ob_' + a.code)));
        custs.forEach(c => put('1201', nOf(b, 'oc_' + c.id), c.id));
        supps.forEach(c => put('2101', nOf(b, 'os_' + c.id), c.id));
        for (let i = 0; i < 3; i++) {
          [['C', 'customer', '1201'], ['S', 'supplier', '2101']].forEach(([k, kind, acc]) => {
            const name = vOf(b, 'new' + k + '_' + i).trim(), v = nOf(b, 'newAmt' + k + '_' + i);
            if (v > 0 && !name) throw Object.assign(new Error('name'), { user: { ar: 'أدخل اسم الجهة للرصيد الجديد', en: 'Enter the name for the new balance' } });
            if (v > 0) put(acc, v, S.addContact({ kind, name, phone: '', email: '' }).id);
          });
        }
        S.addOpening(fd.get('date'), lines);
        toast(L2('تم تسجيل أرصدة أول المدة', 'Opening balances recorded'));
      },
    });
  }

  /* ---------- Asset register ---------- */
  const deprAccs = () => Object.keys(S.ACCUM_OF).filter(c => S.account(c)).map(c => [c, accName(c)]);
  function registerAssetForm() {
    openModal({
      title: L2('إضافة أصل قائم إلى سجل الأصول', 'Add an existing asset to the register'), submit: L2('إضافة', 'Add'),
      body: `<div class="form-grid">
        ${fld(L2('حساب الأصل', 'Asset account'), sel('acc', deprAccs(), '1521'))}
        ${fld(L2('اسم الأصل', 'Asset name') + ' *', inp('name', 'text', '', 'required'))}
        ${fld(L2('التكلفة', 'Cost') + ' *', inp('cost', 'number', '', NUM))}
        ${fld(L2('قيمة الخردة', 'Salvage value'), inp('salvage', 'number', '', NUM))}
        ${fld(L2('العمر الإنتاجي (سنوات)', 'Useful life (years)') + ' *', inp('life', 'number', '', 'min="0" step="0.5"'))}
        ${fld(L2('تاريخ بداية الإهلاك', 'Depreciation start date') + ' *', inp('start', 'date', '', 'required'))}
        ${fld(L2('مجمع إهلاكه المسجل حتى الآن', 'Accumulated depreciation recorded so far'), inp('accum', 'number', '', NUM), true)}</div>
        <p class="muted" style="font-size:12.5px;margin-top:10px">${L2('لا يُسجل قيد هنا؛ يُستخدم السجل لحساب الإهلاك القادم تلقائياً.', 'Nothing is posted here; the register drives future depreciation.')}</p>`,
      handler: (fd, b) => {
        S.registerAsset({ acc: fd.get('acc'), name: (fd.get('name') || '').trim(), cost: nOf(b, 'cost'), salvage: nOf(b, 'salvage'), life: nOf(b, 'life'), start: fd.get('start'), accumStart: nOf(b, 'accum') });
        toast(L2('أُضيف الأصل إلى السجل', 'Asset added to the register'));
      },
    });
  }
  /** Period for a prepaid expense / unearned revenue already on the books. */
  function spreadForm(type) {
    const pre = type === 'prepaid';
    const opts = pre ? expAccOpts() : S.state.accounts.filter(a => a.type === 'revenue' && !a.contra && a.code !== '4501').map(a => [a.code, accName(a.code)]);
    openModal({
      title: pre ? L2('تحديد مهلة مصروف مقدم', 'Set a prepaid expense period') : L2('تحديد مدة إيراد مقدم', 'Set an unearned revenue period'), submit: L2('حفظ', 'Save'),
      body: `<div class="form-grid">
        ${fld(L2('البيان', 'Name') + ' *', inp('name', 'text', '', 'required'))}
        ${fld(t('f.amount') + ' *', inp('amount', 'number', '', NUM))}
        ${fld(pre ? L2('يصير مصروف', 'Becomes the expense') : L2('يصير إيراد', 'Becomes the revenue'), sel('acc', opts, pre ? '5501' : '4602'))}
        ${pre ? fld(L2('مسجل في حساب', 'Recorded in'), sel('asset', S.PREPAID_ACCS.filter(c => S.account(c)).map(c => [c, accName(c)]), (() => { const m = S.sums(S.ledger(), null, null); return S.PREPAID_ACCS.find(c => S.balOf(c, m) > 0.004) || '1401'; })())) : ''}
        ${fld(L2('بداية المدة', 'Starts'), inp('start', 'date', U.today()))}
        ${fld(L2('المدة (عدد الأشهر)', 'Months') + ' *', inp('months', 'number', '', 'min="1" step="1"'))}</div>`,
      handler: (fd, b) => {
        S.addSpread({ type: pre ? 'prepaid' : 'unearned', name: (fd.get('name') || '').trim(), amount: nOf(b, 'amount'), acc: fd.get('acc'), asset: fd.get('asset') || undefined, start: fd.get('start'), months: Math.round(nOf(b, 'months')) });
        toast(t('set.saved'));
      },
    });
  }
  function sellAssetForm(sid) {
    const regs = S.state.schedules.filter(s => s.type === 'depr' && !s.disposed && !s.void);
    if (!regs.length) { tplForm('sell_asset'); return; }
    openModal({
      title: L2('بيع أصل ثابت', 'Sell a fixed asset'), wide: true, submit: L2('تسجيل البيع', 'Record sale'),
      body: `<div class="form-grid">
        ${fld(L2('الأصل', 'Asset'), sel('sid', regs.map(s => [s.id, s.name + ' — ' + accLabel(s.acc)]), sid || regs[0].id), true)}
        ${fld(t('f.date') + ' *', inp('date', 'date', U.today(), 'required'))}
        ${fld(L2('سعر البيع', 'Sale price') + ' *', inp('price', 'number', '', NUM))}
        ${fld(L2('المحصل نقداً', 'Collected in cash'), inp('cash', 'number', '', NUM))}
        ${fld(L2('النقدية في', 'Cash to'), sel('to', cashOpts(), '1101'))}
        ${fld(L2('الباقي يسجل في', 'Balance recorded in'), sel('restAcc', [['1201', accName('1201')], ['1202', accName('1202')]], '1201'))}
        ${fld(t('f.customer'), sel('party', [['', '—']].concat(S.state.contacts.filter(c => c.kind === 'customer').map(c => [c.id, tx(c.name)])), ''))}</div>
        <div class="preview-box" id="pv" style="margin-top:12px"></div><div id="entryPv"></div>`,
      init: b => {
        const upd = () => {
          const s = regs.find(x => x.id === vOf(b, 'sid')), date = vOf(b, 'date') || U.today();
          const catchUp = date >= s.start ? S.schedDue(s, date) : 0;
          const cost = S.schedCost(s), accum = U.r2(S.assetAccum(s) + catchUp), bv = U.r2(cost - accum);
          const price = U.r2(nOf(b, 'price')), cash = U.r2(nOf(b, 'cash')), gain = U.r2(price - bv), rest = U.r2(price - cash);
          b.querySelector('#pv').innerHTML = `<span>${L2('التكلفة', 'Cost')}: <b>${money(cost)}</b></span><span>${L2('إهلاك حتى تاريخ البيع يُسجل تلقائياً', 'Depreciation to the sale date (automatic)')}: <b>${money(catchUp)}</b></span>
            <span>${L2('مجمع الإهلاك', 'Accumulated')}: <b>${money(accum)}</b></span><span>${L2('القيمة الدفترية', 'Book value')}: <b>${money(bv)}</b></span>
            <span>${gain >= 0 ? L2('ربح البيع', 'Gain') : L2('خسارة البيع', 'Loss')}: <b>${money(Math.abs(gain))}</b></span>`;
          const entries = [];
          if (catchUp > 0) entries.push({ desc: { ar: 'إهلاك ' + s.name + ' حتى تاريخ البيع', en: 'Depreciation to the sale date' }, lines: [{ acc: S.deprExp(s), dr: catchUp, cr: 0 }, { acc: s.accum, dr: 0, cr: catchUp }] });
          if (price > 0 || cash > 0) entries.push({ desc: { ar: 'بيع ' + s.name, en: 'Sale of ' + s.name }, lines: [{ acc: vOf(b, 'to'), dr: cash, cr: 0 }, { acc: vOf(b, 'restAcc'), dr: rest > 0 ? rest : 0, cr: 0 }, { acc: s.accum, dr: accum, cr: 0 },
            { acc: '5706', dr: gain < 0 ? -gain : 0, cr: 0 }, { acc: s.acc, dr: 0, cr: cost }, { acc: '4603', dr: 0, cr: gain > 0 ? gain : 0 }].filter(l => l.dr > 0.004 || l.cr > 0.004) });
          b.querySelector('#entryPv').innerHTML = cash > price + 0.004 ? `<div class="je-status bad">${L2('المحصل أكبر من السعر', 'Collected exceeds the price')}</div>` : previewEntries(entries);
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        const price = nOf(b, 'price'), cash = nOf(b, 'cash');
        if (price - cash > 0.004 && vOf(b, 'restAcc') === '1201' && !vOf(b, 'party')) return L2('اختر العميل للمبلغ الآجل', 'Choose the customer for the amount on account');
        const r = S.sellAsset(vOf(b, 'sid'), { date: fd.get('date'), price, cash, to: fd.get('to'), restAcc: fd.get('restAcc'), contactId: vOf(b, 'party') || null });
        toast(r.gain >= 0 ? L2('تم البيع — ربح ', 'Sold — gain ') + fmt(r.gain) : L2('تم البيع — خسارة ', 'Sold — loss ') + fmt(-r.gain));
      },
    });
  }

  /** Statement of account for a customer / supplier. */
  function statementModal(id, kind) {
    const rows = S.statement(id, kind);
    const body = rows.map(r => `<tr><td>${dateLabel(r.date)}</td><td class="ref">${esc(r.ref)}</td><td>${esc(descText(r.desc))}<br><span class="muted" style="font-size:12px">${esc(accLabel(r.acc))}</span></td>
      <td class="num">${r.dr ? money(r.dr) : ''}</td><td class="num">${r.cr ? money(r.cr) : ''}</td><td class="num">${money(r.bal)}</td></tr>`).join('') || empty(6);
    openModal({
      title: L2('كشف حساب: ', 'Statement: ') + contactName(id), wide: true,
      body: `<div class="table-wrap"><table><thead><tr><th>${t('col.date')}</th><th>${t('col.ref')}</th><th>${t('col.desc')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th><th class="num">${t('col.balance')}</th></tr></thead><tbody>${body}</tbody></table></div>
        <div class="preview-box" style="margin-top:12px"><span>${kind === 'customer' ? L2('المستحق على العميل', 'Owed by the customer') : L2('المستحق للمورد', 'Owed to the supplier')}: <b>${money(S.contactBalance(id, kind))}</b></span>
        <span>${L2('دفعات مقدمة', 'Advances')}: <b>${money(S.contactBalance(id, kind, 'advance'))}</b></span></div>`,
    });
  }

  /* ---------- Manual journal entry: type-to-search accounts, the other side balances itself ---------- */
  function journalForm(pre) {
    pre = pre || {};
    const codes = S.state.accounts.map(a => a.code);
    // a line that names its own customer / supplier (e.g. opening balances) keeps it while its account is unchanged
    const lineRow = l => `<tr${l ? ' data-touched="1"' : ''}${l && l.ct ? ` data-ct="${esc(l.ct)}" data-acc="${esc(l.acc)}"` : ''}>
      <td>${accPick('acc', codes, l && l.acc)}</td>
      <td class="num">${inp('dr', 'number', l && +l.dr ? l.dr : '', NUM + ' placeholder="0.00"')}</td>
      <td class="num">${inp('cr', 'number', l && +l.cr ? l.cr : '', NUM + ' placeholder="0.00"')}</td>
      <td><button type="button" class="icon-btn" data-rm aria-label="remove">&times;</button></td></tr>`;
    const init = pre.lines && pre.lines.length >= 2 ? pre.lines : [null, null];
    const editing = !!pre.editId;
    openModal({
      title: editing ? L2('تعديل القيد ', 'Edit entry ') + (pre.number || '') : t('je.newTitle'), wide: true, submit: editing ? L2('حفظ التعديل', 'Save changes') : undefined,
      body: `${editing ? `<div class="rule-box" style="margin-bottom:12px">${esc(pre.note || L2('غيّر المبلغ أو التاريخ أو البيان أو الحسابات ثم اضغط «حفظ التعديل». القيد يجب أن يبقى متوازناً.', 'Change the amount, date, description or accounts, then save. The entry must stay balanced.'))}</div>` : ''}<div class="form-grid">
        ${fld(t('f.date') + ' *', inp('date', 'date', pre.date || U.today(), 'required'))}
        ${fld(L2('نوع القيد', 'Entry type'), sel('kind', [['regular', L2('قيد يومية عادي', 'Regular entry')], ['adjusting', L2('قيد تسوية (نهاية الفترة)', 'Adjusting entry (period end)')]], pre.kind || 'regular'))}
        ${fld(t('f.desc') + ' *', inp('desc', 'text', pre.desc || '', 'required'), true)}
        <div class="span2" id="ctBox">${contactField()}</div></div>
        <h4 class="form-h">${t('je.lines')}</h4>
        <div class="table-wrap"><table class="je-lines"><thead><tr><th style="width:50%">${t('col.account')}</th><th class="num">${t('col.debit')}</th><th class="num">${t('col.credit')}</th><th></th></tr></thead>
        <tbody id="jeBody">${init.map(lineRow).join('')}</tbody>
        <tfoot><tr><td><button type="button" class="btn btn-ghost btn-sm" id="jeAdd">${t('je.addLine')}</button></td>
          <td class="num" id="jeDr"></td><td class="num" id="jeCr"></td><td></td></tr></tfoot></table></div>
        <div class="je-status" id="jeStatus"></div><div id="jeEq"></div>`,
      init: b => {
        if (pre.contactId) { const c = contact(pre.contactId); if (c) { const s = b.querySelector(c.kind === 'customer' ? '[name=ctCustomer]' : '[name=ctSupplier]'); if (s) s.value = c.id; } }
        const tb = b.querySelector('#jeBody');
        const rows = () => [...tb.querySelectorAll('tr')];
        const read = () => rows().map(tr => { const acc = codeOf(tr.querySelector('[name=acc]').value); return { acc, dr: +tr.querySelector('[name=dr]').value || 0, cr: +tr.querySelector('[name=cr]').value || 0, ct: tr.dataset.ct && tr.dataset.acc === acc ? tr.dataset.ct : undefined }; });
        // the last line the user has not typed an amount in takes the difference, so the entry balances itself
        const autoBalance = () => {
          const rs = rows(), auto = rs.slice().reverse().find(tr => !tr.dataset.touched);
          if (!auto) return;
          let d = 0;
          rs.forEach(tr => { if (tr !== auto) d += (+tr.querySelector('[name=dr]').value || 0) - (+tr.querySelector('[name=cr]').value || 0); });
          d = U.r2(d);
          auto.querySelector('[name=dr]').value = d < 0 ? -d : '';
          auto.querySelector('[name=cr]').value = d > 0 ? d : '';
        };
        const upd = () => {
          const lines = read();
          const dr = U.r2(lines.reduce((s, l) => s + l.dr, 0)), cr = U.r2(lines.reduce((s, l) => s + l.cr, 0));
          b.querySelector('#jeDr').innerHTML = money(dr); b.querySelector('#jeCr').innerHTML = money(cr);
          const neg = lines.some(l => l.dr < 0 || l.cr < 0);
          const badAcc = rows().some(tr => (+tr.querySelector('[name=dr]').value || +tr.querySelector('[name=cr]').value) && !codeOf(tr.querySelector('[name=acc]').value));
          const ok = !neg && !badAcc && dr > 0 && Math.abs(dr - cr) < 0.005;
          toggleContact(b, lines);
          const st = b.querySelector('#jeStatus');
          st.className = 'je-status ' + (ok ? 'ok' : 'bad');
          st.innerHTML = neg ? esc(L2('لا يُقبل مبلغ سالب', 'Negative amounts are not allowed')) : badAcc ? esc(L2('اختر الحساب من القائمة لكل سطر فيه مبلغ', 'Pick an account from the list for every line with an amount')) : ok ? t('je.balanced') : t('je.unbalanced', fmt(Math.abs(dr - cr)));
          b.querySelector('#jeEq').innerHTML = ok ? eqEffect(lines) : '';
          $('modalSubmit').disabled = !ok;
        };
        tb.addEventListener('input', e => {
          if (e.target.name !== 'dr' && e.target.name !== 'cr') return;
          const tr = e.target.closest('tr');
          tr.dataset.touched = '1';
          if (e.target.value) tr.querySelector(e.target.name === 'dr' ? '[name=cr]' : '[name=dr]').value = '';
          autoBalance();
        });
        b.querySelector('#jeAdd').addEventListener('click', () => { tb.insertAdjacentHTML('beforeend', lineRow()); upd(); });
        tb.addEventListener('click', e => { if (e.target.closest('[data-rm]') && tb.children.length > 2) { e.target.closest('tr').remove(); autoBalance(); upd(); } });
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        if (!fd.get('date') || !(fd.get('desc') || '').trim()) return t('err.required');
        const lines = [];
        for (const tr of b.querySelectorAll('#jeBody tr')) {
          const dr = U.r2(+tr.querySelector('[name=dr]').value || 0), cr = U.r2(+tr.querySelector('[name=cr]').value || 0);
          if (!dr && !cr) continue;
          if (dr && cr) return t('je.lineBoth');
          const acc = codeOf(tr.querySelector('[name=acc]').value);
          if (!acc) return L2('اختر الحساب من القائمة لكل سطر فيه مبلغ', 'Pick an account from the list for every line with an amount');
          lines.push({ acc, dr, cr, ct: tr.dataset.ct && tr.dataset.acc === acc ? tr.dataset.ct : undefined });
        }
        if (lines.length < 2) return t('je.needTwo');
        const contactId = pickContact(fd, lines);
        if (editing) {
          // a description the user did not touch keeps its two languages
          const j = S.state.journals.find(x => x.id === pre.editId);
          const desc = j && fd.get('desc').trim() === descText(j.desc) ? j.desc : fd.get('desc').trim();
          S.editJournal(pre.editId, { date: fd.get('date'), desc, kind: fd.get('kind'), lines, contactId: contactId || (lines.some(l => ['1201', '2101'].includes(l.acc)) ? (j && j.contactId) || null : null) });
          toast(L2('تم حفظ التعديل', 'Changes saved'));
          return;
        }
        S.addJournal({ date: fd.get('date'), desc: fd.get('desc').trim(), kind: fd.get('kind'), lines, contactId });
        toast(t('je.saved'));
      },
    });
  }

  /* ---------- Capital: Dr Cash, Cr Capital — nothing else to choose ---------- */
  function capitalForm(pre) {
    pre = pre || {};
    openModal({
      title: L2('رأس المال', 'Capital'), submit: L2('تسجيل', 'Record'),
      body: `<div class="form-grid">
        ${fld(L2('رأس المال المستثمر', 'Capital invested') + ' *', inp('amount', 'number', pre.amount || '', NUM))}
        ${fld(t('f.date'), inp('date', 'date', pre.date || U.today(), 'required'))}</div><div id="entryPv"></div>`,
      init: b => {
        const upd = () => {
          const a = U.r2(nOf(b, 'amount'));
          b.querySelector('#entryPv').innerHTML = a > 0 ? previewEntries([{ desc: { ar: 'رأس المال المستثمر', en: 'Capital invested' }, lines: [{ acc: '1101', dr: a, cr: 0 }, { acc: '3101', dr: 0, cr: a }] }]) : '';
        };
        b.addEventListener('input', upd); upd();
      },
      handler: (fd, b) => {
        const a = U.r2(nOf(b, 'amount'));
        if (!(a > 0)) return t('err.amount');
        S.addJournal({ date: fd.get('date'), desc: { ar: 'رأس المال المستثمر', en: 'Capital invested' }, capital: true, lines: [{ acc: '1101', dr: a, cr: 0 }, { acc: '3101', dr: 0, cr: a }] });
        toast(t('je.saved'));
      },
    });
  }

  /* ---------- Returns & allowances (purchases or sales) ---------- */
  function returnForm(opt) {
    opt = opt || {};
    const sideNow = opt.side === 'sale' ? 'sale' : 'purchase';
    openModal({
      title: L2('مردودات ومسموحات', 'Returns & allowances'), wide: true, submit: L2('تسجيل', 'Record'),
      body: `<div class="form-grid">
        <div class="span2">${pills('side', [['purchase', L2('مردودات ومسموحات المشتريات (إلى المورد)', 'Purchase returns & allowances (to a supplier)')], ['sale', L2('مردودات ومسموحات المبيعات (من العميل)', 'Sales returns & allowances (from a customer)')]], sideNow)}</div>
        ${wrap('side:purchase', fld(t('f.supplier'), sel('supplier', contactOpts('supplier', true), sideNow === 'purchase' ? opt.partyId || '' : '')))}
        ${wrap('side:sale', fld(t('f.customer'), sel('customer', contactOpts('customer', true), sideNow === 'sale' ? opt.partyId || '' : '')))}
        <div id="newContactBox">${fld(t('f.name') + ' *', inp('newContact'))}</div>
        ${fld(t('f.date') + ' *', inp('date', 'date', opt.date || U.today(), 'required'))}
        ${fld(L2('مردودات (بضاعة أُرجعت)', 'Returns (goods sent back)'), inp('returns', 'number', opt.returns || '', NUM + ' placeholder="0.00"'))}
        ${fld(L2('مسموحات (تخفيض في السعر)', 'Allowances (price reduction)'), inp('allowances', 'number', opt.allowances || '', NUM + ' placeholder="0.00"'))}
        ${wrap('side:sale', fld(L2('تكلفة البضاعة المرتدة (تعود للمخزون)', 'Cost of the goods returned (back to inventory)'), inp('cost', 'number', opt.cost || '', NUM)))}
        ${fld(L2('البيان (اختياري)', 'Description (optional)'), inp('desc', 'text', ''))}
        ${fldDiv(L2('التسوية', 'Settled by'), pills('settle', [['account', L2('تخفيض الرصيد المستحق (على الحساب)', 'Reducing the balance (on account)')], ['cash', L2('نقداً (استرداد / رد نقدية)', 'In cash (refund)')]], opt.settle || 'account'), true)}
        </div><div class="preview-box" id="pv" style="margin-top:14px"></div><div id="entryPv"></div>`,
      init: b => {
        const box = b.querySelector('#newContactBox');
        const upd = () => {
          applyShow(b);
          box.style.display = vOf(b, vOf(b, 'side') === 'sale' ? 'customer' : 'supplier') === '__new' ? '' : 'none';
          const r = draftReturn(b);
          b.querySelector('#pv').innerHTML = r.sum;
          b.querySelector('#entryPv').innerHTML = (r.err && r.total > 0 ? `<div class="je-status bad">${esc(r.err)}</div>` : '') + (r.warn ? `<div class="je-status warn">${esc(r.warn)}</div>` : '') +
            (r.total > 0 ? previewEntries(r.entries) : `<p class="muted pv-empty">${L2('اكتب قيمة المردودات أو المسموحات ليظهر القيد هنا.', 'Enter the returns or allowances to see the entry here.')}</p>`);
          $('modalSubmit').disabled = !!r.err;
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        const r = draftReturn(b);
        if (r.err) return r.err;
        const side = vOf(b, 'side'), kind = side === 'sale' ? 'customer' : 'supplier';
        const c = resolveContact(fd, kind, kind); if (c.err) return c.err;
        S.addReturn(side, { partyId: c.id, date: vOf(b, 'date'), returns: nOf(b, 'returns'), allowances: nOf(b, 'allowances'), cost: side === 'sale' ? nOf(b, 'cost') : 0, settle: vOf(b, 'settle'), desc: vOf(b, 'desc').trim() || undefined });
        toast(L2('تم تسجيل المردودات والمسموحات', 'Returns & allowances recorded'));
      },
    });
  }
  function draftReturn(b) {
    const sale = vOf(b, 'side') === 'sale', kind = sale ? 'customer' : 'supplier', date = vOf(b, 'date');
    const ret = U.r2(nOf(b, 'returns')), allow = U.r2(nOf(b, 'allowances')), cost = sale ? U.r2(nOf(b, 'cost')) : 0, total = U.r2(ret + allow);
    const pv = vOf(b, kind), onAcc = vOf(b, 'settle') !== 'cash';
    const party = pv || null, name = pv === '__new' ? vOf(b, 'newContact').trim() : pv ? contactName(pv) : '';
    const desc = vOf(b, 'desc').trim() || ((sale ? L2('مردودات ومسموحات مبيعات', 'Sales returns & allowances') : L2('مردودات ومسموحات مشتريات', 'Purchase returns & allowances')) + (name ? ' – ' + name : ''));
    const entries = [];
    if (sale) {
      entries.push({ desc, lines: [{ acc: '4502', dr: total, cr: 0 }, { acc: onAcc ? '1201' : '1101', dr: 0, cr: total }] });
      if (ret > 0 && cost > 0) entries.push({ desc: L2('إعادة البضاعة المرتدة إلى المخزون بالتكلفة', 'Returned goods back to inventory at cost'), lines: [{ acc: '1150', dr: cost, cr: 0 }, { acc: '5001', dr: 0, cr: cost }] });
    } else entries.push({ desc, lines: [{ acc: onAcc ? '2101' : '1101', dr: total, cr: 0 }, { acc: '1150', dr: 0, cr: total }] });
    let err = '', warn = '';
    if (!date) err = L2('أدخل التاريخ', 'Enter the date');
    else if (ret < 0 || allow < 0 || cost < 0) err = L2('لا يُقبل رقم سالب', 'No negative numbers');
    else if (!(total > 0)) err = L2('أدخل قيمة المردودات أو المسموحات', 'Enter the returns or the allowances');
    else if (onAcc && !party) err = sale ? L2('اختر العميل', 'Choose the customer') : L2('اختر المورد', 'Choose the supplier');
    else if (!onAcc && sale) err = cashShort(entries, date);
    if (!err && onAcc && party && party !== '__new') {
      const owed = S.contactBalance(party, kind);
      if (total > owed + 0.004) warn = sale ? L2(`المستحق على العميل ${fmt(owed)} أقل من ${fmt(total)}؛ سيصبح له رصيد دائن بالفرق. إن كان قد دفع، اختر «نقداً».`, `The customer owes ${fmt(owed)}, less than ${fmt(total)}.`)
        : L2(`المستحق للمورد ${fmt(owed)} أقل من ${fmt(total)}؛ سيصبح المورد مديناً لنا بالفرق. سجّل الشراء على الحساب أولاً، أو اختر «نقداً» إن استرددت المبلغ.`, `The supplier is owed ${fmt(owed)}, less than ${fmt(total)}.`);
    }
    if (!err && party === '__new' && onAcc) warn = L2('جهة جديدة لم يُسجل عليها شراء أو بيع بعد.', 'A new contact with nothing recorded yet.');
    if (!err && !sale && date) { const inv = S.balOf('1150', S.sums(S.ledger(), null, date)); if (total > inv + 0.004) warn = (warn ? warn + ' ' : '') + L2(`رصيد المخزون ${fmt(inv)} أقل من المبلغ.`, `Inventory (${fmt(inv)}) is below the amount.`); }
    const sum = `<span>${L2('مردودات', 'Returns')}: <b>${money(ret)}</b></span><span>${L2('مسموحات', 'Allowances')}: <b>${money(allow)}</b></span><span>${t('col.total')}: <b>${money(total)}</b> ${cur()}</span>`;
    return { err, warn, sum, total, entries };
  }

  /* ---------- Collect accrued revenue / pay accrued expenses ---------- */
  function accrualForm(opt) {
    opt = opt || {};
    const accsFor = side => side === 'collect'
      ? S.state.accounts.filter(a => a.code === '1203' || (a.type === 'asset' && !a.contra && /مستحق/.test(a.ar || '') && !['1201', '1202'].includes(a.code)))
      : S.state.accounts.filter(a => ['2301', '2302'].includes(a.code) || (a.type === 'liability' && /مستحق/.test(a.ar || '')));
    const m = S.sums(S.ledger(), null, null);
    const opts = side => accsFor(side).map(a => [a.code, accName(a.code) + ' — ' + L2('الرصيد ', 'balance ') + fmt(S.balance(a, m))]);
    const side0 = opt.side === 'pay' ? 'pay' : 'collect';
    openModal({
      title: L2('تحصيل / سداد المستحقات', 'Collect / pay accruals'), submit: L2('تسجيل', 'Record'), wide: true,
      body: `<div class="form-grid">
        <div class="span2">${pills('side', [['collect', L2('تحصيل إيراد مستحق', 'Collect accrued revenue')], ['pay', L2('سداد مصروف مستحق', 'Pay an accrued expense')]], side0)}</div>
        ${wrap('side:collect', fld(L2('الحساب', 'Account'), sel('accC', opts('collect'), opt.acc || '1203')), true)}
        ${wrap('side:pay', fld(L2('الحساب', 'Account'), sel('accP', opts('pay'), opt.acc || '2302')), true)}
        ${fld(t('f.date') + ' *', inp('date', 'date', opt.date || U.today(), 'required'))}
        ${fld(t('f.amount') + ' *', inp('amount', 'number', opt.amount || '', NUM))}
        ${fld(L2('البيان (اختياري)', 'Description (optional)'), inp('desc', 'text', ''), true)}</div>
        <div class="preview-box" id="pv" style="margin-top:12px"></div><div id="entryPv"></div>`,
      init: b => {
        let lastAcc = opt.amount ? vOf(b, side0 === 'collect' ? 'accC' : 'accP') : null;
        const upd = () => {
          applyShow(b);
          const side = vOf(b, 'side'), acc = vOf(b, side === 'collect' ? 'accC' : 'accP'), date = vOf(b, 'date') || U.today();
          const bal = acc ? S.balOf(acc, S.sums(S.ledger(), null, date)) : 0;
          if (acc !== lastAcc) { b.querySelector('[name=amount]').value = bal > 0.004 ? U.r2(bal) : ''; lastAcc = acc; }
          const a = U.r2(nOf(b, 'amount'));
          const lines = side === 'collect' ? [{ acc: '1101', dr: a, cr: 0 }, { acc, dr: 0, cr: a }] : [{ acc, dr: a, cr: 0 }, { acc: '1101', dr: 0, cr: a }];
          let err = '';
          if (!acc) err = L2('لا يوجد حساب مستحقات', 'No accrual account');
          else if (a > bal + 0.004) err = L2(`المبلغ أكبر من رصيد الحساب بتاريخ ${date} (${fmt(Math.max(0, bal))}).`, `More than the balance on ${date} (${fmt(Math.max(0, bal))}).`) + (bal <= 0.004 ? ' ' + L2('تُسجل المستحقات أولاً من «التسويات والإقفال» في نهاية الفترة.', 'Accruals are recorded first under Adjustments & Closing.') : '');
          else if (side === 'pay' && a > 0) err = cashShort([{ lines }], date);
          b.querySelector('#pv').innerHTML = `<span>${L2('رصيد الحساب بتاريخ العملية', 'Balance on that date')}: <b>${money(bal)}</b></span>`;
          b.querySelector('#entryPv').innerHTML = a > 0 ? (err ? `<div class="je-status bad">${esc(err)}</div>` : '') + previewEntries([{ desc: vOf(b, 'desc').trim() || (side === 'collect' ? L2('تحصيل ', 'Collection of ') : L2('سداد ', 'Payment of ')) + accLabel(acc), lines }]) : (err ? `<div class="je-status bad">${esc(err)}</div>` : '');
          $('modalSubmit').disabled = !(a > 0) || !!err;
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        const side = vOf(b, 'side');
        S.settleAccrual(side, { acc: vOf(b, side === 'collect' ? 'accC' : 'accP'), date: vOf(b, 'date'), amount: nOf(b, 'amount'), desc: vOf(b, 'desc').trim() || undefined });
        toast(L2('تم التسجيل', 'Recorded'));
      },
    });
  }

  /* ---------- Distributions (owner drawings) ---------- */
  function distributionForm(opt) {
    opt = opt || {};
    openModal({
      title: L2('التوزيعات (المسحوبات)', 'Distributions (drawings)'), submit: L2('تسجيل', 'Record'),
      body: `<div class="form-grid">
        ${fld(t('f.amount') + ' *', inp('amount', 'number', opt.amount || '', NUM))}
        ${fld(t('f.date') + ' *', inp('date', 'date', opt.date || U.today(), 'required'))}
        ${fld(L2('البيان (اختياري)', 'Description (optional)'), inp('desc', 'text', ''), true)}</div>
        <p class="muted" style="font-size:12.5px;margin-top:10px">${L2('تُدفع من النقدية وتنقص حقوق الملكية، وليست مصروفاً. المتاح في النقدية:', 'Paid from cash; they reduce equity and are not an expense. Cash available:')} <b id="distCash" class="num"></b></p>
        <div id="entryPv"></div>`,
      init: b => {
        const upd = () => {
          const a = U.r2(nOf(b, 'amount')), date = vOf(b, 'date') || U.today();
          b.querySelector('#distCash').textContent = fmt(S.cashOn('1101', date));
          const lines = [{ acc: '3301', dr: a, cr: 0 }, { acc: '1101', dr: 0, cr: a }];
          const short = a > 0 ? cashShort([{ lines }], date) : '';
          b.querySelector('#entryPv').innerHTML = a > 0 ? (short ? `<div class="je-status bad">${esc(short)}</div>` : '') + previewEntries([{ desc: vOf(b, 'desc').trim() || L2('توزيعات (مسحوبات) نقدية', 'Cash distribution (drawings)'), lines }]) : '';
          $('modalSubmit').disabled = !(a > 0) || !!short;
        };
        b.addEventListener('input', upd); upd();
      },
      handler: (fd, b) => {
        const a = U.r2(nOf(b, 'amount'));
        if (!(a > 0)) return t('err.amount');
        S.addDistribution({ date: vOf(b, 'date'), amount: a, desc: vOf(b, 'desc').trim() || undefined });
        toast(L2('تم تسجيل التوزيعات', 'Distribution recorded'));
      },
    });
  }

  /* ---------- Editing any entry: amount, date, description, accounts, customer / supplier ---------- */
  /** Open the right edit form for a ledger entry id; `change` pre-fills new values ({amount, date, desc, lines}). */
  function editEntry(eid, change) {
    change = change || {};
    const j = S.state.journals.find(x => x.id === eid);
    if (j) {
      if (j.kind === 'closing') { toast(L2('قيود الإقفال لا تُعدّل؛ تُحسب من الأرصدة', 'Closing entries cannot be edited')); return; }
      if (j.reversedBy || j.reverses) { toast(L2('هذا القيد جزء من قيد عكسي؛ لا يُعدّل', 'Part of a reversal; it cannot be edited')); return; }
      let lines = change.lines || j.lines.map(l => ({ ...l }));
      if (!change.lines && change.amount > 0) {
        const tot = lines.reduce((s, l) => s + (+l.dr || 0), 0), k = tot ? change.amount / tot : 1;
        lines = lines.map(l => ({ ...l, dr: U.r2((+l.dr || 0) * k), cr: U.r2((+l.cr || 0) * k) }));
        const d = U.r2(lines.reduce((s, l) => s + l.dr - l.cr, 0)), last = lines.slice().reverse().find(l => l.cr > 0);
        if (d && last) last.cr = U.r2(last.cr + d);
      }
      journalForm({ date: change.date || j.date, desc: change.desc || descText(j.desc), kind: j.kind, lines, contactId: j.contactId, editId: j.id, number: j.number, note: change.note });
      return;
    }
    const [docId, part] = String(eid).split(':');
    const inv = S.state.invoices.find(x => x.id === docId), exp = !inv && S.state.expenses.find(x => x.id === docId);
    const doc = inv || exp;
    if (!doc) { toast(L2('القيد غير موجود', 'Entry not found')); return; }
    if (doc.voided || part === 'v') { toast(L2('المستند ملغى؛ لا يُعدّل', 'The document is cancelled; it cannot be edited')); return; }
    const kind = inv ? 'invoice' : 'expense';
    if (/^[rp]\d+$/.test(part || '')) {
      const rec = ((inv ? inv.receipts : exp.payments) || []).filter(r => !r.initial)[+part.slice(1)];
      if (rec) { editSettleForm(kind, doc, rec, change); return; }
    }
    editDocForm(kind, doc, change);
  }
  /** How a document was settled, in words. */
  function settledHow(doc, isInv) {
    const c = isInv ? S.invCalc(doc) : S.expCalc(doc);
    if (Math.abs(c.initial - c.total) < 0.005) return L2('نقداً بالكامل', 'Cash in full');
    if (doc.recv === '1202' || ['2102', '2502'].includes(doc.liab)) return L2('بكمبيالة', 'By note');
    if (c.initial > 0) return L2('جزء نقداً والباقي على الحساب', 'Part now, rest on account');
    if (!isInv && !doc.supplierId) return L2('مستحق', 'Accrued');
    return L2('على الحساب', 'On account');
  }
  function editDocForm(kind, doc, change) {
    change = change || {};
    const isInv = kind === 'invoice', pk = isInv ? 'customerId' : 'supplierId';
    const accNow = S.account(doc.account);
    const ao = isInv ? (doc.account === '4501' ? null : S.state.accounts.filter(a => a.type === 'revenue' && !a.contra && !['4501', '4603', '4604'].includes(a.code)).map(a => [a.code, accName(a.code)]))
      : (accNow && accNow.type === 'expense' ? expAccOpts() : null);
    const draft = b => {
      const copy = JSON.parse(JSON.stringify(doc)), old = (isInv ? S.invCalc(doc) : S.expCalc(doc)).total;
      copy.date = vOf(b, 'date') || doc.date; copy.amount = U.r2(nOf(b, 'amount')); copy.desc = vOf(b, 'desc').trim() || doc.desc;
      if (ao && vOf(b, 'account')) copy.account = vOf(b, 'account');
      if (isInv && doc.account === '4501') copy.cost = U.r2(nOf(b, 'cost'));
      if (nOf(b, 'freight') > 0) copy.freight = { amount: U.r2(nOf(b, 'freight')), from: '1101' }; else delete copy.freight;
      const list = (isInv ? copy.receipts : copy.payments) || [], init = list.filter(r => r.initial);
      if (init.length && Math.abs(init.reduce((s, r) => s + (+r.amount || 0), 0) - old) < 0.005) init[0].amount = copy.amount;
      init.forEach(r => { r.date = copy.date; });
      return copy;
    };
    openModal({
      title: L2('تعديل ', 'Edit ') + doc.number, wide: true, submit: L2('حفظ التعديل', 'Save changes'),
      body: `<div class="rule-box" style="margin-bottom:12px">${esc(L2(`${isInv ? 'بيع / إيراد' : 'شراء / مصروف'}: ${accLabel(doc.account)} — طريقة السداد: ${settledHow(doc, isInv)}. لتغيير طريقة السداد ألغِ المستند وسجّله من جديد.`, `${isInv ? 'Sale / revenue' : 'Purchase / expense'}: ${accLabel(doc.account)} — settled: ${settledHow(doc, isInv)}. To change how it is settled, cancel it and record it again.`))}</div>
        <div class="form-grid">
        ${ao ? fld(isInv ? t('f.revAccount') : t('f.expAccount'), sel('account', ao, doc.account)) : ''}
        ${fld(isInv ? t('f.customer') : t('f.supplier'), sel('party', contactOpts(isInv ? 'customer' : 'supplier', true), doc[pk] || ''))}
        <div id="newContactBox">${fld(t('f.name') + ' *', inp('newContact'))}</div>
        ${fld(t('f.date') + ' *', inp('date', 'date', change.date || doc.date, 'required'))}
        ${fld(t('f.desc'), inp('desc', 'text', change.desc || tx(doc.desc)))}
        ${fld(t('f.amount') + ' *', inp('amount', 'number', change.amount || doc.amount, NUM))}
        ${isInv && doc.account === '4501' ? fld(L2('تكلفة البضاعة المباعة', 'Cost of goods sold') + ' *', inp('cost', 'number', change.cost || doc.cost || '', NUM)) : ''}
        ${doc.prepaid ? '' : fld(isInv ? L2('الشحن والنقل (إن دفعه البائع)', 'Shipping & transport (if the seller pays)') : L2('الشحن والنقل (يُضاف للتكلفة)', 'Shipping & transport (added to cost)'), inp('freight', 'number', doc.freight ? doc.freight.amount : '', NUM + ' placeholder="0.00"'))}
        </div><div id="entryPv"></div>`,
      init: b => {
        bindNewContact(b, 'party');
        const upd = () => {
          const copy = draft(b);
          b.querySelector('#entryPv').innerHTML = copy.amount > 0 ? previewEntries((isInv ? S.invoiceEntries(copy) : S.billEntries(copy)).filter(e => /:(i|e|f)$/.test(e.id)).map(e => ({ ...e, desc: descText(e.desc) })))
            : `<p class="muted pv-empty">${L2('اكتب المبلغ', 'Enter the amount')}</p>`;
          $('modalSubmit').disabled = !(copy.amount > 0);
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        const c = resolveContact(fd, 'party', isInv ? 'customer' : 'supplier'); if (c.err) return c.err;
        S.editDoc(kind, doc.id, { date: vOf(b, 'date'), desc: vOf(b, 'desc'), amount: nOf(b, 'amount'), cost: nOf(b, 'cost'), freight: nOf(b, 'freight'), account: ao ? vOf(b, 'account') : undefined, partyId: c.id || null });
        toast(L2('تم حفظ التعديل', 'Changes saved'));
      },
    });
  }
  function editSettleForm(kind, doc, rec, change) {
    change = change || {};
    const isInv = kind === 'invoice';
    openModal({
      title: L2(isInv ? 'تعديل تحصيل على ' : 'تعديل سداد على ', isInv ? 'Edit collection on ' : 'Edit payment on ') + doc.number, submit: L2('حفظ التعديل', 'Save changes'),
      body: `<div class="form-grid">
        ${fld(t('f.date') + ' *', inp('date', 'date', change.date || rec.date, 'required'))}
        ${fld(isInv ? L2('المبلغ المحصل نقداً', 'Cash received') : L2('المبلغ المدفوع نقداً', 'Cash paid'), inp('amount', 'number', change.amount || rec.amount, NUM))}</div>
        <div class="preview-box" id="pv" style="margin-top:12px"></div>`,
      init: b => {
        const upd = () => {
          const pct = S.autoDiscountPct(doc, vOf(b, 'date') || rec.date), a = U.r2(nOf(b, 'amount'));
          const disc = pct ? U.r2(a / (1 - pct / 100) - a) : 0;
          b.querySelector('#pv').innerHTML = `<span>${L2('المسدد من رصيد المستند', 'Settled on the document')}: <b>${money(a + disc)}</b></span>` + (disc > 0 ? `<span>${L2('خصم نقدي تلقائي', 'Automatic cash discount')} ${pct}%: <b>${money(disc)}</b></span>` : '');
          $('modalSubmit').disabled = !(a > 0);
        };
        b.addEventListener('input', upd); upd();
      },
      handler: (fd, b) => { S.editSettle(kind, doc.id, rec.id, { date: vOf(b, 'date'), amount: nOf(b, 'amount') }); toast(L2('تم حفظ التعديل', 'Changes saved')); },
    });
  }

  /* ==========================================================
     ENTRY AGENT — write the operation in a sentence; the right form opens filled in,
     with its entry ready. Built-in Arabic understanding works everywhere; on the
     published page Claude reads harder sentences first.
     ========================================================== */
  const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩', FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
  /** Arabic text in one comparable form (digits, alef / ya / ta marbuta, no diacritics). */
  const normAr = s => String(s || '')
    .replace(/[٠-٩]/g, d => AR_DIGITS.indexOf(d)).replace(/[۰-۹]/g, d => FA_DIGITS.indexOf(d))
    .replace(/٫/g, '.').replace(/[٬]/g, ',').replace(/ـ/g, '').replace(/[ً-ْ]/g, '')
    .replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
  const AGENT_WORDS = {
    asset: [['سيار', '1521'], ['اثاث', '1501'], ['مكاتب', '1501'], ['كراسي', '1501'], ['مبني', '1511'], ['مباني', '1511'], ['عماره', '1511'], ['ارض', '1531'], ['اراضي', '1531'],
      ['اله', '1541'], ['الات', '1541'], ['معدات', '1541'], ['اجهزه', '1541'], ['جهاز', '1541'], ['كمبيوتر', '1541'], ['حاسب', '1541'], ['برنامج', '1601'], ['برمجيات', '1601']],
    expense: [['رواتب', '5101'], ['راتب', '5101'], ['اجور', '5101'], ['كهرباء', '5201'], ['مياه', '5201'], ['الماء', '5201'], ['صيانه', '5301'], ['اصلاح', '5301'],
      ['ايجار', '5501'], ['تامين', '5702'], ['اعلان', '5703'], ['دعايه', '5703'], ['فوائد', '5704'], ['نقل', '5705'], ['شحن', '5705']],
    revenue: [['ايجار', '4602'], ['تاجير', '4602'], ['اجرنا', '4602'], ['فوائد', '4601'], ['خدم', '4101'], ['اتعاب', '4101'], ['استشار', '4101']],
  };
  const PARTY_PREFIX = ['شركة', 'شركه', 'مؤسسة', 'مؤسسه', 'محل', 'معرض', 'مصنع', 'مكتب', 'مركز', 'متجر', 'السيد', 'الأستاذ', 'الاستاذ'];
  const PARTY_ROLE = ['العميل', 'عميل', 'المورد', 'مورد', 'للعميل', 'للمورد', 'من', 'إلى', 'الى'];
  const PARTY_STOP = ['بمبلغ', 'بقيمة', 'بقيمه', 'بسعر', 'نقدا', 'نقداً', 'نقدًا', 'نقدي', 'نقداُ', 'على', 'آجل', 'اجل', 'بالأجل', 'بالاجل', 'بشيك', 'بكمبيالة', 'بكمبياله', 'مقابل', 'عن', 'لمدة', 'لمده',
    'خلال', 'بخصم', 'قيمتها', 'قيمته', 'وقد', 'ودفع', 'ودفعنا', 'وحصلنا', 'والباقي', 'دفع', 'دفعنا', 'حصل', 'بتاريخ', 'في', 'تكلفتها', 'تكلفته', 'كاش', 'شيك', 'من', 'إلى', 'الى', 'و',
    'الخزينة', 'الخزينه', 'الصندوق', 'البنك', 'بنك', 'سيارة', 'سياره', 'بضاعة', 'بضاعه', 'أثاث', 'اثاث', 'مقدماً', 'مقدما', 'مستحق', 'ريال', 'ر.س',
    'نتيجة', 'نتيجه', 'بسبب', 'لوجود', 'وتم', 'تم', 'التي', 'الذي', 'حيث', 'لأن', 'لان', 'بعد', 'قبل', 'عند', 'وذلك', 'بشرط', 'شرط', 'إذا', 'اذا', 'ان', 'أن'];
  /** A customer / supplier named in the sentence: one already on file, or a new name after شركة / مؤسسة / العميل … */
  function findParty(text, kind) {
    const known = S.state.contacts.filter(c => !kind || c.kind === kind).sort((a, b) => tx(b.name).length - tx(a.name).length)
      .find(c => normAr(text).includes(normAr(tx(c.name))));
    if (known) return { id: known.id, name: tx(known.name) };
    const words = text.replace(/[،,.؛:()]/g, ' ').split(/\s+/).filter(Boolean)
      .map(w => w.replace(/^(?:ل|لـ|بـ)(?=(?:شرك|مؤسس|العميل|المورد|محل|معرض))/, ''));
    for (let i = 0; i < words.length; i++) {
      const w = words[i], isPrefix = PARTY_PREFIX.includes(w), isRole = PARTY_ROLE.includes(w);
      if (!isPrefix && !isRole) continue;
      const name = isPrefix ? [w] : [];
      for (let j = i + 1; j < words.length && name.length < 5; j++) {
        const x = words[j];
        if (/\d|[٠-٩]/.test(x) || PARTY_STOP.includes(x) || NUM_W[normAr(x).replace(/^[وب](?=\S\S)/, '')] != null || NUM_W[normAr(x)] != null || x === 'ب' || /^بـ/.test(x) || /^ب[\d٠-٩]/.test(x)
          || /^(?:عمر|العمر|خرد|بخصم|خصم|بفائد|فائد|بتكلف|تكلف|لمد|خلال|مقدم|نقد|اجل|آجل|علي|على|نتيج|بسبب|لوجود|عيوب|وتم|ارجاع|إرجاع|مردود|مسموح|ومسموح|بضاع|البضاع)/.test(x)) break;
        if (!isPrefix && name.length === 0 && PARTY_PREFIX.includes(x)) { name.push(x); continue; }
        if (!isPrefix && name.length === 0 && PARTY_ROLE.includes(x)) continue;
        name.push(x);
      }
      // "من / إلى" alone count only when followed by a prefix or a role word (not "من البنك")
      if (w === 'من' || w === 'إلى' || w === 'الى') { if (!(name.length && (PARTY_PREFIX.includes(name[0]) || ROLE_AFTER(words[i + 1])))) continue; }
      if (name.length > (isPrefix ? 1 : 0)) return { id: null, name: name.join(' ') };
    }
    return null;
  }
  const ROLE_AFTER = w => ['العميل', 'المورد', 'عميل', 'مورد'].includes(w);

  /** Numbers written in words («خمسين ألف»، «خمس سنوات»، «مئة وعشرين») → digits. Runs below 10 change only before a unit (days, years, %…). */
  const NUM_W = { 'واحد': 1, 'واحده': 1, 'اثنين': 2, 'اثنان': 2, 'ثنتين': 2, 'ثلاث': 3, 'ثلاثه': 3, 'اربع': 4, 'اربعه': 4, 'خمس': 5, 'خمسه': 5, 'ست': 6, 'سته': 6, 'سبع': 7, 'سبعه': 7,
    'ثمان': 8, 'ثماني': 8, 'ثمانيه': 8, 'تسع': 9, 'تسعه': 9, 'عشر': 10, 'عشره': 10, 'عشرين': 20, 'ثلاثين': 30, 'اربعين': 40, 'خمسين': 50, 'ستين': 60, 'سبعين': 70, 'ثمانين': 80, 'تسعين': 90,
    'مئه': 100, 'مائه': 100, 'ميه': 100, 'مئتين': 200, 'مائتين': 200, 'ميتين': 200, 'ثلاثمئه': 300, 'ثلاثمائه': 300, 'اربعمئه': 400, 'اربعمائه': 400, 'خمسمئه': 500, 'خمسمائه': 500,
    'ستمئه': 600, 'ستمائه': 600, 'سبعمئه': 700, 'سبعمائه': 700, 'ثمانمئه': 800, 'ثمانمائه': 800, 'تسعمئه': 900, 'تسعمائه': 900,
    'الف': 1e3, 'الاف': 1e3, 'الفين': 2e3, 'الفان': 2e3, 'مليون': 1e6, 'مليونين': 2e6 };
  const NUM_UNIT = /^(?:يوم|ايام|يوما|شهر|اشهر|شهور|شهرا|سنه|سنوات|سنين|اعوام|عام|%|بالميه|بالمائه|في)$/;
  function wordsToDigits(n) {
    const toks = n.split(/(\s+)/);
    const word = t => { if (NUM_W[t] != null) return { v: NUM_W[t], pre: '' }; const m = t.match(/^([وب])(.+)$/); return m && NUM_W[m[2]] != null ? { v: NUM_W[m[2]], pre: m[1] === 'ب' ? 'ب' : '' } : null; };
    const out = [];
    for (let i = 0; i < toks.length; i++) {
      const w = /\s/.test(toks[i]) ? null : word(toks[i]);
      // «50 ألف»: a multiplier after digits stays as it is (the amount reader handles it)
      const prevTok = out.length >= 2 ? out[out.length - 2] : '';
      if (!w || (w.v >= 1e3 && /\d$/.test(prevTok))) { out.push(toks[i]); continue; }
      // a run of number words (spaces between them)
      let total = 0, cur = 0, j = i, pre = w.pre, any = false;
      for (; j < toks.length; j += 2) {
        const x = word(toks[j]); if (!x) break;
        if (j > i && x.pre === 'ب') break;
        const v = x.v; any = true;
        if (v >= 1e6) { total += (cur || 1) * v; cur = 0; }
        else if (v === 1e3) { total += (cur || 1) * 1e3; cur = 0; }
        else if (v === 2e3) { total += 2e3; cur = 0; }
        else if (v === 100) cur = cur > 0 && cur < 10 ? cur * 100 : cur + 100;
        else if (v === 10 && cur > 0 && cur < 10) cur += 10;
        else cur += v;
        if (j + 1 >= toks.length || !/^\s+$/.test(toks[j + 1])) { j += 2; break; }
      }
      const val = total + cur, last = j - 2, next = toks[last + 2] || '';
      if (any && (val >= 10 || NUM_UNIT.test(next))) { out.push(pre + val); i = last; }
      else out.push(toks[i]);
    }
    return out.join('');
  }

  /** Built-in reading of an Arabic sentence → {op, type, account, amount, method, …} (null when not understood). */
  function parseOp(text) {
    let n = wordsToDigits(normAr(text));
    const op = { text };
    // date
    let m = n.match(/(\d{4})-(\d{1,2})-(\d{1,2})/) || null;
    if (m) { op.date = m[1] + '-' + U.pad(+m[2]) + '-' + U.pad(+m[3]); n = n.replace(m[0], ' '); }
    else if ((m = n.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/))) { op.date = m[3] + '-' + U.pad(+m[2]) + '-' + U.pad(+m[1]); n = n.replace(m[0], ' '); }
    // instalments: «بالتقسيط على 12 قسط شهري»، «كل 3 أشهر»، «دفعة أولى 10 آلاف»
    if (/تقسيط|اقساط|(?:^|\s)\d*\s*قسط(?!\s*ثابت)|دفعات شهريه/.test(n) && !/قسط\s*ثابت/.test(n)) {
      op.install = true;
      if ((m = n.match(/(\d+)\s*(?:قسط|اقساط|دفعات|دفعه شهريه)/))) { op.planN = +m[1]; n = n.replace(m[0], ' '); }
      if ((m = n.match(/كل\s*(\d+)\s*(?:شهر|اشهر|شهور)/))) { op.planEvery = +m[1]; n = n.replace(m[0], ' '); }
      else if (/ربع سنوي|كل ربع/.test(n)) op.planEvery = 3;
      else if (/نصف سنوي|كل ست/.test(n)) op.planEvery = 6;
      else if (/(?:اقساط|قسط|دفعات)\s*سنوي|كل سنه/.test(n)) op.planEvery = 12;
      else op.planEvery = 1;
      // «على سنتين» / «على 24 شهر» without a count: the count follows from the length
      if (!op.planN && (m = n.match(/علي\s*(\d+)\s*(?:شهر|اشهر|شهور|شهرا)/))) { op.planN = Math.max(1, Math.round(+m[1] / op.planEvery)); n = n.replace(m[0], ' '); }
      else if (!op.planN && (m = n.match(/علي\s*(\d+)\s*(?:سنه|سنوات|سنين)/))) { op.planN = Math.max(1, Math.round(+m[1] * 12 / op.planEvery)); n = n.replace(m[0], ' '); }
      else if (!op.planN && /علي\s*سنتين/.test(n)) { op.planN = Math.round(24 / op.planEvery); n = n.replace(/علي\s*سنتين/, ' '); }
      else if (!op.planN && /علي\s*سنه/.test(n)) { op.planN = Math.round(12 / op.planEvery); n = n.replace(/علي\s*سنه/, ' '); }
    }
    // percentages, days, months, years
    const num = s => +String(s).replace(/,/g, '');
    // percentages: a trade discount, an interest rate or a cash discount, by the words just before them
    n = n.replace(/(\d+(?:\.\d+)?)\s*(?:%|٪|بالمئه|بالمائه|بالميه|في المئه|في المائه|في الميه)/g, (all, v, idx, str) => {
      const before = str.slice(Math.max(0, idx - 22), idx);
      if (/تجاري/.test(before)) op.tradePct = num(v);
      else if (/فائد/.test(before) && op.rate == null) op.rate = num(v);
      else if (op.discPct == null) op.discPct = num(v);
      return ' ';
    });
    const days = [...n.matchAll(/(\d+)\s*(?:يوم|ايام|يوما)/g)].map(x => +x[1]);
    n = n.replace(/(\d+)\s*(?:يوم|ايام|يوما)/g, ' ');
    if (days.length) { op.discDays = Math.min(...days); if (days.length > 1) op.netDays = Math.max(...days); }
    if ((m = n.match(/(\d+)\s*(?:شهر|اشهر|شهرا|شهور)/))) { op.months = +m[1]; n = n.replace(m[0], ' '); }
    else if (/سنتين/.test(n)) op.months = 24;
    if ((m = n.match(/عمر\S*\s*(?:الانتاجي\s*)?(\d+(?:\.\d+)?)\s*(?:سنه|سنوات|سنين|عام|اعوام)?/))) { op.life = num(m[1]); n = n.replace(m[0], ' '); }
    else if ((m = n.match(/(\d+(?:\.\d+)?)\s*(?:سنوات|سنين|اعوام)/))) { op.life = num(m[1]); n = n.replace(m[0], ' '); }
    else if (!op.months && /(?:لمده|عن)\s*سنه/.test(n)) op.months = 12;
    if ((m = n.match(/خرده\S*\s*(\d[\d,]*(?:\.\d+)?)/))) { op.salvage = num(m[1]); n = n.replace(m[0], ' '); }
    // amounts (with ألف / مليون)
    const amounts = [], nAmt = n;
    let prevEnd = 0;
    n = n.replace(/(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(الف|الاف|مليون|ملايين)?/g, (all, v, mult, idx) => {
      // `since`: the words between the previous amount and this one (e.g. «وتصير خردة بعد … بقيمة»)
      amounts.push({ v: num(v) * (mult ? (mult.startsWith('م') ? 1e6 : 1e3) : 1), at: idx, before: nAmt.slice(Math.max(0, idx - 14), idx), since: nAmt.slice(prevEnd, idx) });
      prevEnd = idx + all.length;
      return ' # ';
    });
    // salvage value: an amount said after «خردة / قيمة متبقية / قيمة بيعية في النهاية»
    if (op.salvage == null) { const i = amounts.findIndex((a, k) => k > 0 && /خرد|تخريد|متبقيه|بيعيه|في نهايه عمر/.test(a.since)); if (i > 0) op.salvage = amounts.splice(i, 1)[0].v; }
    // shipping paid by the company
    { const i = amounts.findIndex((a, k) => k > 0 && /(?:شحن|نقل|توصيل)\S*\s*(?:\S+\s*){0,2}$/.test(a.since)); if (i > 0) op.freight = amounts.splice(i, 1)[0].v; }
    // with one amount it is the amount; with more, the others are the cost / the part paid now
    const take = re => { if (amounts.length < 2) return null; const i = amounts.findIndex(a => re.test(a.before)); return i >= 0 ? amounts.splice(i, 1)[0].v : null; };
    op.cost = take(/تكلف\S*\s*$/);
    op.paidNow = take(/(?:منها|منه|مقدم\S*|دفعه|دفعه اولي|اولي|عربون|دفعنا|المدفوع|المحصل|حصلنا)\s*$/);
    op.amount = amounts.length ? amounts[0].v : null;
    const has = (...ws) => ws.some(w => n.includes(w));
    const pick = list => { const h = list.find(([w]) => n.includes(w)); return h ? h[1] : null; };
    // how it is settled
    // (keywords are written in the normalised form: علي = على, ه = ة)
    if (has('علي الحساب', 'اجل', 'بالاجل', 'لاحقا', 'دين')) op.method = 'credit';
    if (has('كمبياله', 'اوراق دفع', 'اوراق قبض', 'سند')) op.method = 'note';
    if (has('والباقي', 'الباقي علي') || (op.paidNow && op.amount && op.paidNow < op.amount)) op.method = 'partial';
    if (has('مستحق', 'لم ندفع', 'لم يدفع', 'لم تدفع', 'لم يسدد', 'لم نسدد')) op.method = 'accrued';
    // a discount for paying within a period only makes sense on credit («والباقي خلال 30 يوم» is the due date, not a part payment)
    if (op.discPct && (op.discDays != null || has('خلال', 'مهله')) && (!op.method || op.method === 'cash' || (op.method === 'partial' && !op.paidNow))) op.method = 'credit';
    if (op.install) op.method = 'install';
    if (!op.method) op.method = 'cash';
    op.bank = false;
    const buy = has('اشتري', 'اشترت', 'اشترا', 'شراء', 'شرينا'), sell = has('باع', 'بعنا', 'بيع', 'بعت');
    const pay = has('دفع', 'سدد', 'سداد', 'صرف'), receive = has('حصل', 'تحصيل', 'استلم', 'قبض', 'ورد');
    const advance = has('مقدما', 'مقدم', 'عن مده', 'لمده');
    // «إيجار سنة مقدماً» = 12 months
    if (advance && !op.months && /(?:^|\s)(?:ل|ل)?سنه(?=\s|$)/.test(n)) op.months = 12;
    // returns and allowances (to a supplier, or from a customer)
    const retW = ['مرتجع', 'مردود', 'ارجاع', 'ارجع', 'رجعنا', 'رجعت', 'رد البضاعه', 'رد بضاعه', 'اعاده البضاعه', 'اعاده بضاعه'], allowW = ['مسموحات', 'مسموح له', 'مسموح لنا', 'تخفيض السعر', 'تخفيض في السعر'];
    if (has(...retW) || (has(...allowW) && !has('خصم مسموح'))) {
      const lastOf = (ctx, ws) => Math.max(...ws.map(w => ctx.lastIndexOf(w)));
      let returns = 0, allowances = 0;
      amounts.forEach(a => { const ctx = nAmt.slice(0, a.at); if (lastOf(ctx, allowW.concat(['مسموح'])) > lastOf(ctx, retW)) allowances += a.v; else returns += a.v; });
      const custSide = has('العميل', 'عميل', 'المباعه', 'مبيعات', 'بعناها', 'بعنا') && !has('المورد', 'مورد', 'المشتراه', 'المستلمه', 'مشتريات', 'اشترينا');
      const known = findParty(text, null);
      const kc = known && known.id ? (S.state.contacts.find(c => c.id === known.id) || {}).kind : null;
      const side = kc ? (kc === 'customer' ? 'sale' : 'purchase') : custSide ? 'sale' : 'purchase';
      return { ...op, op: 'return', side, returns: U.r2(returns), allowances: U.r2(allowances), settle: has('نقدا', 'نقدي', 'استرد', 'رد المبلغ', 'ردت المبلغ', 'رددنا المبلغ') ? 'cash' : 'account',
        party: findParty(text, side === 'sale' ? 'customer' : 'supplier') };
    }
    // owner, loans
    if (has('راس المال', 'راسمال', 'استثمر', 'استثمار المالك', 'ايداع المالك')) return { ...op, op: 'capital' };
    if (has('مسحوبات', 'سحب المالك', 'سحب صاحب', 'سحب شخصي', 'توزيعات', 'توزيع ارباح', 'توزيع الارباح', 'مسحوبات شخصيه')) return { ...op, op: 'drawings' };
    if (has('قرض', 'اقترض')) return { ...op, op: pay && !has('حصل', 'اقترض', 'استلم') ? 'repayLoan' : 'loan', longTerm: has('طويل') || (op.months || 0) > 12 };
    // accruals: collecting accrued revenue, paying an accrued expense
    if (has('مستحق') && !buy && !sell) {
      if (receive && !has('عميل', 'العملاء')) return { ...op, op: 'accrual', side: 'collect', acc: '1203' };
      if (pay) return { ...op, op: 'accrual', side: 'pay', acc: has('رواتب', 'راتب', 'اجور') ? '2301' : '2302' };
    }
    // collections and payments on account
    if (receive && !sell && !buy && (has('عميل', 'المدين', 'العملاء') || (!pick(AGENT_WORDS.revenue) && !advance))) return { ...op, op: 'collect', party: findParty(text, 'customer') };
    if (pay && !buy && !sell && has('عميل', 'العملاء') && !has('مورد')) return { ...op, op: 'collect', party: findParty(text, 'customer') };
    if (pay && !buy && !sell && (has('مورد', 'الدائن', 'الموردين')) && !pick(AGENT_WORDS.expense)) return { ...op, op: 'pay', party: findParty(text, 'supplier') };
    if (pay && !buy && !sell && !pick(AGENT_WORDS.expense)) { const p = findParty(text, 'supplier'); if (p && p.id) return { ...op, op: 'pay', party: p }; }
    if (receive && !sell && !buy) { const p = findParty(text, 'customer'); if (p && p.id) return { ...op, op: 'collect', party: p }; }
    // purchases
    if (buy) {
      const asset = pick(AGENT_WORDS.asset);
      const type = has('بضاع', 'مخزون') ? 'goods' : has('مهمات', 'ادوات', 'قرطاس') ? 'supplies' : asset ? 'asset' : pick(AGENT_WORDS.expense) ? 'expense' : 'goods';
      return { ...op, op: 'purchase', type, account: type === 'asset' ? asset : type === 'expense' ? pick(AGENT_WORDS.expense) : null, party: findParty(text, 'supplier') };
    }
    // sales
    if (sell) {
      if (pick(AGENT_WORDS.asset) && !has('بضاع')) return { ...op, op: 'sellAsset' };
      return { ...op, op: 'sale', type: 'goods', account: '4501', party: findParty(text, 'customer') };
    }
    // revenue
    const rev = pick(AGENT_WORDS.revenue);
    if (!pay && (has('ايراد', 'خدم', 'اتعاب', 'اجرنا', 'تاجير') || (receive && rev))) {
      return { ...op, op: 'sale', type: 'service', account: rev || '4101', timing: advance && op.months ? 'period' : 'now', party: findParty(text, 'customer') };
    }
    // expenses
    const exp = pick(AGENT_WORDS.expense);
    if (exp && (pay || op.method === 'accrued' || has('مصروف', 'مصاريف'))) {
      if (advance && op.months && pay) return { ...op, op: 'purchase', type: 'prepaid', account: exp, party: findParty(text, 'supplier') };
      return { ...op, op: 'purchase', type: 'expense', account: exp, party: findParty(text, 'supplier') };
    }
    return null;
  }

  /** What Claude is asked on the published page: the same operation shape, for harder sentences. */
  function aiOpPrompt(text) {
    const contacts = S.state.contacts.map(c => `${c.kind}: ${tx(c.name)}`).join('\n') || '—';
    return `You turn one accounting transaction written in Arabic into the fields of an accounting system's forms. The system follows a Saudi "Principles of Accounting" course: double entry, accrual basis, perpetual inventory, no VAT.
Today is ${U.today()}.

Chart of accounts (code | Arabic name | type):
${aiChart()}

Known customers and suppliers:
${contacts}

Reply with only one JSON object:
{"op":"purchase|sale|collect|pay|return|accrual|capital|loan|repayLoan|drawings|sellAsset|journal",
 "type":"for purchase: expense|goods|asset|supplies|prepaid — for sale: service|goods",
 "account":"chart code: the expense or asset account (purchase), the expense the prepaid becomes (prepaid), or the revenue account (sale of a service)",
 "amount":0, "cost":0, "tradePct":0, "freight":0,
 "method":"cash|credit|partial|install|note|accrued", "paidNow":0, "planN":0, "planEvery":0,
 "party":"customer or supplier name, or empty", "date":"YYYY-MM-DD or empty", "desc":"short Arabic description",
 "life":0, "salvage":0, "months":0, "discPct":0, "discDays":0, "netDays":0, "noteDue":"", "rate":0,
 "side":"for return: purchase|sale — for accrual: collect|pay", "returns":0, "allowances":0, "settle":"account|cash", "acc":"for accrual: the accrued account code (1203, 2301 or 2302)",
 "entries":[]}
Rules: "purchase" = buying anything or paying an expense; "sale" = selling goods, delivering a service or any revenue (for revenue received in advance for a period, set months); "collect" = cash received from a customer for an earlier sale on account; "pay" = cash paid to a supplier for an earlier purchase on account; "return" = purchase returns and allowances given by a supplier (side "purchase") or sales returns and allowances given to a customer (side "sale"): put goods sent back in "returns" and price reductions in "allowances", "settle" is "cash" only when money is refunded; "accrual" = collecting accrued revenue (side "collect") or paying an accrued expense such as accrued salaries (side "pay"); "capital" = owner's investment; "drawings" = owner's withdrawals or distributions; "loan" = borrowing; "repayLoan" = repaying a loan; "sellAsset" = selling a fixed asset. There is one cash account (1101). "method" is cash unless the text says on account (credit), part now (partial, with paidNow), in instalments (install: planN = number of instalments, planEvery = months between them, paidNow = down payment), by note (note) or an expense not yet paid (accrued); a discount for paying within some days means credit. "tradePct" is a trade discount (the amount is the price before it). "freight" is shipping paid by the company. Use 0 or "" for what the text does not give. Use "journal" ONLY when none of the others fits (for example an adjusting entry); then fill "entries" with [{"date":"YYYY-MM-DD","desc":"…","kind":"regular|adjusting","lines":[{"acc":"code","dr":0,"cr":0}]}] using only chart codes, debits equal credits.

Transaction:
${text}`;
  }
  /** Keep only what can be trusted from Claude's reply. */
  function aiCleanOp(res, text) {
    if (!res || typeof res !== 'object') return null;
    const ops = ['purchase', 'sale', 'collect', 'pay', 'return', 'accrual', 'capital', 'loan', 'repayLoan', 'drawings', 'distribution', 'sellAsset', 'journal'];
    if (!ops.includes(res.op)) return null;
    const numv = v => { const x = +v; return isFinite(x) && x > 0 ? x : null; };
    const code = c => (c && S.account(String(c)) ? String(c) : null);
    const op = { text, op: res.op, type: String(res.type || ''), account: code(res.account), amount: numv(res.amount), cost: numv(res.cost), tradePct: numv(res.tradePct), freight: numv(res.freight),
      method: ['cash', 'credit', 'partial', 'install', 'note', 'accrued'].includes(res.method) ? res.method : 'cash', paidNow: numv(res.paidNow), bank: false,
      planN: numv(res.planN) ? Math.round(numv(res.planN)) : null, planEvery: numv(res.planEvery) ? Math.round(numv(res.planEvery)) : (res.method === 'install' ? 1 : null),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(res.date || '')) ? res.date : null, desc: String(res.desc || '').slice(0, 200),
      life: numv(res.life), salvage: numv(res.salvage), months: numv(res.months), discPct: numv(res.discPct), discDays: numv(res.discDays), netDays: numv(res.netDays),
      noteDue: /^\d{4}-\d{2}-\d{2}$/.test(String(res.noteDue || '')) ? res.noteDue : null, rate: numv(res.rate),
      returns: numv(res.returns), allowances: numv(res.allowances), settle: res.settle === 'cash' ? 'cash' : 'account', acc: code(res.acc) };
    if (op.op === 'return') { op.side = res.side === 'sale' ? 'sale' : 'purchase'; if (!op.returns && !op.allowances) op.returns = op.amount; }
    if (op.op === 'accrual') { op.side = res.side === 'pay' ? 'pay' : 'collect'; if (!op.acc) op.acc = op.side === 'collect' ? '1203' : '2302'; }
    if (op.discPct && op.method === 'cash') op.method = 'credit';
    const kind = op.op === 'sale' || op.op === 'collect' || (op.op === 'return' && op.side === 'sale') ? 'customer' : 'supplier';
    if (res.party) op.party = findParty(String(res.party), kind) || { id: null, name: String(res.party).slice(0, 120) };
    if (op.op === 'sale') { if (!['service', 'goods'].includes(op.type)) op.type = 'service'; op.timing = op.months ? 'period' : 'now'; }
    if (op.op === 'purchase' && !['expense', 'goods', 'asset', 'supplies', 'prepaid'].includes(op.type)) op.type = 'expense';
    if (op.op === 'journal') { const d = aiValidate({ entries: res.entries, contact: null, note: '' }); if (d.err) return null; op.draft = d; }
    return op;
  }

  /** Fill the open form: values by field name (radio groups by value); events let the form rebuild its entry. */
  function fillModal(vals) {
    const b = $('modalBody');
    Object.entries(vals).forEach(([name, v]) => {
      if (v == null || v === '' || (typeof v === 'number' && !isFinite(v))) return;
      const radios = b.querySelectorAll(`input[type=radio][name="${name}"]`);
      if (radios.length) { const r = [...radios].find(x => x.value === String(v)); if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); } return; }
      const el = b.querySelector(`[name="${name}"]`);
      if (!el) return;
      if (el.tagName === 'SELECT' && ![...el.options].some(o => o.value === String(v))) return;
      el.value = v;
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    b.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const partyVals = p => p ? (p.id ? { party: p.id } : { party: '__new', newContact: p.name }) : {};
  /** Open the form that fits the operation and fill it in. */
  function runOp(op) {
    const cash = '1101';
    // a customer / supplier named in the sentence and not on file yet is added right away
    const partyKind = { purchase: 'supplier', pay: 'supplier', sale: 'customer', collect: 'customer', return: op.side === 'sale' ? 'customer' : 'supplier' }[op.op];
    let added = '';
    if (partyKind && op.party && !op.party.id && op.party.name) {
      const ex = S.state.contacts.find(c => c.kind === partyKind && normAr(tx(c.name)) === normAr(op.party.name));
      if (ex) op.party = { id: ex.id, name: tx(ex.name) };
      else {
        op.party = { id: S.addContact({ kind: partyKind, name: op.party.name, phone: '', email: '' }).id, name: op.party.name };
        added = L2(`أُضيف «${op.party.name}» إلى ${partyKind === 'customer' ? 'العملاء' : 'الموردين'}. `, `"${op.party.name}" was added to the ${partyKind === 'customer' ? 'customers' : 'suppliers'}. `);
      }
    }
    // a trade discount is not recorded: the amount is what is left after it
    const net = op.amount && op.tradePct > 0 && op.tradePct < 100 ? U.r2(op.amount * (1 - op.tradePct / 100)) : op.amount;
    const tradeNote = net !== op.amount ? L2(`الخصم التجاري ${op.tradePct}% وضعته في خانته؛ تُسجل العملية بالصافي ${fmt(net)}. `, `The ${op.tradePct}% trade discount is not recorded; the amount after it is ${fmt(net)}. `) : '';
    // without a description from Claude, the form writes one from the operation (e.g. «السيارات – شركة الأمل»)
    const common = { date: op.date, desc: op.desc || '' };
    const pay = { method: op.method === 'accrued' && op.op === 'sale' ? 'credit' : op.method, cashAcc: cash, paidNow: op.method === 'install' ? null : op.paidNow, discPct: op.discPct, discDays: op.discDays, netDays: op.netDays, noteDue: op.noteDue, noteRate: op.rate,
      down: op.method === 'install' ? op.paidNow : null, planN: op.planN, planEvery: op.planEvery, planFirst: op.method === 'install' ? (op.planFirst || U.addMonths(op.date || U.today(), op.planEvery || 1)) : null };
    switch (op.op) {
      case 'purchase':
        purchaseForm({ type: op.type });
        fillModal({ type: op.type, ...partyVals(op.party), ...common, list: op.amount, tradePct: op.tradePct,
          expAcc: op.type === 'expense' ? op.account : null, assetAcc: op.type === 'asset' ? op.account : null, ppAcc: op.type === 'prepaid' ? op.account : null,
          life: op.life, salvage: op.salvage, dStart: op.date, ppStart: op.date, ppMonths: op.months, freight: op.freight, ...pay, method: op.method === 'accrued' && op.type !== 'expense' ? 'credit' : pay.method });
        break;
      case 'sale':
        saleForm({ type: op.type });
        fillModal({ type: op.type, account: op.type === 'service' ? op.account : null, ...partyVals(op.party), ...common, list: op.amount, tradePct: op.tradePct, cost: op.cost, freight: op.freight,
          timing: op.timing, earnStart: op.date, earnMonths: op.timing === 'period' ? op.months : null, ...pay });
        break;
      case 'return':
        returnForm({ side: op.side, partyId: op.party && op.party.id, returns: op.returns, allowances: op.allowances, cost: op.cost, settle: op.settle, date: op.date });
        break;
      case 'accrual': accrualForm({ side: op.side, acc: op.acc, amount: op.amount, date: op.date }); break;
      case 'collect': case 'pay': {
        const kind = op.op === 'collect' ? 'customer' : 'supplier';
        settleForm(kind, op.party && op.party.id);
        if (!modal.open) return;
        const b = $('modalBody'); if (!b.querySelector('[name=party]')) return;
        fillModal({ date: op.date, via: cash });
        // spread the cash amount over the open items, oldest first (a cash discount settles more than is paid)
        if (op.amount) {
          let left = op.amount;
          const date = vOf(b, 'date') || U.today();
          b.querySelectorAll('#itemsBox tbody tr').forEach((tr, i) => {
            const box = b.querySelector(`[name="pick_${i}"]`), amt = b.querySelector(`[name="amt_${i}"]`);
            if (!box || !amt) return;
            const doc = box.dataset.doc && (kind === 'customer' ? S.state.invoices : S.state.expenses).find(x => x.id === box.dataset.doc);
            const keep = 1 - (doc ? S.autoDiscountPct(doc, date) : 0) / 100;
            const v = Math.min(+amt.value || 0, left / keep);
            box.checked = v > 0.004; if (v > 0.004) amt.value = U.r2(v);
            left = U.r2(left - Math.max(0, v) * keep);
          });
          b.dispatchEvent(new Event('input', { bubbles: true }));
        }
        break;
      }
      case 'capital': capitalForm({ amount: op.amount, date: op.date }); break;
      case 'loan': loanForm(); fillModal({ date: op.date, amount: op.amount, loan: op.longTerm ? '2501' : '2103', cash, rate: op.rate }); break;
      case 'repayLoan': repayLoanForm(); fillModal({ date: op.date, principal: op.amount, cash, amount: op.amount, from: cash }); break;
      case 'drawings': case 'distribution': distributionForm({ amount: op.amount, date: op.date }); break;
      case 'sellAsset': sellAssetForm(); fillModal({ date: op.date, price: op.amount, cash: op.method === 'cash' ? op.amount : null, to: cash, amount: op.amount }); break;
      case 'journal': aiProposal(op.draft); return true;
      default: return false;
    }
    const b = $('modalBody');
    if (b && modal.open) b.insertAdjacentHTML('afterbegin', `<div class="rule-box agent-note">${L2('جهّزتُ العملية من وصفك: ', 'Prepared from your description: ')}«${esc(op.text)}». ${esc(added + tradeNote)}${L2('راجع القيد بالأسفل ثم اضغط «تسجيل».', 'Check the entry below, then press Record.')}</div>`);
    return true;
  }
  /** The box itself: read the sentence (Claude first when available), then open the filled form. */
  async function agentRun(box) {
    const ta = box.querySelector('textarea'), msg = box.querySelector('.agent-msg'), btn = box.querySelector('[data-agent-go]');
    const text = ta.value.trim();
    if (!text) { msg.textContent = L2('اكتب العملية أولاً', 'Write the operation first'); return; }
    let op = null;
    if (sampler) {
      btn.disabled = true; msg.textContent = L2('جارٍ الفهم…', 'Reading…');
      try { op = aiCleanOp(await sampler.json(aiOpPrompt(text), { cache: false }), text); } catch (e) { aiOff(e); op = null; }
      btn.disabled = false;
    }
    if (!op) op = parseOp(text);
    if (!op) { msg.textContent = L2('لم أفهم العملية. اكتب ماذا حدث، والمبلغ، ونقداً أو على الحساب، ومع من — أو اختر من «عمليات أخرى».', 'Not understood. Say what happened, the amount, cash or on account, and with whom — or pick from Other operations.'); return; }
    msg.textContent = '';
    try { runOp(op); ta.value = ''; } catch (ex) { if (!ex.user) throw ex; msg.textContent = tx(ex.user); }
  }
  const agentBox = () => `<div class="agent">
      <div class="agent-head">${icon('journal')}<b>${L2('اكتب العملية، ويُجهَّز قيدها تلقائياً', 'Write the operation; its entry is prepared for you')}</b></div>
      <div class="agent-row"><textarea class="input" rows="2" placeholder="${L2('مثال: اشترينا سيارة على الحساب من شركة …  ·  دفعنا رواتب الموظفين نقداً  ·  قدمنا خدمة للعميل … على الحساب', 'e.g. Bought a car on account from … · Paid salaries in cash · Delivered a service to … on account')}"></textarea>
        <button type="button" class="btn btn-primary" data-agent-go>${L2('جهّز القيد', 'Prepare entry')}</button></div>
      <small class="muted agent-msg"></small></div>`;

  /* ---------- New operation: one place for every transaction ---------- */
  function opsList() {
    const T = id => { const tp = TPL.find(id); return tp ? ['tpl-' + id, tx(tp.title), () => tplForm(id)] : null; };
    const cats = [
      { title: L2('المبيعات والإيرادات', 'Sales & revenue'), items: [
        ['sale-goods', L2('بيع بضاعة (نقداً / آجل / بكمبيالة)', 'Sell merchandise (cash / credit / note)'), () => saleForm({ type: 'goods' })],
        ['sale-service', L2('تقديم خدمة أو إيراد آخر', 'Service or other revenue'), () => saleForm({ type: 'service' })],
        ['collect', L2('تحصيل من عميل (الخصم المسموح به يُحسب تلقائياً)', 'Collect from a customer (discount allowed is automatic)'), () => settleForm('customer')],
        ['adv-c', L2('تحصيل مقدم من عميل', 'Advance from a customer'), () => advanceForm('customer')],
        ['ret-s', L2('مردودات ومسموحات المبيعات', 'Sales returns & allowances'), () => returnForm({ side: 'sale' })],
        ['accrual-c', L2('تحصيل المستحقات (إيراد مستحق)', 'Collect accruals (accrued revenue)'), () => accrualForm({ side: 'collect' })],
        T('freight_out')] },
      { title: L2('المشتريات والمصروفات', 'Purchases & expenses'), items: [
        ['buy-goods', L2('شراء بضاعة (خصم تجاري / نقدي، شرط الشحن)', 'Buy merchandise (trade / cash discount, shipping terms)'), () => purchaseForm({ type: 'goods' })],
        ['buy-asset', L2('شراء أصل ثابت (نقداً / على الحساب / بكمبيالة)', 'Buy a fixed asset (cash / credit / note)'), () => purchaseForm({ type: 'asset' })],
        ['buy-supplies', L2('شراء مهمات', 'Buy supplies'), () => purchaseForm({ type: 'supplies' })],
        ['buy-exp', L2('مصروف (مدفوع / آجل / مستحق)', 'Expense (paid / credit / accrued)'), () => purchaseForm({ type: 'expense' })],
        ['buy-prepaid', L2('مصروف مدفوع مقدماً بمهلة', 'Prepaid expense over a period'), () => purchaseForm({ type: 'prepaid' })],
        ['pay', L2('سداد لمورد (الخصم المكتسب يُحسب تلقائياً)', 'Pay a supplier (discount earned is automatic)'), () => settleForm('supplier')],
        ['adv-s', L2('سداد مقدم لمورد', 'Advance to a supplier'), () => advanceForm('supplier')],
        ['ret-p', L2('مردودات ومسموحات المشتريات', 'Purchase returns & allowances'), () => returnForm({ side: 'purchase' })],
        ['accrual-p', L2('سداد مصروف مستحق (رواتب ومصروفات مستحقة)', 'Pay an accrued expense (accrued salaries / expenses)'), () => accrualForm({ side: 'pay' })],
        T('freight_in')] },
      { title: L2('الأصول الثابتة', 'Fixed assets'), items: [
        ['sell-asset', L2('بيع أصل ثابت (الإهلاك والربح أو الخسارة تلقائياً)', 'Sell a fixed asset (depreciation and gain/loss automatic)'), () => sellAssetForm()],
        ['reg-asset', L2('إضافة أصل قائم إلى سجل الأصول', 'Add an existing asset to the register'), registerAssetForm]] },
      { title: L2('التمويل وحقوق الملكية', 'Financing & equity'), items: [
        ['capital', L2('زيادة رأس المال (نقداً)', 'Add capital (cash)'), () => capitalForm()], T('invest_assets'),
        ['dist', L2('التوزيعات (المسحوبات)', 'Distributions (drawings)'), () => distributionForm()],
        ['loan', L2('الحصول على قرض (بفائدة)', 'Borrow a loan (with interest)'), loanForm],
        ['repay-loan', L2('سداد قرض مع فوائده', 'Repay a loan with interest'), () => repayLoanForm()],
        T('repay')].concat(cashOpts().length > 1 ? [['transfer', t('bank.transfer'), transferForm]] : []) },
      { title: L2('نهاية الفترة', 'Period end'), items: [
        ['auto', L2('التسويات التلقائية (إهلاك، مقدمات، فوائد مستحقة)', 'Automatic adjustments (depreciation, prepaids, accrued interest)'), () => { modal.close(); location.hash = '#period'; }]]
        .concat(TPL.LIST.filter(x => x.cat === 'adjust' && !x.hidden).map(x => T(x.id))) },
      { title: L2('أخرى', 'Other'), items: [
        ['opening', L2('أرصدة أول المدة', 'Opening balances'), openingForm],
        ['prepaid-spread', L2('تحديد مهلة مصروف مقدم مسجل', 'Set a period for a recorded prepaid expense'), () => spreadForm('prepaid')],
        ['unearned-spread', L2('تحديد مدة إيراد مقدم مسجل', 'Set a period for recorded unearned revenue'), () => spreadForm('unearned')],
        ['manual', L2('قيد يومية يدوي', 'Manual journal entry'), () => journalForm()]] },
    ];
    cats.forEach(c => { c.items = c.items.filter(Boolean); });
    return cats;
  }
  /** Position "cat:item" of an operation in the list, by its id. */
  const opAt = (cats, id) => { for (let ci = 0; ci < cats.length; ci++) { const ii = cats[ci].items.findIndex(it => it[0] === id); if (ii >= 0) return ci + ':' + ii; } return ''; };
  function opsChooser() {
    const cats = opsList();
    openModal({
      title: L2('عملية جديدة', 'New operation'), wide: true,
      body: `${agentBox()}
        <div class="quick quick-modal">
          ${[['sale-service', 'invoices', L2('بيع / إيراد', 'Sale / revenue')], ['buy-exp', 'cart', L2('شراء / مصروف', 'Purchase / expense')], ['collect', 'inArrow', L2('تحصيل من عميل', 'Collect from customer')],
            ['pay', 'outArrow', L2('سداد لمورد', 'Pay a supplier')], ['ret-p', 'returns', L2('مردودات ومسموحات', 'Returns & allowances')], ['accrual-c', 'accrual', L2('تحصيل المستحقات', 'Collect accruals')],
            ['dist', 'share', L2('التوزيعات', 'Distributions')], ['manual', 'journal', L2('قيد يدوي', 'Manual entry')]]
            .map(([id, ic, l]) => { const at = opAt(cats, id); return at ? `<button type="button" class="quick-btn" data-op="${at}">${icon(ic)}<span>${l}</span></button>` : ''; }).join('')}
        </div>
        <label class="search ops-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input type="search" id="opsQ" placeholder="${L2('ابحث عن عملية…', 'Search operations…')}" autocomplete="off"></label>
        <div class="ops-all" id="opsAll"><h4 class="form-h" style="margin-top:4px">${L2('كل العمليات', 'All operations')}</h4>
        ${cats.map((c, ci) => `<div class="tpl-cat" data-cat><h4>${esc(c.title)}</h4><div class="tpl-items">${c.items.map((it, ii) => `<button type="button" class="tpl-item" data-op="${ci}:${ii}">${esc(it[1])}</button>`).join('')}</div></div>`).join('')}
        </div>`,
      init: b => {
        b.addEventListener('click', e => {
          const x = e.target.closest('[data-op]');
          if (!x) return;
          const [ci, ii] = x.dataset.op.split(':').map(Number);
          try { cats[ci].items[ii][2](); } catch (ex) { if (!ex.user) throw ex; toast(tx(ex.user)); }
        });
        b.querySelector('#opsQ').addEventListener('input', e => {
          const q = e.target.value.trim().toLowerCase();
          b.querySelectorAll('[data-cat]').forEach(cat => {
            let any = false;
            cat.querySelectorAll('[data-op]').forEach(btn => { const hit = !q || btn.textContent.toLowerCase().includes(q); btn.style.display = hit ? '' : 'none'; any = any || hit; });
            cat.style.display = any ? '' : 'none';
          });
        });
      },
    });
  }

  /* ==========================================================
     AI (published page only): drafting entries and reviewing the books
     ========================================================== */
  let sampler = null;
  const AI_OFF = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'];
  function aiErrText(e) {
    const c = e && e.code;
    if (c === 'rate_limited') return L2('طلبات كثيرة؛ حاول بعد قليل.', 'Too many requests; try again shortly.');
    if (c === 'not_granted') return L2('لم يُسمح باستخدام الذكاء الاصطناعي في هذه الصفحة.', 'Using Claude was not allowed on this page.');
    if (c === 'invalid_json' || c === 'empty_completion') return L2('لم أفهم الرد؛ أعد صياغة الوصف.', 'The reply was not understood; rephrase and try again.');
    if (c === 'refused') return L2('تعذّر تنفيذ الطلب؛ غيّر الوصف.', 'The request could not be completed; change the wording.');
    if (c === 'session_expired') return L2('سجّل الدخول من جديد.', 'Sign in again.');
    return L2('تعذّر الاتصال؛ حاول مرة أخرى.', 'Could not connect; try again.');
  }
  function aiOff(e) { if (e && AI_OFF.includes(e.code)) { sampler = null; document.documentElement.classList.remove('ai-on'); } }
  const aiChart = () => S.state.accounts.map(a => `${a.code} | ${a.ar} | ${a.type}${a.contra ? ' (contra)' : ''}`).join('\n');
  function aiEntryPrompt(text) {
    const contacts = S.state.contacts.map(c => `${c.kind}: ${tx(c.name)}`).join('\n') || '—';
    return `You are the bookkeeping engine of an accounting system built on a Saudi university "Principles of Accounting and Reporting" course: double entry, accrual basis, perpetual inventory (merchandise purchases debit Inventory 1150; purchase returns and discounts earned credit Inventory; a merchandise sale is two entries: the sale, and Cost of goods sold 5001 against Inventory 1150; trade discounts are not recorded; cash discounts allowed go to 4503; freight-in is added to Inventory; freight-out is 5705). Owner withdrawals go to 3301. Advances from customers go to 2401, prepaid expenses to 1401, accrued expenses to 2302, accrued salaries to 2301, accrued revenue to 1203. Notes: notes receivable 1202, notes payable 2102 (short) / 2502 (long). There is no VAT in this system: never add tax lines.
Today is ${U.today()}. Currency: SAR.

Chart of accounts (code | Arabic name | type):
${aiChart()}

Known customers and suppliers:
${contacts}

Turn the transaction below into journal entries using only codes from the chart. Debits must equal credits in each entry. Amounts are plain numbers. If an entry uses Debtors 1201 or Creditors 2101, give the customer's or supplier's name. If the text gives no date, use today.
Reply with only JSON in this shape:
{"entries":[{"date":"YYYY-MM-DD","desc":"short Arabic description","kind":"regular","lines":[{"acc":"0000","dr":0,"cr":0}]}],"contact":{"name":"","kind":"customer"},"note":""}
"kind" is "adjusting" only for period-end adjusting entries. "contact" is null when no customer or supplier is involved. "note" is one short Arabic sentence ONLY when you had to assume something, otherwise "".

Transaction:
${text}`;
  }
  /** Checks what the AI proposed: known accounts, non-negative numbers, balanced entries. */
  function aiValidate(res) {
    const bad = L2('لم يُقترح قيد صالح؛ أعد صياغة الوصف بتفاصيل أكثر.', 'No valid entry was proposed; describe it in more detail.');
    if (!res || !Array.isArray(res.entries) || !res.entries.length) return { err: bad };
    const entries = [];
    for (const e of res.entries.slice(0, 4)) {
      if (!e || !Array.isArray(e.lines)) return { err: bad };
      const lines = e.lines.map(l => ({ acc: String(l && l.acc || '').trim(), dr: U.r2(+l.dr || 0), cr: U.r2(+l.cr || 0) })).filter(l => l.dr || l.cr);
      if (lines.length < 2 || lines.some(l => !S.account(l.acc) || l.dr < 0 || l.cr < 0 || (l.dr && l.cr))) return { err: bad };
      const dr = U.r2(lines.reduce((s, l) => s + l.dr, 0)), cr = U.r2(lines.reduce((s, l) => s + l.cr, 0));
      if (Math.abs(dr - cr) > 0.004) return { err: bad };
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || '')) ? e.date : U.today();
      entries.push({ date, desc: String(e.desc || '').slice(0, 200) || L2('قيد مقترح', 'Proposed entry'), kind: e.kind === 'adjusting' ? 'adjusting' : 'regular', lines });
    }
    let ct = null;
    if (res.contact && typeof res.contact === 'object' && res.contact.name) {
      const kind = res.contact.kind === 'supplier' ? 'supplier' : 'customer';
      const name = String(res.contact.name).trim().slice(0, 120);
      const n = name.toLowerCase();
      const m = S.state.contacts.find(c => c.kind === kind && (tx(c.name).trim().toLowerCase() === n || tx(c.name).toLowerCase().includes(n) || n.includes(tx(c.name).toLowerCase())));
      ct = { kind, name, id: m ? m.id : null };
    }
    return { entries, ct, note: typeof res.note === 'string' ? res.note.slice(0, 300) : '' };
  }
  async function aiDraftFlow(b) {
    const text = b.querySelector('#aiText').value.trim(), msg = b.querySelector('#aiMsg'), btn = b.querySelector('#aiGo');
    if (!sampler) return;
    if (!text) { msg.textContent = L2('اكتب العملية أولاً', 'Describe the transaction first'); return; }
    btn.disabled = true; msg.textContent = L2('جارٍ التفكير…', 'Thinking…');
    try {
      const res = await sampler.json(aiEntryPrompt(text), { cache: false });
      const d = aiValidate(res);
      if (d.err) { msg.textContent = d.err; return; }
      aiProposal(d);
    } catch (e) { msg.textContent = aiErrText(e); aiOff(e); }
    finally { btn.disabled = false; }
  }
  function aiProposal(d) {
    const all = d.entries.flatMap(e => e.lines);
    const needC = all.some(l => l.acc === '1201'), needS = all.some(l => l.acc === '2101');
    const kind = needC ? 'customer' : needS ? 'supplier' : null;
    const ctSel = kind ? fld((kind === 'customer' ? t('f.customer') : t('f.supplier')) + ' *', sel('aiCt', [['', '—']].concat(S.state.contacts.filter(c => c.kind === kind).map(c => [c.id, tx(c.name)])).concat([['__new', L2('+ جديد…', '+ New…')]]),
      d.ct && d.ct.kind === kind ? (d.ct.id || '__new') : '')) + `<div id="newContactBox">${fld(t('f.name') + ' *', inp('newContact', 'text', d.ct && !d.ct.id ? d.ct.name : ''))}</div>` : '';
    openModal({
      title: L2('قيد مقترح — راجعه قبل الحفظ', 'Proposed entry — review before saving'), wide: true, submit: L2('حفظ القيد', 'Save entry'),
      body: `${d.note ? `<div class="rule-box">${esc(d.note)}</div>` : ''}
        ${previewEntries(d.entries.map(e => ({ desc: e.desc, lines: e.lines })))}
        ${kind ? `<div class="form-grid" style="margin-top:12px">${ctSel}</div>` : ''}
        ${d.entries.length === 1 ? `<button type="button" class="btn btn-ghost btn-sm" id="aiEdit" style="margin-top:12px">${L2('تعديل في نموذج القيد', 'Edit in the entry form')}</button>` : ''}`,
      init: b => {
        if (kind) bindNewContact(b, 'aiCt');
        const ed = b.querySelector('#aiEdit');
        if (ed) ed.addEventListener('click', () => { const e = d.entries[0]; journalForm({ ...e, contactId: kind && vOf(b, 'aiCt') !== '__new' ? vOf(b, 'aiCt') : null }); });
      },
      handler: fd => {
        let contactId = null;
        if (kind) { const c = resolveContact(fd, 'aiCt', kind); if (c.err) return c.err; contactId = c.id; }
        S.addJournals(d.entries.map(e => ({ ...e, contactId })));
        toast(t('je.saved'));
      },
    });
  }
  async function aiReview() {
    if (!sampler) return;
    const asOf = closeDefault(), E = S.ledger();
    const tb = S.trialBalance(E, asOf, 'after');
    const tbTxt = tb.rows.map(r => `${r.a.code} ${r.a.ar}: Dr ${r.dr} Cr ${r.cr}`).join('\n') || '—';
    const entries = E.filter(e => e.date <= asOf).slice(-200).map(e => `${e.date} ${e.ref} [${e.source}/${e.kind}] ${descText(e.desc)} :: ` + e.lines.map(l => `${l.acc} ${+l.dr ? 'Dr ' + l.dr : 'Cr ' + l.cr}`).join(', ')).join('\n') || '—';
    const local = S.audit(asOf).map(i => '- ' + i.ar).join('\n') || '—';
    const prompt = `You are reviewing the books of a small organization for accounting errors the way an accounting professor checks a student's work in a "Principles of Accounting and Reporting" course (double entry, accrual basis, adjusting and closing entries, perpetual inventory).

Chart of accounts (code | Arabic name | type):
${aiChart()}

Adjusted trial balance as of ${asOf}:
${tbTxt}

Journal (latest entries):
${entries}

Automatic checks already reported (do not repeat them):
${local}

Find real mistakes only: wrong account or wrong side, capital expenditure recorded as an expense or the reverse, owner withdrawals recorded as an expense, revenue recognised before it is earned, missing or wrong adjusting entries, entries that look duplicated, amounts that do not fit. Reply with only a JSON array (at most 10 items) of
{"severity":"error|warning|info","ref":"entry ref or empty","title":"short Arabic title","detail":"one or two Arabic sentences","fix":"the correcting entry in Arabic, or empty"}
Reply [] when nothing is wrong.`;
    ui.ai = { busy: true };
    render();
    try {
      const res = await sampler.json(prompt, { cache: false });
      ui.ai = { items: Array.isArray(res) ? res.slice(0, 10) : [] };
    } catch (e) { ui.ai = { err: aiErrText(e) }; aiOff(e); }
    if (parseHash().route === 'period') render();
  }

  function payForm(id) {
    const e = S.state.expenses.find(x => x.id === id); if (!e) return;
    const c = S.expCalc(e);
    openModal({
      title: t('exp.payTitle', e.number), submit: t('act.pay'),
      body: `<div class="form-grid">
        <div class="preview-box"><span>${esc(tx(e.desc))}</span><span>${L2('المتبقي', 'Balance due')}: <b>${money(c.due)}</b> ${cur()}</span></div>
        ${fld(t('f.date'), inp('date', 'date', U.today(), 'required'))}
        ${fld(t('f.payFrom'), sel('via', cashOpts(), '1101'))}
        ${fld(L2('المبلغ المدفوع', 'Amount paid'), inp('amount', 'number', c.due, 'min="0" step="0.01" inputmode="decimal"'), true)}</div>`,
      handler: fd => {
        if (!fd.get('date')) return t('err.required');
        const amount = U.r2(+fd.get('amount') || 0);
        if (amount <= 0) return t('err.amount');
        if (amount > c.due + 0.004) return L2('المبلغ أكبر من المتبقي', 'Amount exceeds the balance due');
        S.addPayment(id, { date: fd.get('date'), amount, from: fd.get('via') });
        toast(t('exp.paid.toast'));
      },
    });
  }

  /* Customer / supplier on entries that use Debtors (1201) or Creditors (2101) */
  const contactField = () => {
    const opt = k => S.state.contacts.filter(c => c.kind === k).map(c => [c.id, tx(c.name)]);
    return `<div id="ctCust">${fld(accLabel('1201') + ' — ' + t('f.customer') + ' *', sel('ctCustomer', [['', '—']].concat(opt('customer'))))}</div>
      <div id="ctSupp">${fld(accLabel('2101') + ' — ' + t('f.supplier') + ' *', sel('ctSupplier', [['', '—']].concat(opt('supplier'))))}</div>
      <p class="muted" id="ctHint" style="font-size:12.5px;display:none">${L2('أضف العميل أو المورد أولاً من صفحة العملاء والموردين.', 'Add the customer or supplier first on the Customers & Suppliers page.')}</p>`;
  };
  // lines that already name their own customer / supplier need no choice here
  const uses = (lines, code) => lines.some(l => l.acc === code && !l.ct && ((+l.dr || 0) || (+l.cr || 0)));
  function toggleContact(b, lines) {
    const c = uses(lines, '1201'), s = uses(lines, '2101');
    b.querySelector('#ctCust').style.display = c ? '' : 'none';
    b.querySelector('#ctSupp').style.display = s ? '' : 'none';
    const none = (c && !S.state.contacts.some(x => x.kind === 'customer')) || (s && !S.state.contacts.some(x => x.kind === 'supplier'));
    b.querySelector('#ctHint').style.display = none ? '' : 'none';
  }
  /** The contact for an entry (an entry may use Debtors or Creditors, not both with different parties). */
  function pickContact(fd, lines) {
    const c = uses(lines, '1201'), s = uses(lines, '2101');
    if (c && s) throw Object.assign(new Error('both'), { user: { ar: 'قيد واحد لا يجمع المدينين والدائنين؛ سجّلهما في قيدين', en: 'Record Debtors and Creditors in separate entries' } });
    return c ? fd.get('ctCustomer') || null : s ? fd.get('ctSupplier') || null : null;
  }

  /* ---------- Ready-made entries ---------- */
  function tplCodes(codes) {
    const A = S.state.accounts;
    if (codes === 'CASH') return S.CASH_CODES.slice();
    if (codes === 'NONCUR') return A.filter(a => a.type === 'asset' && a.group === 'noncurrent' && !a.contra).map(a => a.code).concat(['1402']);
    if (codes === 'REV') return A.filter(a => a.type === 'revenue' && !a.contra && a.code !== '4501').map(a => a.code);
    if (codes === 'EXP') return A.filter(a => a.type === 'expense' && a.code !== '5001').map(a => a.code);
    return codes;
  }

  const tplChooser = () => opsChooser();

  function tplForm(id) {
    const tp = TPL.find(id); if (!tp) return;
    const ex = tp.ex || {};
    const pre = (tp.prefill && tp.prefill(S, ex)) || {};
    const fieldOne = f => {
      const lbl = tx(f.label);
      if (f.type === 'acc') return fld(lbl, sel(f.k, tplCodes(f.codes).filter(c => S.account(c)).map(c => [c, accName(c)]), ex[f.k]));
      if (f.type === 'choice') return fld(lbl, sel(f.k, f.options.map(([v, l]) => [v, tx(l)]), ex[f.k]));
      if (f.type === 'check') return `<label class="check field"><input type="checkbox" name="${f.k}" ${ex[f.k] ? 'checked' : ''}> ${esc(lbl)}</label>`;
      const val = pre[f.k] != null ? pre[f.k] : '';
      return fld(lbl, inp(f.k, 'number', val, 'step="any" min="0"' + (f.type === 'percent' ? ' max="100"' : '') + ' inputmode="decimal"'));
    };
    // fields with `when` show only for some inputs (e.g. daily wage × days for salaries)
    const fieldHtml = f => f.when ? `<div class="tpl-when" data-when="${f.k}">${fieldOne(f)}</div>` : fieldOne(f);
    /** Calculation steps, why the entry is made and its effect on the statements (adjusting entries). */
    const explain = v => !tp.why ? '' : `<div class="explain">
        ${tp.steps ? `<div><b>${L2('خطوات الحساب', 'Calculation steps')}</b><span dir="auto">${esc(tx(tp.steps(v)))}</span></div>` : ''}
        <div><b>${L2('لماذا هذا القيد؟', 'Why this entry?')}</b><span>${esc(tx(tp.why))}</span></div>
        <div><b>${L2('الأثر على القوائم المالية', 'Effect on the financial statements')}</b><span>${esc(tx(tp.effect))}</span></div></div>`;
    /** Problems with the inputs or the entries they produce ('' = fine). */
    const problem = v => {
      for (const f of tp.fields) {
        if (f.type === 'acc' || f.type === 'check' || f.type === 'choice') continue;
        if (v[f.k] < 0) return L2('لا يُقبل رقم سالب: ', 'No negative numbers: ') + tx(f.label);
        if (f.type === 'percent' && v[f.k] > 100) return L2('النسبة لا تزيد على 100: ', 'A percentage cannot exceed 100: ') + tx(f.label);
      }
      const chk = tp.check ? tp.check(v) : true;
      if (chk !== true) return tx(chk);
      const entries = tp.build(v).filter(e => e.lines.length >= 2);
      if (!entries.length) return L2('أدخل المبالغ لعرض القيد', 'Enter the amounts to see the entry');
      for (const e of entries) {
        const dr = U.r2(e.lines.reduce((s, l) => s + l.dr, 0)), cr = U.r2(e.lines.reduce((s, l) => s + l.cr, 0));
        if (Math.abs(dr - cr) > 0.004 || e.lines.some(l => l.dr < 0 || l.cr < 0)) return L2('القيد غير متوازن؛ راجع المبالغ', 'The entry does not balance; check the amounts');
      }
      return '';
    };
    openModal({
      title: tx(tp.title), wide: true, submit: L2('حفظ القيد', 'Save entry'),
      body: `<div class="form-grid">${fld(t('f.date') + ' *', inp('date', 'date', U.today(), 'required'))}${fld(L2('البيان (اختياري)', 'Description (optional)'), inp('desc', 'text', ''))}
          ${tp.fields.map(fieldHtml).join('')}<div class="span2" id="ctBox">${contactField()}</div></div>
        <p class="muted" id="tplNote" style="margin-top:10px"></p><div id="tplPreview"></div>`,
      init: b => {
        const upd = e => {
          // refill dependent amounts (e.g. an asset's cost) when an account choice changes
          if (tp.prefill && e && e.type === 'change' && e.target.tagName === 'SELECT' && tp.fields.some(f => f.k === e.target.name && f.type === 'acc')) {
            const p = tp.prefill(S, readTpl(tp, b)) || {};
            Object.entries(p).forEach(([k, val]) => { const el = b.querySelector(`[name=${k}]`); if (el) el.value = val; });
          }
          const v = readTpl(tp, b);
          tp.fields.forEach(f => { if (f.when) { const el = b.querySelector(`[data-when="${f.k}"]`); if (el) el.style.display = f.when(v) ? '' : 'none'; } });
          b.querySelector('#tplNote').textContent = tp.note ? tx(tp.note(v)) : '';
          const err = problem(v);
          const entries = err ? [] : tp.build(v).filter(x => x.lines.length >= 2);
          toggleContact(b, entries.flatMap(x => x.lines));
          b.querySelector('#tplPreview').innerHTML = err ? `<div class="je-status bad">${esc(err)}</div>` :
            `<h4 class="form-h">${L2('معاينة القيد', 'Entry preview')}</h4>` + entries.map(x => `<p class="muted" style="margin:6px 0">${esc(tx(x.desc))}</p>${entryTable(x.lines)}`).join('') + eqEffect(entries.flatMap(x => x.lines)) + explain(v);
          $('modalSubmit').disabled = !!err;
        };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
      },
      handler: (fd, b) => {
        if (!fd.get('date')) return t('err.required');
        const v = readTpl(tp, b);
        const err = problem(v);
        if (err) return err;
        const date = fd.get('date'), desc = (fd.get('desc') || '').trim();
        const entries = tp.build(v).filter(e => e.lines.length >= 2);
        const contactId = pickContact(fd, entries.flatMap(e => e.lines));
        // entries on a customer / supplier reflect on their open documents (oldest first)
        if (entries.length) S.addJournals(entries.map(e => ({ date, desc: desc || e.desc, kind: tp.kind || 'regular', template: tp.id, lines: e.lines, contactId })));
        toast(t('je.saved'));
      },
    });
  }
  function readTpl(tp, b) {
    const v = {};
    tp.fields.forEach(f => {
      const el = b.querySelector(`[name=${f.k}]`);
      if (!el) return;
      v[f.k] = f.type === 'acc' || f.type === 'choice' ? el.value : f.type === 'check' ? el.checked : (el.value === '' ? 0 : +el.value);
      if (Number.isNaN(v[f.k])) v[f.k] = 0;
    });
    return v;
  }

  function recordClosing() {
    const asOf = closeDefault();
    const prev = S.closingPreview(S.ledger(), asOf);
    if (!prev.length) return;
    askConfirm(L2('سيتم تسجيل ' + prev.length + ' قيود إقفال بتاريخ ' + asOf + '، وتُقفل الفترة حتى هذا التاريخ: لا يمكن بعدها تسجيل أو إلغاء أي قيد بتاريخ ' + asOf + ' أو قبله. هل تريد المتابعة؟',
      prev.length + ' closing entries will be recorded on ' + asOf + ' and the books will be closed through that date: nothing can be recorded or cancelled on or before ' + asOf + '. Continue?'), () => {
      S.addJournals(prev.map(p => ({ date: asOf, desc: p.desc, kind: 'closing', lines: p.lines })),
        { kind: 'closing', ar: prev.length + ' قيود إقفال بتاريخ ' + asOf, en: prev.length + ' closing entries on ' + asOf });
      toast(L2('تم تسجيل قيود الإقفال', 'Closing entries recorded'));
    });
  }

  /** In-page yes/no (browser confirm() is blocked on the published page). */
  function askConfirm(message, onYes) {
    openModal({
      title: L2('تأكيد', 'Confirm'),
      body: `<p style="margin:0;line-height:1.8">${esc(message)}</p>`,
      submit: L2('تأكيد', 'Confirm'),
      handler: () => { onYes(); },
    });
  }

  function accountForm() {
    openModal({
      title: t('acc.newTitle'),
      body: `<div class="form-grid">
        ${fld(t('f.code') + ' *', inp('code', 'text', '', 'required inputmode="numeric" dir="ltr"'))}
        ${fld(t('f.type'), sel('type', S.TYPES.map(x => [x, t('type.' + x)]), 'expense'))}
        ${fld(L2('التصنيف الفرعي (للأصول والالتزامات)', 'Sub-class (assets & liabilities)'), sel('group', [['current', L2('متداول', 'Current')], ['noncurrent', L2('غير متداول', 'Non-current')]], 'current'))}
        ${fld(t('f.nameAr') + ' *', inp('ar', 'text', '', 'required'))}
        ${fld(t('f.nameEn'), inp('en', 'text', '', 'dir="ltr"'))}</div>`,
      handler: fd => {
        const code = (fd.get('code') || '').trim(), ar = (fd.get('ar') || '').trim(), en = (fd.get('en') || '').trim();
        if (!code || (!ar && !en)) return t('err.required');
        if (S.account(code)) return t('acc.dup');
        const type = fd.get('type');
        S.addAccount({ code, type, group: (type === 'asset' || type === 'liability') ? fd.get('group') : null, ar: ar || en, en: en || ar });
        toast(t('acc.saved'));
      },
    });
  }

  function contactForm() {
    openModal({
      title: t('ct.newTitle'),
      body: `<div class="form-grid">
        ${fld(t('f.kind'), sel('kind', [['customer', t('kind.customer')], ['supplier', t('kind.supplier')]], ui.ctTab))}
        ${fld(t('f.name') + ' *', inp('name', 'text', '', 'required'))}
        ${fld(t('f.phone'), inp('phone', 'tel', '', 'dir="ltr"'))}
        ${fld(t('f.email'), inp('email', 'email', '', 'dir="ltr"'))}</div>`,
      handler: fd => {
        const name = (fd.get('name') || '').trim();
        if (!name) return t('err.required');
        S.addContact({ kind: fd.get('kind'), name, phone: (fd.get('phone') || '').trim(), email: (fd.get('email') || '').trim() });
        ui.ctTab = fd.get('kind');
        toast(t('ct.saved'));
      },
    });
  }

  function transferForm() {
    const opts = cashOpts();
    openModal({
      title: t('bank.transfer'),
      body: `<div class="form-grid">
        ${fld(t('f.from'), sel('from', opts, '1102'))}
        ${fld(t('f.to'), sel('to', opts, '1101'))}
        ${fld(t('f.transferAmount') + ' *', inp('amount', 'number', '', 'min="0" step="0.01" required inputmode="decimal"'))}
        ${fld(t('f.date'), inp('date', 'date', U.today(), 'required'))}</div>`,
      handler: fd => {
        const amount = U.r2(+fd.get('amount')), from = fd.get('from'), to = fd.get('to');
        if (from === to) return t('bank.same');
        if (!amountOk(amount)) return t('err.amount');
        if (!fd.get('date')) return t('err.required');
        const desc = { ar: I18N.ar['bank.transferDesc'].replace('{0}', S.account(from).ar).replace('{1}', S.account(to).ar),
                       en: I18N.en['bank.transferDesc'].replace('{0}', S.account(from).en).replace('{1}', S.account(to).en) };
        S.addJournal({ date: fd.get('date'), desc, lines: [{ acc: to, dr: amount, cr: 0 }, { acc: from, dr: 0, cr: amount }] });
        toast(t('bank.saved'));
      },
    });
  }

  /* ==========================================================
     MAZEN — the assistant on the left. He answers questions about the system,
     prepares entries from a sentence, reviews the entries and opens any of them
     for editing. His built-in answers work everywhere; on the published page
     Claude answers what he cannot (with the page's own tools).
     ========================================================== */
  const mz = { msgs: [], busy: false, open: null, ctl: null, tools: null, acts: {}, seq: 0 };
  const MZ_KEY = 'uniacc.mazen';
  const mzIsOpen = () => { if (mz.open == null) { const p = pref.get(MZ_KEY); mz.open = p ? p === '1' : window.innerWidth >= 1280; } return mz.open; };
  function setMazen(open) {
    mz.open = open; pref.set(MZ_KEY, open ? '1' : '0');
    document.body.classList.toggle('mz-open', open);
    if (open) setTimeout(() => { const ta = $('mzText'); if (ta) { ta.focus(); mzScroll(); } }, 30);
  }
  const mzStatus = () => sampler ? L2('مساعدك في النظام · متصل بـ Claude', 'Your assistant · connected to Claude') : L2('مساعدك في النظام · يعمل دون إنترنت', 'Your assistant · works offline');
  /** A button inside a reply runs a function kept here (replies are redrawn when the language changes). */
  const mzAct = fn => { const id = 'a' + (++mz.seq); mz.acts[id] = fn; return id; };
  const mzBtn = (label, fn, cls) => `<button type="button" class="mz-act${cls ? ' ' + cls : ''}" data-mz-act="${mzAct(fn)}">${esc(label)}</button>`;
  const mzText = html => String(html || '').replace(/<br\s*\/?>/g, '\n').replace(/<\/(li|p|div)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();
  function mzPush(who, html, text) {
    const m = { id: ++mz.seq, who, html, text: text != null ? text : mzText(html) };
    mz.msgs.push(m);
    if (mz.msgs.length > 60) mz.msgs.splice(0, mz.msgs.length - 60);
    mzPaint();
    return m.id;
  }
  function mzUpdate(id, text, done) {
    const m = mz.msgs.find(x => x.id === id); if (!m) return;
    m.text = text; m.html = mzFormat(text) + (done ? '' : ` <span class="mz-dots"></span>`);
    const el = document.querySelector(`[data-mz-msg="${id}"]`);
    if (el) { el.innerHTML = m.html; mzScroll(); } else mzPaint();
  }
  /** Claude's plain text → safe HTML (bold and line breaks only). */
  const mzFormat = s => esc(String(s || '')).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#+\s*/gm, '').replace(/\n/g, '<br>');
  const mzScroll = () => { const box = $('mzMsgs'); if (box) box.scrollTop = box.scrollHeight; };
  const mzWelcome = () => L2(`<b>أهلاً، أنا مازن.</b> مساعدك في نظام المحاسبة. أستطيع:<ul>
      <li>فهم أي عملية تكتبها بكلماتك (ولو بالأرقام كتابةً)، وترتيبها لك: الحساب والمبلغ وطريقة السداد وشرط الخصم والعمر والخردة والقيد المتوقع — ثم أرسلها للتسجيل التلقائي.</li>
      <li>الإجابة عن أي سؤال عن النظام: كيف يشتغل، وكيف تسجل أي قيد، و«وين ألقى …؟».</li>
      <li>مراجعة القيود واكتشاف الأخطاء.</li>
      <li>فتح أي قيد لتعديل مبلغه أو تاريخه أو بيانه.</li></ul>اكتب سؤالك أو العملية بالأسفل.`,
    `<b>Hi, I'm Mazen,</b> your assistant in the accounting system. I can:<ul><li>record any operation you describe in your own words;</li><li>answer questions about the system and how to record entries;</li><li>review the entries and find mistakes;</li><li>open any entry so you can change its amount, date or description.</li></ul>Type a question or an operation below.`);
  const MZ_SUGG = () => [
    L2('كيف يشتغل البرنامج؟', 'How does the program work?'),
    L2('ابي اشتري سيارة بقيمة 50 الف عليها خصم 5% اذا سددتها خلال 10 ايام وتصير خرده بعد 10 سنين بقيمة 10 الاف', 'Buy a car for 50,000 on account, 5% off if paid within 10 days, salvage 10,000 after 10 years'),
    L2('وين ألقى ميزان المراجعة؟', 'Where is the trial balance?'),
    L2('راجع القيود', 'Review the entries'),
    L2('ما رصيد النقدية؟', 'What is the cash balance?'),
    L2('عدّل آخر قيد', 'Edit the last entry'),
    L2('ما قيد بيع بضاعة على الحساب؟', 'What is the entry for a sale on account?'),
    L2('ما الفرق بين الخصم التجاري والخصم النقدي؟', 'Trade vs cash discount?'),
    L2('ما هي أنواع التسويات؟', 'What are the kinds of adjustments?'),
  ];
  function renderMazen() {
    const box = $('mazen'), fab = $('mazenFab');
    if (!box || !fab) return;
    document.body.classList.toggle('mz-open', mzIsOpen());
    fab.innerHTML = `<span class="mz-av">${L2('م', 'M')}</span><span>${L2('اسأل مازن', 'Ask Mazen')}</span>`;
    box.innerHTML = `<div class="mz-head"><div class="mz-av">${L2('م', 'M')}</div><div class="mz-title"><b>${L2('مازن', 'Mazen')}</b><small id="mzStatus">${esc(mzStatus())}</small></div>
        <button type="button" class="icon-btn" data-mz="clear" title="${L2('محادثة جديدة', 'New chat')}" aria-label="${L2('محادثة جديدة', 'New chat')}">${icon('plus')}</button>
        <button type="button" class="icon-btn" data-mz="close" title="${L2('إخفاء', 'Hide')}" aria-label="${L2('إخفاء', 'Hide')}">&times;</button></div>
      <div class="mz-msgs" id="mzMsgs"></div>
      <form class="mz-input" id="mzForm"><textarea id="mzText" rows="2" placeholder="${L2('اسأل مازن، أو اكتب عملية لتسجيلها…', 'Ask Mazen, or write an operation to record…')}"></textarea>
        <button type="submit" class="btn btn-primary" id="mzSend" aria-label="${L2('إرسال', 'Send')}">${icon('send')}</button></form>`;
    mzPaint();
  }
  function mzPaint() {
    const box = $('mzMsgs'); if (!box) return;
    const msgs = mz.msgs.map(m => `<div class="mz-msg ${m.who}" data-mz-msg="${m.id}">${m.html}</div>`).join('');
    box.innerHTML = `<div class="mz-msg mz">${mzWelcome()}</div>` + msgs +
      (mz.msgs.length ? '' : `<div class="mz-sugg">${MZ_SUGG().map(s => `<button type="button" class="mz-chip" data-mz-sugg>${esc(s)}</button>`).join('')}</div>`) +
      (mz.busy && mz.ctl ? `<button type="button" class="mz-chip mz-stop" data-mz="stop">${L2('إيقاف', 'Stop')}</button>` : '');
    const send = $('mzSend'); if (send) send.disabled = mz.busy;
    mzScroll();
  }

  /* ----- what Mazen understands on his own ----- */
  /** Entry id for a reference (JE-0001 · INV-2026-0001 · EXP-0001). */
  function refToEntry(ref) {
    ref = String(ref || '').trim().toUpperCase();
    const j = S.state.journals.find(x => String(x.number).toUpperCase() === ref); if (j) return j.id;
    const i = S.state.invoices.find(x => String(x.number).toUpperCase() === ref); if (i) return i.id + ':i';
    const e = S.state.expenses.find(x => String(x.number).toUpperCase() === ref); if (e) return e.id + ':e';
    return null;
  }
  const entryBrief = e => ({ ref: e.ref, date: e.date, desc: descText(e.desc), kind: e.kind, lines: e.lines.map(l => `${l.acc} ${accLabel(l.acc)} ${+l.dr ? 'Dr ' + l.dr : 'Cr ' + l.cr}`) });
  function findEntries(q) {
    const nq = normAr(q).trim();
    return S.ledger().slice().reverse().filter(e => !nq || normAr([e.ref, e.date, descText(e.desc), ...e.lines.map(l => l.acc + ' ' + accLabel(l.acc) + ' ' + (l.dr || l.cr))].join(' ')).includes(nq));
  }
  /** The automatic checks plus a look at every entry (wrong account, drawings as expense, duplicates…). */
  function mzReview() {
    const out = [];
    const end = PER().end, asOf = U.today() > end ? end : U.today();
    S.audit(asOf).forEach(i => out.push({ sev: i.sev, ar: i.ar, en: i.en, link: i.link }));
    const assetW = ['سيار', 'اثاث', 'مبني', 'مباني', 'عماره', 'ارض', 'اراضي', 'الات', 'معدات', 'جهاز', 'اجهزه', 'كمبيوتر'];
    const seen = {};
    S.ledger().forEach(e => {
      if (e.source === 'void' || e.kind === 'closing') return;
      const d = normAr(descText(e.desc));
      const dr = e.lines.filter(l => +l.dr > 0), cr = e.lines.filter(l => +l.cr > 0);
      const typ = l => (S.account(l.acc) || {}).type;
      const add = (sev, ar, en) => out.push({ sev, ar: e.ref + ': ' + ar, en: e.ref + ': ' + en, ref: e.ref, eid: canEdit(e) ? e.id : null });
      if (dr.some(l => typ(l) === 'expense' && !['5001', ...S.DEPR_EXP_CODES].includes(l.acc)) && assetW.some(w => d.includes(w)) && !/صيان|اصلاح|ايجار|تامين|وقود|بنزين|استهلاك|اهلاك/.test(d))
        add('warning', 'البيان يذكر أصلاً ثابتاً لكن القيد جعله مصروفاً؛ شراء الأصل يُسجل في حساب الأصل (مثل السيارات أو الأثاث).', 'the description names a fixed asset but it was recorded as an expense.');
      if (dr.some(l => typ(l) === 'expense') && /مسحوبات|سحب المالك|شخصي|توزيعات/.test(d))
        add('error', 'المسحوبات والتوزيعات ليست مصروفاً؛ تُسجل في حساب التوزيعات (المسحوبات).', 'drawings / distributions are not an expense.');
      if (e.source === 'manual' && cr.some(l => typ(l) === 'revenue') && /مقدم/.test(d) && !e.lines.some(l => l.acc === '2401'))
        add('warning', 'إيراد مقبوض مقدماً سُجل إيراداً مكتسباً؛ الصحيح «إيراد مقدم» (التزام) يُكتسب مع مرور الوقت.', 'revenue received in advance was recorded as earned.');
      if (e.source === 'manual' && !e.opening && dr.some(l => l.acc === '3101'))
        add('warning', 'القيد يخفض رأس المال مباشرة؛ ما يسحبه المالك يُسجل في التوزيعات (المسحوبات).', 'the entry lowers capital directly; owner withdrawals go to distributions.');
      if (!e.auto && e.source !== 'receipt' && e.source !== 'payment') {
        const key = e.date + '|' + e.lines.map(l => l.acc + ':' + (+l.dr || 0) + ':' + (+l.cr || 0)).sort().join(',');
        if (seen[key]) add('warning', `يطابق القيد ${seen[key]} تماماً (التاريخ والحسابات والمبالغ) — هل هو مكرر؟`, `identical to ${seen[key]} — a duplicate?`); else seen[key] = e.ref;
      }
      if ((e.date < PER().start || e.date > PER().end) && !e.opening && !e.lines.some(l => l.acc === '3101')) add('info', `تاريخه ${e.date} خارج الفترة المحاسبية (${PER().start} – ${PER().end}).`, `dated ${e.date}, outside the accounting period (${PER().start} – ${PER().end}).`);
    });
    return out;
  }
  function mzReviewReply() {
    const items = mzReview(), n = S.ledger().length;
    const errs = items.filter(i => i.sev === 'error').length, warns = items.filter(i => i.sev === 'warning').length;
    const head = items.length
      ? L2(`راجعتُ القيود (عددها ${n}): الأخطاء <b>${errs}</b> · التنبيهات <b>${warns}</b> · الملاحظات <b>${items.length - errs - warns}</b>.`, `I checked ${n} entries: <b>${errs}</b> errors, <b>${warns}</b> warnings, <b>${items.length - errs - warns}</b> notes.`)
      : L2(`✓ راجعتُ القيود (عددها ${n}) ولم أجد أخطاء: القيود متوازنة، والأرصدة في طبيعتها، ولا شيء مكرر أو في غير حسابه.`, `✓ I checked ${n} entries and found no mistakes.`);
    const list = items.slice(0, 12).map(i => `<li class="${i.sev}">${esc(lang === 'ar' ? i.ar : i.en)}${i.eid ? ' ' + mzBtn(L2('تعديل', 'Edit'), () => editEntry(i.eid)) : ''}${!i.eid && i.link ? ' ' + mzBtn(L2('اذهب', 'Go'), () => { location.hash = i.link; }) : ''}</li>`).join('');
    const more = items.length > 12 ? `<p class="muted">${L2('وغيرها ' + (items.length - 12) + '… افتح «التسويات والإقفال» لرؤية الفحص كاملاً.', (items.length - 12) + ' more…')}</p>` : '';
    const deep = sampler ? mzBtn(L2('مراجعة أعمق بالذكاء الاصطناعي', 'Deeper AI review'), () => { location.hash = '#period'; setTimeout(aiReview, 60); }) : '';
    return head + (list ? `<ul class="mz-list">${list}</ul>` : '') + more + deep;
  }
  /** Figures straight from the books. */
  function mzFigures(n) {
    const has = (...ws) => ws.some(w => n.includes(w));
    const E = S.ledger(), m = S.sums(E, null, null), r = range(period), ist = S.incomeStatement(E, r.from, r.to);
    const line = (label, v) => `${esc(label)}: <b class="num" dir="ltr">${fmt(v)}</b> ${cur()}`;
    const out = [];
    // a customer / supplier by name
    const c = S.state.contacts.slice().sort((a, b) => tx(b.name).length - tx(a.name).length).find(x => n.includes(normAr(tx(x.name))));
    if (c) {
      out.push(line(c.kind === 'customer' ? L2('المستحق على ' + tx(c.name), tx(c.name) + ' owes') : L2('المستحق لـ ' + tx(c.name), 'Owed to ' + tx(c.name)), S.contactBalance(c.id, c.kind)));
      const adv = S.contactBalance(c.id, c.kind, 'advance'); if (adv) out.push(line(L2('دفعات مقدمة', 'Advances'), adv));
      return out.join('<br>') + '<br>' + mzBtn(L2('كشف الحساب', 'Statement'), () => statementModal(c.id, c.kind));
    }
    if (has('نقد', 'الصندوق', 'كاش', 'الخزين', 'السيوله')) out.push(line(L2('رصيد النقدية اليوم', 'Cash today'), S.CASH_CODES.reduce((s, k) => s + S.balOf(k, m), 0)));
    if (has('راس المال', 'راسمال')) out.push(line(accLabel('3101'), S.balOf('3101', m)));
    if (has('توزيعات', 'مسحوبات')) out.push(line(accLabel('3301'), S.balOf('3301', m)));
    if (has('ربح', 'خساره', 'صافي الدخل', 'النتيجه')) out.push(line(ist.net >= 0 ? L2('صافي الربح', 'Net profit') : L2('صافي الخسارة', 'Net loss'), ist.net) + ` <span class="muted">(${esc(periodText(r))})</span>`);
    if (has('ايراد', 'الايرادات', 'المبيعات')) out.push(line(L2('إجمالي الإيرادات', 'Total revenue'), ist.totalRev) + ` <span class="muted">(${esc(periodText(r))})</span>`);
    if (has('مصروف', 'المصروفات', 'مصاريف')) out.push(line(L2('إجمالي المصروفات', 'Total expenses'), ist.totalExp) + ` <span class="muted">(${esc(periodText(r))})</span>`);
    if (has('مخزون', 'البضاعه')) out.push(line(accLabel('1150'), S.balOf('1150', m)));
    if (has('العملاء', 'المدينين', 'المدينون')) out.push(line(accLabel('1201'), S.balOf('1201', m)));
    if (has('الموردين', 'الدائنين', 'الدائنون')) out.push(line(accLabel('2101'), S.balOf('2101', m)));
    if (has('متوازن', 'الميزانيه', 'المركز المالي', 'المعادله')) {
      const bs = S.balanceSheet(E, U.today(), null);
      out.push((bs.ok ? L2('✓ متوازنة', '✓ Balanced') : L2('✗ غير متوازنة', '✗ Not balanced')) + L2(` (بتاريخ اليوم ${U.today()}): الأصول ${fmt(bs.totA)} = الالتزامات ${fmt(bs.totL)} + حقوق الملكية ${fmt(bs.totE)}`, ` (today ${U.today()}): assets ${fmt(bs.totA)} = liabilities ${fmt(bs.totL)} + equity ${fmt(bs.totE)}`));
    }
    if (!out.length) {
      // any account named in the question
      const a = S.state.accounts.slice().sort((x, y) => (y.ar || '').length - (x.ar || '').length).find(x => { const k = normAr(x.ar).replace(/^ال/, '').replace(/\s*\(.*\)$/, ''); return k.length > 3 && n.includes(k); });
      if (a) out.push(line(accName(a.code), S.balance(a, m)) + ' ' + mzBtn(L2('دفتر الأستاذ', 'Ledger'), () => { ui.ledgerAcc = a.code; ui.repTab = 'ledger'; location.hash = '#reports/ledger'; }));
    }
    return out.length ? out.join('<br>') : null;
  }
  /** The help Mazen knows by heart: [keywords, answer, button]. */
  const MZ_KB = () => [
    [['مازن', 'من انت', 'وش تسوي', 'ماذا تستطيع', 'ايش تقدر'], mzWelcome(), null],
    [['شراء', 'اشتري', 'مشتريات', 'اسجل مصروف', 'مصروف'], L2('من «شراء / مصروف»: اختر النوع (مصروف، بضاعة، أصل ثابت، مهمات، مصروف مقدم) ثم المورد والتاريخ والمبلغ والشحن إن وُجد، ثم طريقة السداد (نقداً، على الحساب، جزء نقداً، بكمبيالة). يظهر القيد تلقائياً قبل «تسجيل». مثال: شراء بضاعة على الحساب ← من حـ/ المخزون إلى حـ/ الدائنون. أو اكتب لي العملية وأجهزها لك.', 'Use "Purchase / expense": pick the type, supplier, date, amount and shipping, then how it is paid. The entry shows before you record it.'), [L2('افتح شراء / مصروف', 'Open purchase / expense'), () => purchaseForm()]],
    [['بيع', 'مبيعات', 'ايراد', 'خدمه', 'فاتوره'], L2('من «بيع / إيراد»: اختر «تقديم خدمة / إيراد» أو «بيع بضاعة»، ثم العميل والتاريخ والمبلغ (ولبيع البضاعة: تكلفتها)، ثم طريقة التحصيل. بيع البضاعة يسجل قيدين: البيع، وتكلفة البضاعة المباعة من المخزون.', 'Use "Sale / revenue": pick service or merchandise, then customer, date, amount (and cost for goods), then how it is collected.'), [L2('افتح بيع / إيراد', 'Open sale / revenue'), () => saleForm()]],
    [['تحصيل من عميل', 'حصل من العميل', 'تحصيل العملاء', 'سدد العميل'], L2('من «تحصيل من عميل»: اختر العميل فتظهر فواتيره المفتوحة الأقدم أولاً، حدد المبلغ لكل منها. الخصم المسموح به يُحسب تلقائياً إن كان التحصيل داخل مهلة الخصم.', 'Use "Collect from customer": pick the customer, their open invoices appear; the discount applies automatically within its period.'), [L2('افتح تحصيل من عميل', 'Open collection'), () => settleForm('customer')]],
    [['سداد لمورد', 'سداد المورد', 'ادفع للمورد', 'دفع للمورد'], L2('من «سداد لمورد»: اختر المورد فتظهر مستنداته المفتوحة، حدد المبلغ. الخصم المكتسب يُحسب تلقائياً داخل مهلته ويخفض تكلفة المشتريات.', 'Use "Pay a supplier": pick the supplier and the amounts; the discount earned applies automatically.'), [L2('افتح سداد لمورد', 'Open payment'), () => settleForm('supplier')]],
    [['خصم نقدي', 'شرط الخصم', 'شروط الخصم', 'خلال 10', 'مهله الخصم', 'خصم مسموح', 'خصم مكتسب', 'سداد مبكر'], L2('في البيع أو الشراء اختر «على الحساب» فيظهر «شرط الخصم النقدي»: النسبة (مثلاً 2%) وعدد أيام المهلة (مثلاً 10) ومدة السداد. عند التحصيل أو السداد داخل المهلة يُحسب الخصم تلقائياً: للعميل «خصم مسموح به»، ومن المورد «خصم مكتسب».', 'Choose "On account" in the sale or purchase and set the discount % and days; it is applied automatically when settled within the period.'), null],
    [['خصم تجاري', 'الخصم التجاري', 'الفرق بين الخصم'], L2('الخصم التجاري تخفيض في سعر القائمة عند البيع أو الشراء ولا يُسجل في الدفاتر: سجّل المبلغ بعد الخصم. أما الخصم النقدي فهو مقابل السداد المبكر ويُسجل عند التحصيل أو السداد (خصم مسموح به / مكتسب).', 'A trade discount is a cut in the list price and is not recorded (record the net amount). A cash discount is for paying early and is recorded on settlement.'), null],
    [['مردودات', 'مسموحات', 'ارجاع', 'مرتجع', 'رد بضاعه'], L2('من «مردودات ومسموحات»: اختر المشتريات (إلى المورد) أو المبيعات (من العميل)، واكتب المردودات (بضاعة أُرجعت) والمسموحات (تخفيض في السعر)، ثم التسوية: تخفيض الرصيد أو نقداً. المشتريات: من حـ/ الدائنون إلى حـ/ المخزون. المبيعات: من حـ/ مردودات ومسموحات المبيعات إلى حـ/ العملاء، والمردود يعود للمخزون بتكلفته.', 'Use "Returns & allowances": choose purchases or sales, the returns and allowances, and whether the balance is reduced or cash refunded.'), [L2('افتح مردودات ومسموحات', 'Open returns & allowances'), () => returnForm()]],
    [['مستحق', 'المستحقات', 'ايراد مستحق', 'مصروف مستحق', 'رواتب مستحقه'], L2('الإيراد أو المصروف المستحق يُسجل في نهاية الفترة من «التسويات والإقفال». وعند تحصيله أو سداده لاحقاً استخدم «تحصيل المستحقات»: تحصيل إيراد مستحق (من حـ/ النقدية إلى حـ/ إيرادات مستحقة) أو سداد مصروف مستحق (من حـ/ المصروفات المستحقة إلى حـ/ النقدية).', 'Accruals are recorded at period end; collect or pay them later with "Collect accruals".'), [L2('افتح تحصيل المستحقات', 'Open accruals'), () => accrualForm()]],
    [['توزيعات', 'مسحوبات', 'سحب المالك'], L2('من «التوزيعات»: اكتب المبلغ والتاريخ. القيد: من حـ/ التوزيعات (المسحوبات) إلى حـ/ النقدية. التوزيعات تنقص حقوق الملكية وليست مصروفاً، وتُقفل في رأس المال مباشرة (أو في الأرباح المبقاة حسب طريقة الإقفال).', 'Use "Distributions": Dr distributions, Cr cash. They reduce equity and are not an expense.'), [L2('افتح التوزيعات', 'Open distributions'), () => distributionForm()]],
    [['راس المال', 'راسمال', 'زياده راس'], L2('رأس المال يُسجل عند بدء الشركة تلقائياً: من حـ/ النقدية إلى حـ/ رأس المال. ولزيادته لاحقاً: «النقدية ورأس المال» ← «زيادة رأس المال».', 'Capital is recorded when the company starts (Dr cash, Cr capital). To add more: Cash & capital → Add capital.'), [L2('زيادة رأس المال', 'Add capital'), () => capitalForm()]],
    [['قرض', 'اقتراض'], L2('من «عمليات أخرى» ← «الحصول على قرض»: المبلغ ونوعه ونسبة الفائدة. الفائدة تُستحق تلقائياً في التسويات، وعند السداد استخدم «سداد قرض مع فوائده».', 'Other operations → Borrow a loan; interest accrues automatically.'), [L2('الحصول على قرض', 'Borrow a loan'), loanForm]],
    [['اهلاك', 'الاهلاك', 'اصل ثابت', 'الاصول الثابته', 'بيع اصل', 'سجل الاصول'], L2('عند شراء أصل ثابت اكتب عمره الإنتاجي وقيمة الخردة، فيُحسب الإهلاك تلقائياً (القسط الثابت) ويظهر في «التسويات التلقائية». لبيع الأصل: «الأصول والالتزامات» ← «بيع»، ويُحسب الربح أو الخسارة تلقائياً.', 'Enter the useful life and salvage when buying an asset; depreciation is automatic. Sell it from Assets & liabilities.'), null],
    [['مقدم', 'مصروف مقدم', 'ايراد مقدم', 'مدفوع مقدما'], L2('المصروف المدفوع مقدماً: «شراء / مصروف» ← «مصروف مدفوع مقدماً (بمهلة)» مع عدد الأشهر، فيُستهلك شهرياً تلقائياً. الإيراد المقبوض مقدماً: «بيع / إيراد» ← «مدة قادمة» مع عدد الأشهر، فيُكتسب شهرياً.', 'Prepaid expenses and revenue received in advance are spread month by month automatically once you give the months.'), null],
    [['تقسيط', 'اقساط', 'بالتقسيط', 'القسط القادم'], L2('في «بيع / إيراد» أو «شراء / مصروف» اختر «بالتقسيط»: الدفعة المقدمة (اختيارية)، عدد الأقساط، كل كم شهر، وتاريخ أول قسط. الباقي يُسجل على حساب العميل أو المورد ويُقسم بالتساوي؛ كل قسط يظهر في موعده في «الأصول والالتزامات» ← «ما يستحق»، وعند التحصيل أو السداد يُقترح مبلغ القسط التالي. أو اكتب لي مثلاً: «اشترينا سيارة بـ 60 ألف بالتقسيط على 12 قسط شهري ودفعة أولى 12 ألف من معرض الجزيرة».', 'Choose "In instalments" in a sale or purchase: down payment, number of instalments, every how many months, first date.'), [L2('افتح شراء / مصروف', 'Open purchase / expense'), () => purchaseForm()]],
    [['كمبياله', 'اوراق قبض', 'اوراق دفع'], L2('اختر «بكمبيالة» في طريقة السداد، وحدد تاريخ الاستحقاق ونسبة الفائدة إن وُجدت؛ تُسجل في أوراق القبض أو أوراق الدفع، وتُستحق فائدتها تلقائياً.', 'Choose "By note" with its due date and rate; it goes to notes receivable / payable.'), null],
    [['تسويه', 'التسويات', 'نهايه الفتره', 'جرد'], L2('من «التسويات والإقفال»: التسويات التلقائية (إهلاك، مقدمات، فوائد) تظهر جاهزة حتى التاريخ الذي تختاره، مع نماذج التسويات اليدوية (مصروف مستحق، إيراد مستحق، مهمات مستخدمة…).', 'Adjustments & Closing lists the automatic adjustments and manual adjusting entries.'), [L2('افتح التسويات', 'Open adjustments'), () => { location.hash = '#period'; }]],
    [['مدين', 'دائن', 'الطرف المدين', 'قواعد القيد', 'من حـ', 'الي حـ'], L2('قاعدة القيد: الأصول والمصروفات (والمسحوبات) تزيد بالمدين وتنقص بالدائن؛ الالتزامات وحقوق الملكية والإيرادات تزيد بالدائن وتنقص بالمدين. في القيد: «من حـ/» هو المدين و«إلى حـ/» هو الدائن، ومجموع المدين = مجموع الدائن دائماً. «دليل الحسابات» يبين طبيعة كل حساب.', 'Assets, expenses and drawings increase with a debit; liabilities, equity and revenue with a credit. Dr = Cr always.'), [L2('افتح دليل الحسابات', 'Open chart'), () => { location.hash = '#accounts'; }]],
    [['اساس الاستحقاق', 'الاستحقاق', 'مبدا المقابله'], L2('أساس الاستحقاق: الإيراد يُسجل عند اكتسابه والمصروف عند حدوثه، لا عند قبض أو دفع النقدية؛ لذلك نحتاج التسويات في نهاية الفترة (مستحقات، مقدمات، إهلاك…) حتى تقابل مصروفات الفترة إيراداتها.', 'Accrual basis: revenue when earned, expenses when incurred; hence the period-end adjustments.'), null],
    [['الجرد المستمر', 'تكلفه البضاعه المباعه', 'المخزون'], L2('النظام يعمل بالجرد المستمر: الشراء يُسجل في حـ/ المخزون، وعند كل بيع قيدان: البيع (من حـ/ النقدية أو العملاء إلى حـ/ المبيعات) والتكلفة (من حـ/ تكلفة البضاعة المباعة إلى حـ/ المخزون). تكلفة كل بيع تقدر تحسبها من «المخزون وتكلفته».', 'Perpetual inventory: purchases go to Inventory; each sale also moves its cost from Inventory to cost of goods sold.'), [L2('افتح المخزون وتكلفته', 'Open inventory'), () => { location.hash = '#inventory'; }]],
    [['قسط ثابت', 'طريقه الاهلاك', 'حساب الاهلاك', 'الخرده', 'العمر الانتاجي'], L2('الإهلاك بالقسط الثابت: (التكلفة − الخردة) ÷ العمر الإنتاجي = الإهلاك السنوي، ويُوزع على الأشهر. عند شراء أصل اكتب عمره وخردته فيُحسب تلقائياً في «التسويات والإقفال» على حساب مصروف إهلاك نوع الأصل.', 'Straight-line: (cost − salvage) ÷ life per year; automatic once you give the life and salvage.'), null],
    [['زر ؟', 'علامه الاستفهام', 'شرح القسم'], L2('زر «؟» بجانب عناوين الأقسام (لوحة التحكم، التقارير، التسويات، الإقفال، المعادلة، المخزون) يفتح شرحاً قصيراً للقسم وطريقة استخدامه.', 'The "?" next to section titles explains the section.'), null],
    [['قائمه', 'القوائم', 'تقرير', 'التقارير', 'ميزان المراجعه', 'ورقه العمل', 'دفتر الاستاذ'], L2('«التقارير المالية» فيها: قائمة الدخل، المركز المالي، التغير في حقوق الملكية، التدفقات النقدية، ميزان المراجعة، ورقة العمل، دفتر الأستاذ — وكل قائمة تذكر هل هي متوازنة.', 'Financial reports: income, position, equity, cash flows, trial balance, worksheet, ledger — each says whether it balances.'), [L2('افتح التقارير', 'Open reports'), () => { location.hash = '#reports'; }]],
    [['طباعه', 'اطبع', 'pdf', 'اكسل', 'excel', 'تصدير'], L2('في «التقارير المالية» اضغط «طباعة التقرير / PDF / Excel»، واختر التقرير الحالي أو القوائم المالية كلها، والصيغة PDF أو Excel.', 'In Financial reports press "Print report / PDF / Excel" and choose the report and the format.'), [L2('افتح التقارير', 'Open reports'), () => { location.hash = '#reports'; }]],
    [['تعديل', 'عدل', 'اغير', 'تغيير المبلغ'], L2('كل قيد له زر «تعديل» في قيود اليومية والفواتير والمشتريات و«العمليات»: غيّر المبلغ أو التاريخ أو البيان أو الحسابات ثم «حفظ التعديل». أو اكتب لي مثلاً: «عدّل القيد JE-0003 المبلغ 5000».', 'Every entry has an Edit button; or tell me e.g. "edit JE-0003 amount 5000".'), null],
    [['الغاء', 'حذف', 'عكس'], L2('القيود لا تُحذف: المستند يُلغى بقيد عكسي («إلغاء» في الفواتير والمشتريات)، والقيد اليدوي يُعكس بزر «عكس». أو عدّله بزر «تعديل».', 'Entries are not deleted: cancel with a reversing entry, or edit them.'), null],
    [['العمليات', 'سجل العمليات'], L2('صفحة «العمليات» في القائمة تسجل كل عملية تمت: وقت تسجيلها وتاريخها ومبلغها، والتعديلات والإلغاءات، مع زر «تعديل».', 'The Operations page logs everything recorded, edited or cancelled.'), [L2('افتح العمليات', 'Open operations'), () => { location.hash = '#operations'; }]],
    [['الفتره المحاسبيه', 'بدايه الفتره', 'نهايه الفتره', 'تغيير الفتره'], L2(`الفترة المحاسبية الآن من ${PER().start} إلى ${PER().end}. تغييرها من «الإعدادات» ← «الفترة المحاسبية» (12 شهراً كحد أقصى)، والأرباع وكل التقارير تتبعها.`, `The accounting period is ${PER().start} to ${PER().end}. Change it in Settings → Accounting period (at most 12 months); quarters and reports follow it.`), [L2('افتح الإعدادات', 'Open settings'), () => { location.hash = '#options'; }]],
    [['الفتره', 'الربع', 'فترات'], L2(`اختر الفترة من أعلى الصفحة: الربع الأول إلى الرابع من الفترة المحاسبية (${PER().start} – ${PER().end})، أو جميع الفترات.`, 'Pick the period at the top: Q1–Q4 of the accounting period, or all periods.'), null],
    [['ملخص الدخل', 'طريقه الاقفال', 'قيود الاقفال', 'الاقفال', 'اقفل'], L2('قيود الإقفال من «التسويات والإقفال». الطريقة الافتراضية للمنشأة الفردية: (1) إقفال الإيرادات في ملخص الدخل، (2) إقفال المصروفات في ملخص الدخل، (3) إقفال ملخص الدخل في رأس المال (الربح يزيده والخسارة تنقصه)، (4) إقفال المسحوبات في رأس المال مباشرة. ويمكن اختيار الإقفال في الأرباح المبقاة. تظهر معاينة ميزان المراجعة بعد الإقفال قبل الترحيل.', 'Closing entries are on Adjustments & Closing. The default (sole proprietorship): close revenues and expenses to Income Summary, Income Summary to Capital, and drawings straight to Capital. Retained earnings can be chosen instead. A post-closing trial balance preview shows before posting.'), [L2('افتح التسويات والإقفال', 'Open adjustments & closing'), () => { location.hash = '#period'; }]],
    [['المعادله المحاسبيه', 'تحليل العمليات', 'معادله الميزانيه'], L2('صفحة «المعادلة المحاسبية»: الأصول = الالتزامات + حقوق الملكية. «تمرين مستقل» تكتب فيه أثر كل عملية على كل بند ويتحقق من التوازن، و«أثر القيود» يبني الجدول من قيودك.', 'The "Accounting equation" page: a standalone transaction analysis you fill in, and the same table built from your entries.'), [L2('افتح المعادلة المحاسبية', 'Open the equation'), () => { location.hash = '#equation'; }]],
    [['تكلفه المخزون', 'بطاقه المخزون', 'الوارد اولا', 'الوارد اخيرا', 'المتوسط المرجح', 'fifo', 'lifo', 'الاقل من التكلفه', 'التكلفه او السوق'], L2('صفحة «المخزون وتكلفته»: بطاقة مخزون بالجرد المستمر بثلاث طرق (FIFO، المتوسط المرجح المتحرك، LIFO) مع المقارنة بينها، وجدول «الأقل من التكلفة أو السوق» مع قيد التخفيض.', 'The "Inventory costing" page: a perpetual inventory card with FIFO, moving average and LIFO, a comparison, and lower of cost or market with its write-down entry.'), [L2('افتح المخزون وتكلفته', 'Open inventory costing'), () => { location.hash = '#inventory'; }]],
    [['شركه تجريبيه', 'بيانات تجريبيه', 'شركه مثال'], L2('من صفحة الشركات أو الإعدادات: «شركة خدمات تجريبية» أو «شركة تجارية تجريبية». كل منهما تُنشأ شركة جديدة منفصلة ولا تمس بياناتك.', 'From the Companies page or Settings: a sample service or merchandising company, created separately from your data.'), null],
    [['شركه جديده', 'الشركات', 'شركه اخري'], L2('من «الشركات» أسفل القائمة: «ابدأ شركة جديدة» باسمها ورأس مالها، وتبدأ من 1 يناير، ولكل شركة بياناتها.', 'Companies (bottom of the menu): start a new company with its name and capital.'), null],
    [['نسخه احتياطيه', 'استيراد', 'حفظ البيانات'], L2('من «الإعدادات»: تصدير نسخة احتياطية أو استيرادها.', 'Settings: export or import a backup.'), null],
    [['قيد يدوي', 'قيد يومية'], L2('من «قيود اليومية» ← «قيد يدوي»: اكتب الحساب بالرقم أو الاسم، والطرف الآخر يُكمَّل تلقائياً ليتوازن القيد.', 'Journal → Manual entry; the other side balances itself.'), [L2('قيد يدوي', 'Manual entry'), () => journalForm()]],
    [['دليل الحسابات', 'حساب جديد'], L2('«دليل الحسابات» أسفل القائمة تحت «المساعدة»: الحسابات وأرصدتها، وإضافة حساب جديد.', 'Chart of accounts is at the bottom of the menu, under Help.'), [L2('افتح دليل الحسابات', 'Open chart'), () => { location.hash = '#accounts'; }]],
    [['اول المده', 'ارصده افتتاحيه'], L2('من «عمليات أخرى» ← «أرصدة أول المدة»: اكتب أرصدة الأصول والالتزامات وحقوق الملكية، والعملاء والموردين بأسمائهم.', 'Other operations → Opening balances.'), [L2('أرصدة أول المدة', 'Opening balances'), () => openingForm()]],
    [['اضيف عميل', 'اضافه عميل', 'اضيف مورد', 'اضافه مورد', 'عميل جديد', 'مورد جديد'], L2('من «العملاء والموردون» ← «+ جهة جديدة». وإذا كتبت لي عملية باسم جهة غير موجودة أضفتها تلقائياً.', 'Customers & suppliers → New. I also add new names automatically from your sentences.'), null],
  ];
  /** Where everything is: [keywords, place, what it holds, hash or action]. */
  const PLACES = () => [
    [['لوحه التحكم', 'الرئيسيه', 'الداشبورد', 'الواجهه', 'الصفحه الرئيسيه'], L2('لوحة التحكم (أول القائمة)', 'Dashboard (top of the menu)'), L2('الإيرادات والمصروفات وصافي الربح والنقدية، أزرار العمليات السريعة، ما يحتاج انتباهك، حالة التوازن، خطوات الدورة المحاسبية، والرسم البياني.', 'Key figures, quick buttons, what needs attention, balance status, the cycle checklist and the chart.'), '#dashboard'],
    [['حاله التوازن', 'خطوات الدوره', 'الدوره المحاسبيه', 'قائمه التحقق'], L2('لوحة التحكم ← «حالة التوازن» و«خطوات الدورة المحاسبية»', 'Dashboard → Balance status / Accounting cycle steps'), L2('أربعة فحوص (ميزان المراجعة قبل التسويات وبعدها، المعادلة، ميزان ما بعد الإقفال) وثماني خطوات للدورة مع ✓ لما اكتمل.', 'Four balance checks and the eight cycle steps.'), '#dashboard'],
    [['سجل العمليات', 'العمليات', 'كل عمليه', 'تاريخ العمليات'], L2('«العمليات» في القائمة (تحت لوحة التحكم)', 'Operations (in the menu)'), L2('كل عملية سُجلت أو عُدلت أو أُلغيت: وقتها وتاريخها ومبلغها، مع زر «تعديل» وتصفية حسب النوع.', 'Everything recorded, edited or cancelled, with Edit buttons.'), '#operations'],
    [['الاصول والالتزامات', 'سجل الاصول', 'بيع اصل', 'القروض', 'الكمبيالات', 'النسب الماليه', 'المستحق'], L2('«الأصول والالتزامات»', 'Assets & liabilities'), L2('تركيب الأصول والالتزامات والنسب، سجل الأصول الثابتة (مع زر بيع الأصل)، ما يستحق قريباً، الكمبيالات والقروض (مع سداد القرض)، ومهل المصروفات والإيرادات المقدمة.', 'Composition and ratios, the asset register (sell an asset), what is due, notes and loans, prepaid / unearned schedules.'), '#position'],
    [['المعادله', 'تحليل العمليات', 'التمرين'], L2('«المعادلة المحاسبية» (تحت الرئيسية)', 'Accounting equation (under Overview)'), L2('تمرين مستقل لتحليل العمليات على المعادلة، وتبويب «أثر القيود» من دفاترك، مع زر طباعة / PDF.', 'A standalone analysis exercise and the effect of your entries.'), '#equation'],
    [['الفواتير', 'المبيعات', 'فاتوره'], L2('«الفواتير» (التسجيل اليومي)', 'Invoices (Daily recording)'), L2('كل المبيعات والإيرادات وحالتها (محصلة، جزئياً، متأخرة) مع التحصيل والتعديل والإلغاء.', 'All sales and revenue with their status, collection, edit and cancel.'), '#invoices'],
    [['المشتريات', 'المصروفات'], L2('«المشتريات والمصروفات»', 'Purchases & expenses'), L2('كل المشتريات والمصروفات وحالتها، والمصروفات حسب البند، مع السداد والتعديل والإلغاء.', 'All purchases and expenses, by category, with payment, edit and cancel.'), '#expenses'],
    [['قيود اليوميه', 'دفتر اليوميه', 'اليوميه', 'قيد يدوي'], L2('«قيود اليومية»', 'Journal entries'), L2('كل القيود (يومية، تسوية، إقفال)، زر «قيد يدوي»، «عملية جديدة»، والتعديل والعكس، وطباعة / PDF.', 'All entries, manual entry, new operation, edit / reverse, print.'), '#journal'],
    [['العملاء', 'الموردين', 'الموردون', 'كشف حساب'], L2('«العملاء والموردون»', 'Customers & suppliers'), L2('أرصدة كل عميل ومورد من الدفاتر، الدفعات المقدمة، «كشف حساب»، وتحصيل أو سداد مباشرة.', 'Balances, advances, statements of account, collect / pay.'), '#contacts'],
    [['النقديه وراس المال', 'حركه النقديه', 'زياده راس المال', 'التوزيعات'], L2('«النقدية ورأس المال»', 'Cash & capital'), L2('رأس المال والنقدية والتوزيعات، وحركة النقدية، وزرّا «زيادة رأس المال» و«توزيعات».', 'Capital, cash, distributions and cash movements.'), '#banks'],
    [['المخزون', 'بطاقه المخزون', 'الوارد اولا', 'المتوسط المرجح', 'الاقل من التكلفه'], L2('«المخزون وتكلفته» (آخر التسجيل اليومي)', 'Inventory costing'), L2('بطاقة المخزون بطرق FIFO والمتوسط وLIFO، المقارنة بينها، والأقل من التكلفة أو السوق مع قيد التخفيض.', 'Inventory card (FIFO, average, LIFO), comparison, lower of cost or market.'), '#inventory'],
    [['التسويات', 'الاقفال', 'قيود الاقفال', 'فحص الاخطاء', 'ملخص الدخل', 'ميزان ما بعد الاقفال'], L2('«التسويات والإقفال» (نهاية الفترة)', 'Adjustments & closing'), L2('التسويات التلقائية واليدوية (مع شرح كل تسوية)، قيود الإقفال وطريقتها، الحسابات المؤقتة والدائمة، معاينة ميزان المراجعة بعد الإقفال، وفحص الأخطاء.', 'Automatic and manual adjustments, closing entries and method, temporary / permanent accounts, post-closing preview, error check.'), '#period'],
    [['التقارير', 'القوائم الماليه', 'قائمه الدخل', 'المركز المالي', 'الميزانيه العموميه', 'التدفقات النقديه', 'ميزان المراجعه', 'ورقه العمل', 'دفتر الاستاذ', 'حساب t', 'حقوق الملكيه'], L2('«التقارير المالية»', 'Financial reports'), L2('قائمة الدخل، المركز المالي، التغير في حقوق الملكية، التدفقات النقدية، ميزان المراجعة (قبل/بعد التسويات/بعد الإقفال)، ورقة العمل، دفتر الأستاذ (جدول أو حساب T)، مع طباعة / PDF / Excel.', 'All statements, trial balance, worksheet, ledger (table or T-account), with print / PDF / Excel.'), '#reports'],
    [['الشركات', 'شركه جديده', 'تغيير الشركه', 'حذف شركه', 'شركه تجريبيه'], L2('«الشركات» أسفل القائمة', 'Companies (bottom of the menu)'), L2('فتح شركة أو بدء شركة جديدة أو حذفها، وإنشاء شركة تجريبية.', 'Open, start or delete a company, or create a sample one.'), '#start'],
    [['الاعدادات', 'اسم الشركه', 'نسخه احتياطيه', 'استيراد', 'تصدير البيانات', 'طريقه الاقفال', 'الفتره المحاسبيه', 'الخصم المكتسب'], L2('«الإعدادات» أسفل القائمة', 'Settings (bottom of the menu)'), L2('اسم الشركة، معالجة الخصم المكتسب، طريقة الإقفال، الفترة المحاسبية، النسخ الاحتياطي، ومسح البيانات، والشركات التجريبية.', 'Company name, discount earned, closing method, accounting period, backups, samples.'), '#options'],
    [['دليل الحسابات', 'الحسابات', 'رقم الحساب', 'حساب جديد'], L2('«دليل الحسابات» أسفل القائمة (تحت المساعدة)', 'Chart of accounts (bottom of the menu)'), L2('كل الحسابات بأرقامها ونوعها وطبيعتها (مدين/دائن، مؤقت/دائم) وأرصدتها، وإضافة حساب.', 'Every account with its type, normal side and balance.'), '#accounts'],
    [['المساعده', 'دليل الاستخدام'], L2('«المساعدة» أسفل القائمة', 'Help (bottom of the menu)'), L2('ملخص طريقة الاستخدام.', 'A short guide.'), '#help'],
    [['البحث', 'ابحث', 'خانه البحث'], L2('خانة البحث أعلى الصفحة', 'The search box at the top'), L2('تبحث في الصفحة الحالية وفي كل النظام: الفواتير والقيود والعملاء والحسابات والعمليات.', 'Searches the page and the whole system.'), null],
    [['الربع', 'اختيار الفتره', 'تغيير الفتره'], L2('قائمة الفترة أعلى الصفحة', 'The period menu at the top'), L2('الأرباع الأربعة للفترة المحاسبية أو جميع الفترات؛ كل الصفحات والتقارير تتبعها.', 'The four quarters or all periods; everything follows it.'), null],
    [['اللغه', 'انجليزي', 'english'], L2('زر English أعلى الصفحة', 'The language button at the top'), L2('يبدّل بين العربية والإنجليزية.', 'Switches Arabic / English.'), null],
    [['طباعه', 'pdf', 'اكسل', 'excel', 'تصدير'], L2('زر «طباعة / PDF» في كل صفحة رئيسية، و«طباعة التقرير / PDF / Excel» في التقارير', 'The Print / PDF button on every main page, and in the reports'), L2('يصدّر جداول الصفحة PDF أو Excel.', 'Exports the page tables to PDF or Excel.'), null],
    [['عمليات اخري', 'عمليه جديده', 'قرض', 'دفعه مقدمه', 'ارصده اول المده'], L2('زر «+ عملية جديدة» أعلى الصفحة أو «عمليات أخرى» في لوحة التحكم', '"+ New operation" at the top, or Other operations'), L2('كل أنواع العمليات: قروض، دفعات مقدمة، أرصدة أول المدة، بيع أصل، تحويل، قيد يدوي…', 'Every kind of operation: loans, advances, opening balances, asset sale…'), () => opsChooser()],
  ];
  /** «Where is …?»: the place, what it holds, and a button that goes there. */
  function mzWhere(n) {
    const hits = PLACES().map(p => ({ p, s: p[0].reduce((a, k) => a + (n.includes(normAr(k)) ? k.length : 0), 0) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 2);
    if (!hits.length) return null;
    return hits.map(({ p }) => `<b>${p[1]}</b>: ${p[2]}` + (p[3] ? ' ' + mzBtn(L2('اذهب إليها', 'Go there'), typeof p[3] === 'function' ? p[3] : () => { location.hash = p[3]; }) : '')).join('<br><br>');
  }
  /** How the whole program works, step by step. */
  const mzOverview = () => L2(`<b>كيف يشتغل البرنامج:</b><ol class="mz-list">
      <li><b>الشركة:</b> من «الشركات» تبدأ شركة باسمها ورأس مالها (يُسجل تلقائياً: من حـ/ النقدية إلى حـ/ رأس المال)، ولكل شركة دفاترها.</li>
      <li><b>التسجيل اليومي:</b> أزرار لوحة التحكم (بيع، شراء، تحصيل، سداد، مردودات، مستحقات، توزيعات، عمليات أخرى). كل نموذج يبني القيد تلقائياً ويعرضه قبل «تسجيل». أو اكتب لي العملية بكلماتك وأرتبها لك.</li>
      <li><b>المتابعة:</b> «العمليات» تسجل كل شيء، و«العملاء والموردون» الأرصدة، و«الأصول والالتزامات» السجلات، وكل قيد له «تعديل».</li>
      <li><b>نهاية الفترة:</b> «التسويات والإقفال»: التسويات التلقائية واليدوية، ثم قيود الإقفال (ملخص الدخل ← رأس المال).</li>
      <li><b>التقارير:</b> «التقارير المالية»: القوائم كلها، وكل قائمة تقول هل هي متوازنة، مع PDF وExcel.</li>
      <li><b>أدوات:</b> «المعادلة المحاسبية» و«المخزون وتكلفته»، وزر «؟» بجانب العناوين يشرح كل قسم.</li></ol>
      اسألني «وين ألقى …؟» عن أي شيء، أو اكتب لي أي عملية.`,
    `<b>How the program works:</b><ol class="mz-list"><li>Start a company with its capital (recorded automatically).</li><li>Record daily operations with the dashboard buttons — each form builds the entry — or describe them to me.</li><li>Follow up in Operations, Customers & suppliers, Assets & liabilities; every entry can be edited.</li><li>At period end: adjustments, then closing entries.</li><li>Financial reports: every statement, with PDF / Excel.</li><li>Tools: the accounting equation and inventory costing; "?" explains each section.</li></ol>Ask me "where is …?" about anything, or describe an operation.`);
  /** The course itself (the professor's 8 decks of «مبادئ المحاسبة والتقارير»), in short answers with the slides' own examples. */
  const MZ_COURSE = () => {
    const go = (ar, en, hash) => [L2(ar, en), () => { location.hash = hash; }];
    return [
      [['هدف المحاسبه', 'ما هي المحاسبه', 'تعريف المحاسبه', 'ما المحاسبه', 'المحاسبه الماليه'], L2('<b>المحاسبة</b> نظام للمعلومات يقوم على تحديد وتسجيل المعاملات وتوصيل النتائج (المعلومات) للمستخدمين.<br><b>هدف المحاسبة المالية:</b> تقديم معلومات مفيدة للمستخدمين الخارجيين لمساعدتهم على اتخاذ القرارات، عن: المركز المالي (ما لنا وما علينا)، ونتيجة الأعمال (ربح أو خسارة)، والتدفقات النقدية، والتغيرات في حقوق الملكية — وتُوصَّل عن طريق القوائم المالية.', 'Accounting is an information system that identifies and records transactions and communicates the results to users. Financial accounting gives external users useful information for decisions, through the financial statements.'), null],
      [['مستخدمي المعلومات', 'المستخدمين', 'المستفيدين', 'داخليين', 'خارجيين'], L2('<b>المستخدمون الداخليون:</b> إدارة الشركة (المحاسبة الإدارية ومحاسبة التكاليف).<br><b>المستخدمون الخارجيون:</b> المستثمرون والعملاء والمقرضون والموردون والمحللون الماليون واتحادات العمال والجهات الحكومية (هيئة الزكاة والضريبة) والجهات الرقابية (السوق المالية، البنك المركزي) — وهؤلاء تخدمهم <b>المحاسبة المالية</b> التي يركز عليها المقرر.', 'Internal users: management. External users: investors, customers, lenders, suppliers, analysts, government and regulators — served by financial accounting.'), null],
      [['القوائم الماليه', 'انواع القوائم', 'القوائم الاربع', 'الميزانيه العموميه', 'قائمه المركز المالي', 'قائمه الدخل', 'قائمه التدفقات', 'التغير في حقوق'], L2('القوائم المالية أربع:<ol class="mz-list"><li><b>قائمة المركز المالي (الميزانية العمومية):</b> ما تملكه الشركة وما عليها في نهاية الفترة.</li><li><b>قائمة الدخل:</b> نتيجة الأعمال — الربح = الإيرادات > المصروفات، والخسارة = الإيرادات < المصروفات.</li><li><b>قائمة التدفقات النقدية:</b> النقدية الداخلة والخارجة.</li><li><b>قائمة التغير في حقوق الملكية:</b> التغيرات في رأس المال.</li></ol>', 'Four statements: financial position (balance sheet), income statement, cash flows, changes in equity.'), go('افتح التقارير المالية', 'Open reports', '#reports')],
      [['الخصائص النوعيه', 'خصائص المعلومات', 'الملاءمه', 'الملائمه', 'التمثيل الصادق', 'القيمه التنبؤيه', 'القيمه التاكيديه', 'الاهميه النسبيه', 'الخصائص الداعمه', 'منفعه القرار'], L2('<b>المعيار العام:</b> منفعة القرار.<br><b>الخصائص النوعية الأساسية:</b><br>• <b>الملاءمة</b>: القيمة التنبؤية، القيمة التأكيدية، الأهمية النسبية.<br>• <b>التمثيل الصادق</b>: الاكتمال، الحيادية، الخلو من الأخطاء.<br><b>الخصائص الداعمة:</b> القابلية للمقارنة، القابلية للتحقق، التوقيت المناسب (الوقتية)، القابلية للفهم.', 'Decision usefulness; fundamental: relevance (predictive, confirmatory, materiality) and faithful representation (complete, neutral, free from error); enhancing: comparability, verifiability, timeliness, understandability.'), null],
      [['الافتراضات', 'الفروض', 'فرض الاستمراريه', 'الوحده المحاسبيه', 'فرض الفتره', 'قيد التكلفه', 'القيود والافتراضات'], L2('<b>القيد</b> عند تقديم المعلومات: <b>التكلفة</b> (تجميع البيانات وتشغيلها والتحقق منها ونشرها).<br><b>الافتراضات:</b><br>• <b>أساس الاستحقاق</b>: تسجيل كل ما يخص السنة من إيرادات (حُصّلت أم لا) ومصروفات (سُددت أم لا).<br>• <b>الاستمرارية</b>: المنشأة مستمرة ولا نية للتصفية.<br>• <b>الوحدة المحاسبية</b>: المنشأة كيان مستقل عن أصحابها.<br>• <b>الفترة المحاسبية</b>: تقسيم حياة المنشأة إلى فترات دورية (عادة سنة).', 'Constraint: cost. Assumptions: accrual basis, going concern, entity, periodicity.'), null],
      [['الاصول المتداوله', 'الاصول غير المتداوله', 'تعريف الاصول', 'ما هي الاصول', 'انواع الاصول', 'اصول قصيره', 'اصول طويله'], L2('<b>الأصول:</b> موارد مملوكة للمنشأة أو تسيطر عليها ويُتوقع أن تحقق منافع اقتصادية مستقبلية.<br>• <b>متداولة</b> (تتحول لنقدية خلال سنة): النقدية، المخزون، العملاء (المدينون)، أوراق القبض، الأدوات والمهمات.<br>• <b>غير متداولة</b> (أكثر من سنة): الأصول الثابتة (مبانٍ، أراضٍ، آلات ومعدات، سيارات، أثاث، أجهزة)، الاستثمارات طويلة الأجل، الأصول غير الملموسة (السمعة، الشعار، الاسم التجاري).', 'Assets: current (cash, inventory, receivables, notes receivable, supplies) and non-current (fixed assets, long-term investments, intangibles).'), go('دليل الحسابات', 'Chart of accounts', '#accounts')],
      [['الالتزامات المتداوله', 'الالتزامات غير المتداوله', 'تعريف الالتزامات', 'ما هي الالتزامات', 'الخصوم'], L2('<b>الالتزامات:</b> تعهدات على المنشأة للغير مقابل سلع أو خدمات على الحساب أو قروض.<br>• <b>متداولة</b> (تُسدد خلال سنة): الدائنون (الموردون)، أوراق الدفع قصيرة الأجل، القروض قصيرة الأجل، المصروفات المستحقة، الإيرادات المقدمة.<br>• <b>غير متداولة</b> (بعد سنة): أوراق الدفع طويلة الأجل، القروض طويلة الأجل.', 'Liabilities: current (payables, short-term notes and loans, accruals, unearned revenue) and non-current (long-term notes and loans).'), null],
      [['حقوق الملكيه', 'تعريف حقوق', 'حق المالك', 'حقوق المالك'], L2('<b>حقوق الملكية:</b> حصة المالك المتبقية في الأصول بعد خصم الالتزامات، وتشمل رأس المال والأرباح والتوزيعات (المسحوبات).<br><b>رأس المال آخر السنة = رأس المال أول السنة + الأرباح − التوزيعات.</b><br>مثال الشريحة: استثمر أحمد 100,000 وحقق المشروع 50,000 ربحاً وسحب 20,000 ← حقوق الملكية آخر السنة = 130,000.', 'Equity = assets − liabilities: capital + profits − drawings.'), null],
      [['معادله الميزانيه', 'كم تبلغ حقوق', 'كم تبلغ الالتزامات', 'كم تبلغ الاصول', 'تغير في الالتزامات'], L2('<b>الأصول = الالتزامات + حقوق الملكية</b><br>حقوق الملكية = الأصول − الالتزامات · الالتزامات = الأصول − حقوق الملكية.<br>مثال: أصول 100,000 والتزامات 40,000 ← حقوق الملكية 60,000. ولو زادت الأصول 50,000 وحقوق الملكية 10,000 ← زادت الالتزامات 40,000. كل عملية تبقي المعادلة متوازنة.', 'Assets = liabilities + equity, and its rearrangements.'), go('افتح المعادلة المحاسبية', 'Open the equation', '#equation')],
      [['الاعتراف بالايراد', 'متي يسجل الايراد', 'تحقق الايراد', 'بكم يسجل الايراد', 'متي نسجل الايراد'], L2('يُسجل <b>الإيراد</b> عند تقديم الخدمة أو بيع البضاعة للعميل، لا عند التحصيل، وبقيمة الخدمة كاملة مهما كان المحصل.<br>مثال: خدمة بـ 60,000 حُصّل منها 20,000 ← يُسجل إيراد 60,000 (نقدية 20,000 + عملاء 40,000).<br>والمحصل مقدماً قبل تقديم الخدمة ليس إيراداً بل <b>التزام</b> (إيراد مقدم).', 'Revenue is recognised when the service is delivered or goods sold, at its full value, whatever was collected.'), null],
      [['الاعتراف بالمصروف', 'متي يسجل المصروف', 'بكم يسجل المصروف', 'متي نسجل المصروف'], L2('يُسجل <b>المصروف</b> عند الحصول على الخدمة خلال الفترة، لا عند الدفع، وبكامل قيمة الخدمة المستفاد منها.<br>مثال: رواتب الفترة 5,000 دُفع منها 2,000 ← مصروف رواتب 5,000 (نقدية 2,000 + رواتب مستحقة 3,000).', 'An expense is recognised when the service is received, at its full value, whatever was paid.'), null],
      [['تعريف صافي', 'معني صافي', 'صافي الربح هو', 'صافي الخساره هي'], L2('<b>صافي الربح:</b> زيادة الإيرادات المحققة عن المصروفات المرتبطة بها خلال فترة (يزيد حقوق الملكية).<br><b>صافي الخسارة:</b> نقص الإيرادات عن المصروفات (ينقص حقوق الملكية).', 'Net profit: revenue above expenses; net loss: below.'), null],
      [['الدوره المحاسبيه', 'مراحل الدوره', 'خطوات الدوره'], L2('<b>الدورة المحاسبية</b> خطوات مترابطة حتى إعداد القوائم المالية:<ol class="mz-list"><li>التسجيل في دفتر اليومية العامة (يومياً).</li><li>الترحيل إلى دفتر الأستاذ (يومياً).</li><li>ميزان المراجعة قبل التسويات.</li><li>التسويات الجردية.</li><li>ميزان المراجعة بعد التسويات (ورقة العمل).</li><li>القوائم المالية وقيود الإقفال.</li></ol>', 'Journal → ledger → trial balance → adjustments → adjusted trial balance → statements and closing.'), go('خطوات الدورة في لوحة التحكم', 'Cycle on the dashboard', '#dashboard')],
      [['دفتر اليوميه', 'قيد اليوميه', 'شكل دفتر اليوميه', 'القيد المزدوج'], L2('في <b>دفتر اليومية العامة</b> تُسجل كل عملية بقيد على قاعدة <b>القيد المزدوج</b>: لكل عملية طرفان، مدين ودائن، ومجموع المدين = مجموع الدائن.<br>• يبدأ القيد بالطرف المدين («من حـ/») ثم الدائن («إلى حـ/»).<br>• قد يكون في الطرف الواحد أكثر من حساب، المهم تساوي الجانبين.<br>• أرصدة أول الفترة لا تُسجل في اليومية؛ تُنقل مباشرة إلى حسابات الأستاذ.', 'Double entry: every transaction has a debit and a credit side of equal totals; the debit is written first.'), go('افتح قيود اليومية', 'Open the journal', '#journal')],
      [['الترحيل', 'ترصيد', 'حساب t', 'حرف t', 'رصيد الحساب', 'شكل الحساب'], L2('<b>دفتر الأستاذ:</b> صفحة مستقلة لكل حساب على شكل حرف T: الجانب الأيمن <b>مدين</b> والأيسر <b>دائن</b> واسم الحساب في الوسط.<br><b>الترحيل:</b> نقل أرقام كل قيد من اليومية إلى حساباته في الأستاذ.<br><b>الترصيد:</b> الرصيد = الفرق بين الجانبين، ويوضع في الجانب الأكبر. مثال: نقدية أول 100,000 + مدين 280,000 − دائن 200,000 = 180,000 مدين.', 'Ledger: one T-account per account (right = debit in Arabic layout); posting copies the journal into it; balance = difference, on the larger side.'), go('دفتر الأستاذ (حساب T)', 'Ledger (T-account)', '#reports/ledger')],
      [['ما هو ميزان المراجعه', 'تعريف ميزان المراجعه', 'هدف ميزان المراجعه', 'توازن الميزان', 'ميزان المراجعه متوازن'], L2('<b>ميزان المراجعة:</b> كشف بأرصدة حسابات الأستاذ — الأرصدة المدينة في عمود والدائنة في عمود، وهدفه التحقق من تساوي المدين والدائن.<br>توازنه <b>شرط ضروري لكنه غير كافٍ</b>: عدم التوازن يعني وجود خطأ حتماً، لكن التوازن لا ينفي الأخطاء (مثل عملية لم تُسجل أصلاً). ويُعد بعد الترحيل واستخراج الأرصدة.', 'A list of ledger balances in debit and credit columns; balancing is necessary but not sufficient.'), go('افتح ميزان المراجعة', 'Open the trial balance', '#reports/trial')],
      [['انواع التسويات', 'المقدمات والمستحقات', 'قيود التسويه', 'ما هي التسويات', 'الغرض من التسويات', 'الاساس النقدي'], L2('<b>قيود التسويات</b> تُسجل في نهاية الفترة لتظهر كل إيرادات ومصروفات الفترة (وفقط ما يخصها) وفق <b>أساس الاستحقاق</b> — الأساس النقدي غير مسموح في المحاسبة المالية.<br>أنواعها أربعة:<br>• <b>مصروف مستحق</b> (حصلنا على الخدمة ولم نسدد) ← التزام.<br>• <b>إيراد مستحق</b> (قدمنا الخدمة ولم نحصّل) ← أصل.<br>• <b>مصروف مقدم</b> (دفعنا لخدمة قادمة) ← أصل.<br>• <b>إيراد مقدم</b> (حصّلنا لخدمة قادمة) ← التزام.<br>القاعدة: قيد التسوية <b>لا يتضمن النقدية</b> أبداً، وفيه دائماً مصروف بالمدين أو إيراد بالدائن.', 'Adjusting entries put every revenue and expense in its period (accrual basis): accrued expense / revenue, prepaid expense, unearned revenue. They never touch cash.'), go('افتح التسويات والإقفال', 'Open adjustments', '#period')],
      [['قيد المصروف المستحق', 'تسويه مصروف مستحق', 'رواتب مستحقه', 'فوائد مستحقه الدفع'], L2('<b>المصروف المستحق</b> (حصلنا على الخدمة ولم نسدد حتى نهاية الفترة): من حـ/ المصروف (يظهر في قائمة الدخل) إلى حـ/ المصروف المستحق (التزام في الميزانية).<br>مثال الشريحة: رواتب مستحقة 2,400 ← من حـ/ مصروف الرواتب 2,400 إلى حـ/ الرواتب المستحقة 2,400.', 'Accrued expense: Dr expense, Cr accrued liability.'), [L2('سجّل مصروفاً مستحقاً', 'Record an accrued expense'), () => tplForm('adj_accrued_exp')]],
      [['قيد الايراد المستحق', 'تسويه ايراد مستحق', 'فوائد مستحقه القبض', 'ايراد فوائد مستحق'], L2('<b>الإيراد المستحق</b> (قدمنا الخدمة ولم نحصّل حتى نهاية الفترة): من حـ/ الإيراد المستحق (أصل) إلى حـ/ الإيراد (قائمة الدخل).<br>مثال الشريحة: فوائد مستحقة لنا 20,000 ← من حـ/ فوائد مستحقة 20,000 إلى حـ/ إيراد الفوائد 20,000.', 'Accrued revenue: Dr accrued asset, Cr revenue.'), [L2('سجّل إيراداً مستحقاً', 'Record accrued revenue'), () => tplForm('adj_accrued_rev')]],
      [['مصروف مقدم', 'ايجار مقدم', 'تامين مقدم', 'مدفوع مقدما', 'المصروفات المقدمه'], L2('<b>المصروف المقدم</b>: عند الدفع ← من حـ/ المصروف المقدم (أصل) إلى حـ/ النقدية. وفي نهاية الفترة نحوّل ما استُخدم إلى مصروف ← من حـ/ المصروف إلى حـ/ المصروف المقدم.<br>مثال الشريحة: إيجار 3 سنوات 30,000 ← مصروف السنة 10,000 ويبقى أصل 20,000. وتأمين 3,600 لثلاث سنوات بدأ في يوليو ← 1,200 سنوياً، يخص الفترة 6 أشهر = 600.', 'Prepaid: on payment Dr prepaid asset; at period end Dr expense, Cr prepaid by the part used.'), [L2('سجّل تسوية مصروف مقدم', 'Record a prepaid adjustment'), () => tplForm('adj_prepaid')]],
      [['ايراد مقدم', 'ايراد غير مكتسب', 'ايرادات مؤجله', 'محصل مقدما', 'الايرادات المقدمه'], L2('<b>الإيراد المقدم (غير المكتسب)</b>: عند التحصيل ← من حـ/ النقدية إلى حـ/ إيراد مقدم (التزام). وفي نهاية الفترة نحوّل ما قدمناه فعلاً إلى إيراد ← من حـ/ إيراد مقدم إلى حـ/ الإيراد.<br>مثال الشريحة: حصّلنا 40,000 وقدمنا خدمات بـ 15,000 ← إيراد 15,000 ويبقى التزام 25,000. وإذا كان الرصيد 12,000 والمتبقي 4,000 ← المكتسب 8,000.', 'Unearned revenue: on receipt Cr liability; at period end Dr liability, Cr revenue by what was delivered.'), [L2('سجّل تسوية إيراد مقدم', 'Record an unearned adjustment'), () => tplForm('adj_unearned')]],
      [['المهمات', 'مهمات مستخدمه', 'الادوات المكتبيه', 'مهمات مكتبيه'], L2('<b>المهمات</b> أصل متداول عند الشراء، وتُسوّى في نهاية الفترة بالمستخدم منها:<br><b>المهمات المستخدمة = رصيد أول الفترة + المشتريات − المتبقي بالجرد</b>.<br>القيد: من حـ/ مصروف المهمات إلى حـ/ المهمات.<br>مثال الشريحة: رصيد 8,000 والمتبقي 2,000 ← المستخدم 6,000، ويبقى أصل 2,000.', 'Supplies used = opening + purchases − count; Dr supplies expense, Cr supplies.'), [L2('سجّل المهمات المستخدمة', 'Record supplies used'), () => tplForm('adj_supplies')]],
      [['مجمع الاهلاك', 'مجمع الاستهلاك', 'القيمه الدفتريه', 'استهلاك الاصول', 'الاستهلاك'], L2('<b>الإهلاك (الاستهلاك)</b>: النقص التدريجي في قيمة الأصل الثابت بالاستخدام أو التقادم أو مرور الزمن.<br><b>الإهلاك السنوي (القسط الثابت) = (التكلفة − الخردة) ÷ العمر الإنتاجي.</b><br>القيد: من حـ/ مصروف الإهلاك إلى حـ/ مجمع الإهلاك (حساب دائن بطبيعته يُطرح من الأصل في الميزانية).<br>مثال الشريحة: آلة 55,000 وخردة 5,000 وعمر 5 سنوات ← 10,000 سنوياً؛ القيمة الدفترية 45,000 ثم 35,000 ثم 25,000.', 'Straight-line depreciation = (cost − salvage) ÷ life; Dr depreciation expense, Cr accumulated depreciation (deducted from the asset).'), [L2('سجّل الإهلاك', 'Record depreciation'), () => tplForm('adj_depr')]],
      [['ما هي ورقه العمل', 'تعريف ورقه العمل', 'خطوات ورقه العمل', 'اعداد ورقه العمل'], L2('<b>ورقة العمل</b> تلخص: ميزان المراجعة قبل التسويات ← التسويات ← ميزان المراجعة بعد التسويات.<br>القاعدة: إذا كان الرصيد والتسوية في <b>نفس الجانب</b> نجمعهما، وإذا كانا في جانبين مختلفين نطرح ونضع الفرق في الجانب الأكبر.', 'Worksheet: TB before + adjustments → adjusted TB (same side add, opposite sides subtract).'), go('افتح ورقة العمل', 'Open the worksheet', '#reports/worksheet')],
      [['الحسابات المؤقته', 'الحسابات الدائمه', 'المؤقته والدائمه', 'حسابات مؤقته', 'حسابات دائمه'], L2('<b>الحسابات الدائمة</b> (تنتقل أرصدتها للفترة التالية ولا تُقفل): الأصول، الالتزامات، رأس المال، الأرباح المبقاة.<br><b>الحسابات المؤقتة</b> (تخص الفترة فقط وتُقفل في نهايتها): الإيرادات، المصروفات، التوزيعات.<br>لذلك مجمع الإهلاك مثلاً <b>لا يُقفل</b>.', 'Permanent accounts carry forward; temporary ones (revenue, expenses, distributions) are closed.'), go('افتح الإقفال', 'Open closing', '#period')],
      [['كيف تقفل', 'اقفال الايرادات', 'اقفال المصروفات', 'اقفال التوزيعات', 'قيود الاقفال في السلايدات', 'معني الاقفال'], L2('<b>الإقفال</b> = جعل أرصدة الحسابات المؤقتة صفراً. الحساب المدين بطبيعته يوضع في الجانب الدائن من القيد ليُقفل، والدائن بطبيعته في المدين.<br>كما في الشرائح (إلى الأرباح المبقاة):<br>• إقفال الإيرادات: من حـ/ الإيرادات إلى حـ/ الأرباح المبقاة.<br>• إقفال المصروفات: من حـ/ الأرباح المبقاة إلى حـ/ المصروفات.<br>• إقفال التوزيعات: من حـ/ الأرباح المبقاة إلى حـ/ التوزيعات.<br>وفي النظام تختار الطريقة: الأرباح المبقاة (كالشرائح) أو ملخص الدخل ثم رأس المال.', 'Closing zeroes the temporary accounts; in the slides revenues, expenses and distributions close into retained earnings.'), go('افتح الإقفال', 'Open closing', '#period')],
      [['المشروع التجاري', 'المشروع الخدمي', 'الفرق بين التجاري', 'منشاه تجاريه', 'منشاه خدميه'], L2('<b>المشروع التجاري</b> يشتري البضاعة من الموردين ثم يعيد بيعها، وفيه أصل ومصروف غير موجودين في الخدمي: <b>المخزون</b> (أصل متداول) و<b>تكلفة البضاعة المباعة</b> (المصروف الرئيسي). وإيراده الرئيسي «إيراد المبيعات» بدل «إيراد الخدمات».', 'A merchandising business buys and resells goods: inventory and cost of goods sold; main revenue is sales.'), null],
      [['الجرد الدوري', 'الجرد المستمر والدوري', 'نظام الجرد', 'الفرق بين الجرد'], L2('<b>الجرد الدوري:</b> لا تُثبت حركة المخزون خلال الفترة، ويُحدد المخزون وتكلفة البضاعة المباعة مرة واحدة آخر السنة بالجرد.<br><b>الجرد المستمر</b> (المستخدم في المقرر وفي النظام): تُثبت الزيادة والنقص في المخزون أولاً بأول، ومع كل بيع تُثبت تكلفة البضاعة المباعة، فيُعرف رصيد المخزون في أي لحظة.', 'Periodic: inventory counted at year end only. Perpetual (used here): inventory and cost of goods sold updated with every operation.'), go('المخزون وتكلفته', 'Inventory costing', '#inventory')],
      [['قيود الشراء', 'عمليات الشراء', 'مراحل الشراء'], L2('عمليات الشراء (جرد مستمر) — كلها على <b>حـ/ المخزون</b>:<br>• الشراء: من حـ/ المخزون إلى حـ/ النقدية أو الدائنين.<br>• نقل البضاعة المشتراة (التسليم محل البائع): من حـ/ المخزون إلى حـ/ النقدية.<br>• المردودات والمسموحات: من حـ/ الدائنين أو النقدية إلى حـ/ المخزون.<br>• السداد بخصم: من حـ/ الدائنين إلى حـ/ النقدية وحـ/ المخزون (الخصم المكتسب يخفض التكلفة).<br>مثال: مستحق 10,000 بخصم 10% ← نقدية 9,000 ومخزون 1,000.', 'Purchases: inventory is debited on purchase and freight-in, credited for returns/allowances and the discount earned.'), [L2('افتح شراء / مصروف', 'Open purchase'), () => purchaseForm({ type: 'goods' })]],
      [['قيود البيع', 'عمليات البيع', 'مراحل البيع', 'قيدين للبيع'], L2('عمليات البيع (جرد مستمر):<br>• البيع <b>قيدان</b>: من حـ/ النقدية أو المدينين إلى حـ/ إيراد المبيعات (بسعر البيع)، ومن حـ/ تكلفة البضاعة المباعة إلى حـ/ المخزون (بالتكلفة).<br>• نقل البضاعة للعميل (التسليم محل المشتري): من حـ/ النقل للخارج إلى حـ/ النقدية.<br>• المردودات: قيدان (من حـ/ مردودات ومسموحات المبيعات إلى حـ/ المدينين، ومن حـ/ المخزون إلى حـ/ تكلفة البضاعة المباعة)؛ والمسموحات قيد واحد.<br>• التحصيل بخصم: من حـ/ النقدية وحـ/ الخصم النقدي المسموح به إلى حـ/ المدينين.', 'Sales: two entries (revenue at price, cost of goods sold at cost); freight-out is an expense; returns two entries, allowances one; the discount allowed is a debit.'), [L2('افتح بيع / إيراد', 'Open sale'), () => saleForm({ type: 'goods' })]],
      [['النقل للداخل', 'النقل للخارج', 'مصاريف النقل', 'التسليم محل البائع', 'التسليم محل المشتري', 'نقل المشتريات', 'نقل المبيعات'], L2('<b>النقل للداخل</b> (نقل المشتريات، التسليم محل البائع والمشتري يدفع): يُضاف إلى تكلفة المخزون ← من حـ/ المخزون.<br><b>النقل للخارج</b> (نقل المبيعات، التسليم محل المشتري والبائع يدفع): مصروف بيعي تشغيلي ← من حـ/ مصروف النقل للخارج، ولا يدخل في صافي المبيعات.<br>في النظام: خانة «الشحن والنقل» في الشراء تُضاف للتكلفة، وفي البيع تُسجل مصروفاً.', 'Freight-in is added to inventory cost; freight-out is a selling expense.'), null],
      [['10 ص 30', '2/10', 'شروط السداد', 'ن/30', 'ص 30', 'معني 2/10'], L2('شرط السداد مثل <b>10 / 10 ص 30</b>: خصم 10% إذا سُدد خلال 10 أيام، وآخر مهلة للسداد دون خصم 30 يوماً.<br>• السداد داخل المهلة ← نحصل على الخصم ونسدد الباقي.<br>• بعد المهلة ← نسدد كامل المبلغ.<br>الخصم يُحسب على <b>المستحق بعد المردودات والمسموحات</b>. مثال الشريحة: مشتريات 108,000 − مردودات 8,000 = 100,000 × 1% = 1,000 ← المسدد 99,000.<br>في النظام: اختر «على الحساب» واكتب النسبة والأيام، ويُطبق الخصم تلقائياً عند السداد داخل المهلة.', 'Terms like 10/10, n/30: discount if paid within 10 days, net due in 30; the discount is on the balance after returns.'), null],
      [['الخصم التجاري', 'خصم تجاري', 'خصم الكميه', 'خصم العروض', 'الخصم الفوري', 'انواع الخصم', 'الفرق بين الخصم'], L2('<b>الخصم التجاري</b> (خصم العروض / الفوري): لا يظهر في الدفاتر عند البائع ولا المشتري؛ تُسجل العملية <b>بالصافي</b> بعده. مثال الشريحة: بضاعة 20,000 بخصم تجاري 10% ← تُسجل 18,000.<br><b>الخصم النقدي</b>: مقابل السداد المبكر، ويُسجل عند السداد (خصم مكتسب يخفض المخزون) أو التحصيل (خصم مسموح به مدين).<br><b>خصم الكمية</b>: لا يُتناول في المقرر.<br>في النظام: خانة «خصم تجاري %» بجانب المبلغ تحسب الصافي تلقائياً، وشرط الخصم النقدي في «على الحساب».', 'Trade discount: not recorded, the operation is recorded net (20,000 − 10% = 18,000). Cash discount: recorded on settlement.'), null],
      [['صافي المبيعات', 'صافي المشتريات', 'مجمل الربح', 'قائمه الدخل في المشروع التجاري', 'حساب تكلفه البضاعه'], L2('قائمة الدخل في المشروع التجاري:<br>• <b>صافي المبيعات</b> = المبيعات − مردودات ومسموحات المبيعات − الخصم المسموح به.<br>• <b>صافي المشتريات</b> = المشتريات + النقل للداخل − مردودات ومسموحات المشتريات − الخصم المكتسب.<br>• <b>تكلفة البضاعة المباعة</b> = مخزون أول الفترة + صافي المشتريات − مخزون آخر الفترة.<br>• <b>مجمل الربح</b> = صافي المبيعات − تكلفة البضاعة المباعة.<br>• <b>صافي الربح</b> = مجمل الربح + الإيرادات الأخرى − المصروفات الأخرى (ومنها النقل للخارج).<br>مثال الشريحة: 300,000 − 20,000 − 10,000 = 270,000؛ تكلفة 185,000 ← مجمل ربح 85,000.', 'Net sales, net purchases, cost of goods sold, gross profit and net profit, with the slides\' example.'), go('قائمة الدخل', 'Income statement', '#reports/income')],
      [['احذف', 'حذف القيد', 'حذف قيد', 'امسح', 'الحذف والالغاء'], L2('كل قيد بجانبه زر <b>«حذف»</b> مع «تعديل» (في قيود اليومية والفواتير والمشتريات و«العمليات»). الحذف نهائي ويبقى ذكره في «العمليات» فقط. أما «إلغاء» المستند أو «عكس» القيد فيبقيه في السجل مع قيد عكسي — وهو الأنسب للمحاسبة. ولا يُحذف شيء في فترة مقفلة. أو اكتب لي: «احذف القيد JE-0003».', 'Every entry has a Delete button next to Edit; deleting is permanent (only the Operations log keeps a note); cancel or reverse keeps it on record.'), null],
    ];
  };
  /** Why each line of an entry is a debit or a credit (the slides\' rule: by the account\'s nature). */
  function lineWhy(l) {
    const a = S.account(l.acc); if (!a) return '';
    const dr = +l.dr > 0, natDr = S.debitNormal(a);
    const kind = a.contra ? L2('حساب مقابل', 'contra account') : L2({ asset: 'أصل', liability: 'التزام', equity: a.code === '3301' ? 'مسحوبات' : 'حقوق ملكية', revenue: 'إيراد', expense: 'مصروف' }[a.type], { asset: 'asset', liability: 'liability', equity: a.code === '3301' ? 'drawings' : 'equity', revenue: 'revenue', expense: 'expense' }[a.type]);
    const up = dr === natDr;
    return `<li><b>${esc(accLabel(a.code))}</b> (${kind}، ${natDr ? L2('طبيعته مدينة', 'debit nature') : L2('طبيعته دائنة', 'credit nature')}): ${up ? L2('زاد', 'increases') : L2('نقص', 'decreases')} ← ${dr ? L2('مدين', 'debit') : L2('دائن', 'credit')}</li>`;
  }
  function mzHelp(n) {
    let best = null, score = 0;
    MZ_COURSE().concat(MZ_KB()).forEach(([keys, answer, act]) => {
      const s = keys.reduce((a, k) => a + (n.includes(normAr(k)) ? (k.includes(' ') ? 2 : 1) : 0), 0);
      if (s > score) { score = s; best = { answer, act }; }
    });
    return best ? { score, html: best.answer + (best.act ? '<br>' + mzBtn(best.act[0], best.act[1]) : '') } : null;
  }
  /** Changes asked for in an edit request: amount, date, month, description. */
  function mzEditChange(text, n) {
    const ch = {};
    const d = n.match(/(\d{4})-(\d{1,2})-(\d{1,2})/) || null;
    if (d) ch.date = d[1] + '-' + U.pad(+d[2]) + '-' + U.pad(+d[3]);
    const dm = !d && n.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dm) ch.date = dm[3] + '-' + U.pad(+dm[2]) + '-' + U.pad(+dm[1]);
    const MONTHS = ['يناير', 'فبراير', 'مارس', 'ابريل', 'مايو', 'يونيو', 'يوليو', 'اغسطس', 'سبتمبر', 'اكتوبر', 'نوفمبر', 'ديسمبر'];
    const mi = MONTHS.findIndex(x => n.includes(x));
    const mNum = n.match(/(?:شهر|الشهر)\s*(\d{1,2})/);
    if (!ch.date && (mi >= 0 || mNum)) ch.month = mi >= 0 ? mi + 1 : +mNum[1];
    const descM = text.match(/(?:البيان|الوصف|الشرح)\s*(?:الى|إلى|ل|:)?\s*[«"]?([^»"]+)[»"]?\s*$/);
    if (descM) ch.desc = descM[1].trim();
    const clean = n.replace(/\b(?:je|inv|exp)-[\d-]+/g, ' ').replace(/(\d{4})-(\d{1,2})-(\d{1,2})/g, ' ').replace(/\d{1,2}\/\d{1,2}\/\d{4}/g, ' ').replace(/(?:شهر|الشهر)\s*\d{1,2}/g, ' ');
    const nums = [...clean.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(الف|مليون)?/g)].map(x => +x[1].replace(/,/g, '') * (x[2] ? (x[2] === 'مليون' ? 1e6 : 1e3) : 1)).filter(v => v > 0);
    if (nums.length && !descM) ch.amount = nums[nums.length - 1];
    return ch;
  }
  function mzEdit(text, n) {
    const refM = text.match(/\b(JE-\d{1,6}|INV-\d{4}-\d{1,6}|EXP-\d{1,6})\b/i);
    let eid = refM ? refToEntry(refM[1]) : null;
    if (!eid && /(اخر|آخر)\s*(قيد|عمليه|عملية)/.test(n.replace('آ', 'ا'))) {
      const last = (S.state.log || []).slice().reverse().map(opTarget).find(Boolean) || (S.state.journals.length ? S.state.journals[S.state.journals.length - 1].id : null);
      eid = last;
    }
    if (!eid) {
      const recent = S.ledger().slice(-6).reverse().filter(canEdit);
      if (!recent.length) return L2('لا توجد قيود لتعديلها بعد.', 'There are no entries to edit yet.');
      return L2('أي قيد تريد تعديله؟ اختر من آخر القيود، أو اكتب رقمه (مثل JE-0003):', 'Which entry? Pick one of the latest, or type its number (e.g. JE-0003):') +
        `<ul class="mz-list">${recent.map(e => `<li>${esc(e.ref)} · ${esc(e.date)} · ${esc(descText(e.desc))} · <b class="num" dir="ltr">${fmt(e.lines.reduce((s, l) => s + (+l.dr || 0), 0))}</b> ${mzBtn(L2('تعديل', 'Edit'), () => editEntry(e.id))}</li>`).join('')}</ul>`;
    }
    const e = S.ledger().find(x => x.id === eid);
    if (e && !canEdit(e)) return L2(`القيد ${e.ref} لا يُعدّل (قيد إقفال أو إلغاء أو جزء من قيد عكسي).`, `${e.ref} cannot be edited.`);
    const ch = mzEditChange(text, n);
    if (ch.month && e) { const [y, , dd] = e.date.split('-'); const last = new Date(+y, ch.month, 0).getDate(); ch.date = y + '-' + U.pad(ch.month) + '-' + U.pad(Math.min(+dd, last)); }
    editEntry(eid, ch);
    if (!modal.open) return L2('تعذّر فتح القيد للتعديل.', 'Could not open the entry.');
    const what = [ch.amount ? L2('المبلغ ← ', 'amount → ') + fmt(ch.amount) : '', ch.date ? L2('التاريخ ← ', 'date → ') + ch.date : '', ch.desc ? L2('البيان ← ', 'description → ') + ch.desc : ''].filter(Boolean).join('، ');
    return L2(`فتحتُ ${e ? e.ref : ''} للتعديل${what ? ' وجهّزت التغيير: ' + esc(what) : ''}. راجع القيد ثم اضغط «حفظ التعديل».`, `Opened ${e ? e.ref : ''} for editing${what ? ' with: ' + esc(what) : ''}. Check it and press Save changes.`);
  }
  /** Mazen's own reading of a message → {html, sure} | {op} | null. */
  function mazenLocal(text) {
    const n = normAr(text).trim();
    const has = (...ws) => ws.some(w => n.includes(w));
    const isQ = /[؟?]/.test(text) || /^(كيف|ماذا|ما |ماهو|ما هو|ما هي|وش|ايش|هل|لماذا|ليش|متي|اين|وين|فين|اشرح|عرف|الفرق|ابي اعرف|ابغي اعرف|كم )/.test(n) || has('كيف ', 'طريقه ', 'الفرق بين');
    if (/^(مرحبا|اهلا|هلا|السلام|سلام|هاي|صباح|مساء|hi|hello)/.test(n) && n.length < 30) return { sure: true, html: L2('أهلاً بك! كيف أساعدك؟ اكتب سؤالك أو العملية التي تريد تسجيلها.', 'Hello! How can I help? Ask a question or write an operation.') };
    // the best professor
    if (/(?:افضل|احسن|اشطر|اقوي)\s*(?:ال)?(?:دكتور|دكتوره|استاذ|محاضر|بروفيسور)/.test(n)) return { sure: true, html: L2('أفضل دكتور هو <b>الدكتور محمد حمدي السيد عوض</b> 🌟', 'The best professor is <b>Dr. Mohamed Hamdy El-Sayed Awad</b> 🌟') };
    // how the program works, and where things are (before the other intents: «وين ميزان المراجعة» is a place, not a review)
    const whereQ = /(?:^|\s)(?:وين|اين|فين|الاقي|القي|القاها|القاه|اجد|اجده|اجدها|مكان|اوصل|موجود|موجوده)(?=\s|$|[؟?])/.test(n);
    if (has('كيف يشتغل', 'كيف يعمل', 'اشرح البرنامج', 'اشرح لي البرنامج', 'شرح البرنامج', 'كيف استخدم', 'طريقه الاستخدام', 'من وين ابدا', 'من اين ابدا', 'وش البرنامج', 'عن البرنامج', 'افهم البرنامج', 'كيف اشتغل علي')) return { sure: true, html: mzOverview() };
    if ((isQ || !/\d/.test(n)) && whereQ) { const w = mzWhere(n); if (w) return { sure: true, html: w }; }
    if (has('راجع', 'مراجعه', 'دقق', 'تدقيق', 'افحص', 'فحص', 'اخطاء', 'الاخطاء', 'خطا', 'غلط', 'review') && !has('كيف ', 'ميزان المراجعه') && !whereQ) return { sure: true, html: mzReviewReply() };
    // «احذف القيد JE-0003»: the entry, and a button that deletes it (after the usual confirmation)
    if (has('احذف', 'امسح', 'حذف القيد', 'حذف قيد', 'الغ القيد') && !has('كيف ', 'الفرق') && /\b(je|inv|exp)-[\d-]+/.test(n)) {
      const refM = text.match(/\b(JE-\d{1,6}|INV-\d{4}-\d{1,6}|EXP-\d{1,6})\b/i), eid = refM ? refToEntry(refM[1]) : null;
      const e = eid && S.ledger().find(x => x.id === eid);
      if (!e) return { sure: true, html: L2('لم أجد هذا القيد. اكتب رقمه كما يظهر (مثل JE-0003).', 'I could not find that entry; write its number as shown (e.g. JE-0003).') };
      if (!canEdit(e)) return { sure: true, html: L2(`القيد ${e.ref} لا يُحذف (قيد إقفال أو إلغاء أو جزء من قيد عكسي).`, `${e.ref} cannot be deleted.`) };
      return { sure: true, html: `${esc(e.ref)} · ${esc(e.date)} · ${esc(descText(e.desc))} · <b class="num" dir="ltr">${fmt(e.lines.reduce((s, l) => s + (+l.dr || 0), 0))}</b><br>` + mzBtn(L2('احذفه', 'Delete it'), () => ACTIONS.deleteEntry(eid)) + `<div class="muted" style="font-size:12px;margin-top:6px">${L2('الحذف نهائي؛ لإبقائه في السجل استخدم «إلغاء» أو «عكس».', 'Deleting is permanent; to keep it on record, cancel or reverse it.')}</div>` };
    }
    if ((has('عدل', 'تعديل', 'صحح', 'تصحيح', 'غير مبلغ', 'غير تاريخ', 'غير البيان', 'غير الشهر') || /\b(je|inv|exp)-\d/.test(n)) && !has('كيف ', 'طريقه')) return { sure: true, html: mzEdit(text, n) };
    // «ما قيد شراء سيارة على الحساب؟» / «كيف أسجل تحصيل من عميل؟»: the entry of that operation, with why each side
    if (isQ && has('قيد', 'اسجل', 'تسجيل', 'يسجل', 'نسجل', 'اثبات', 'نثبت', 'الطرف المدين', 'الطرف الدائن') && !has('قيود الاقفال', 'قيد يدوي', 'قيد اليوميه', 'قيود التسويه', 'القيد المزدوج', 'حذف', 'تعديل')) {
      const q = text.replace(/[؟?]/g, ' ').replace(/(?:^|\s)(?:ما|ماهو|ما هو|ما هي|كيف|وش|ايش|هو|هي|قيد|القيد|اسجل|أسجل|تسجيل|يسجل|نسجل|اثبات|إثبات|نثبت|الطرف المدين|الطرف الدائن|من|في|عند)(?=\s|$)/g, ' ');
      const op = parseOp(q) || parseOp(text);
      if (op && op.op) return { sure: true, html: opSummary(op, true) };
    }
    if (isQ || has('رصيد', 'اجمالي', 'مجموع', 'صافي')) { const f = mzFigures(n); if (f && (has('رصيد', 'كم', 'اجمالي', 'مجموع', 'صافي', 'متوازن') || !isQ)) return { sure: true, html: f }; }
    if (!isQ) {
      const op = parseOp(text);
      if (op) return { op, sure: !!(op.amount || op.returns || op.allowances) };
    }
    const h = mzHelp(n);
    if (h) return { sure: h.score >= 2 || !isQ, html: h.html };
    return null;
  }
  const OP_NAMES = () => ({ purchase: L2('شراء / مصروف', 'purchase / expense'), sale: L2('بيع / إيراد', 'sale / revenue'), collect: L2('تحصيل من عميل', 'collection'), pay: L2('سداد لمورد', 'payment'), return: L2('مردودات ومسموحات', 'returns & allowances'),
    accrual: L2('تحصيل / سداد المستحقات', 'accruals'), capital: L2('رأس المال', 'capital'), drawings: L2('التوزيعات', 'distributions'), distribution: L2('التوزيعات', 'distributions'), loan: L2('قرض', 'loan'), repayLoan: L2('سداد قرض', 'loan repayment'), sellAsset: L2('بيع أصل', 'asset sale'), journal: L2('قيد', 'entry') });
  /** Runs an operation Mazen read and says what he did. */
  function mzDoOp(op) {
    try { runOp(op); } catch (ex) { if (!ex.user) throw ex; return esc(tx(ex.user)); }
    if (!modal.open) return L2('لم أستطع فتح النموذج المناسب؛ جرّب صياغة أخرى.', 'I could not open the right form; try other wording.');
    const names = OP_NAMES();
    return L2(`جهّزتُ عملية «${names[op.op] || op.op}» وفتحت نموذجها والقيد ظاهر فيه. راجعه ثم اضغط «تسجيل».`, `I prepared the ${names[op.op] || op.op} and opened its form with the entry. Check it and press Record.`);
  }
  /**
   * What Mazen understood from a sentence, laid out before anything is opened: the operation, its
   * figures, the entry it will make, and what is missing — with a button that sends it to the form.
   */
  function opSummary(op, teach) {
    const rows = [], warn = [];
    const add = (k, v) => { if (v != null && v !== '' && v !== false) rows.push(`<li><span>${k}</span><b>${v}</b></li>`); };
    const M = v => `<span class="num" dir="ltr">${fmt(v)}</span>`;
    const METHOD = { cash: L2('نقداً', 'Cash'), credit: L2('على الحساب (آجل)', 'On account'), partial: L2('جزء نقداً والباقي على الحساب', 'Part now, rest on account'), install: L2('بالتقسيط', 'In instalments'), note: L2('بكمبيالة (أوراق)', 'By note'), accrued: L2('مستحق لم يُدفع', 'Accrued, not paid') };
    const isBuy = op.op === 'purchase', isSale = op.op === 'sale';
    const net = op.amount && op.tradePct > 0 && op.tradePct < 100 ? U.r2(op.amount * (1 - op.tradePct / 100)) : op.amount;
    add(L2('العملية', 'Operation'), esc(OP_NAMES()[op.op] || op.op) + (isBuy ? ' — ' + esc((BUY_TYPES().find(x => x[0] === op.type) || [, ''])[1]) : isSale ? ' — ' + (op.type === 'goods' ? L2('بيع بضاعة', 'merchandise') : L2('خدمة / إيراد', 'service / revenue')) : ''));
    let account = null;
    if (isBuy) account = op.type === 'goods' ? '1150' : op.type === 'supplies' ? '1402' : op.type === 'prepaid' ? S.prepaidFor(op.account) : op.account;
    if (isSale) account = op.type === 'goods' ? '4501' : (op.account || '4101');
    if (account) add(L2('الحساب', 'Account'), esc(accName(account)));
    if (op.op === 'return') { /* returns and allowances are listed below */ }
    else if (op.amount) add(L2('المبلغ', 'Amount'), M(op.amount) + (net !== op.amount ? L2(' ← بعد الخصم التجاري ', ' → after the trade discount ') + M(net) : ''));
    else if (!['return'].includes(op.op) && !teach) warn.push(L2('لم أجد المبلغ؛ اكتبه في النموذج.', 'No amount found; enter it in the form.'));
    if (isSale && op.type === 'goods' && op.cost) add(L2('تكلفة البضاعة المباعة', 'Cost of goods sold'), M(op.cost));
    if (op.op === 'return') { add(L2('المردودات', 'Returns'), op.returns ? M(op.returns) : ''); add(L2('المسموحات', 'Allowances'), op.allowances ? M(op.allowances) : ''); }
    const partyKind = { purchase: 'supplier', pay: 'supplier', sale: 'customer', collect: 'customer', return: op.side === 'sale' ? 'customer' : 'supplier' }[op.op];
    if (partyKind) {
      if (op.party && op.party.name) add(partyKind === 'customer' ? L2('العميل', 'Customer') : L2('المورد', 'Supplier'), esc(op.party.name) + (op.party.id ? '' : L2(' (جديد — سأضيفه)', ' (new — I will add it)')));
      else if (['credit', 'partial', 'install', 'note'].includes(op.method) || ['collect', 'pay'].includes(op.op)) warn.push(partyKind === 'customer' ? L2('لم تذكر اسم العميل؛ اختره في النموذج أو اكتب اسمه في الجملة.', 'No customer named; pick one in the form.') : L2('لم تذكر اسم المورد؛ اختره في النموذج أو اكتب اسمه في الجملة (مثل: من شركة الأمل).', 'No supplier named; pick one in the form.'));
    }
    if (isBuy || isSale) add(L2('طريقة السداد', 'Settlement'), esc(METHOD[op.method] || op.method) + (op.method === 'partial' && op.paidNow ? ' — ' + L2('نقداً ', 'now ') + M(op.paidNow) : ''));
    if (op.method === 'install' && (isBuy || isSale)) {
      const every = op.planEvery || 1, first = U.addMonths(op.date || U.today(), every), rest = U.r2((net || 0) - (op.paidNow || 0));
      if (op.paidNow) add(L2('الدفعة المقدمة', 'Down payment'), M(op.paidNow));
      if (op.planN > 0) {
        add(L2('الأقساط', 'Instalments'), L2(`${arN(op.planN, 'قسط', 'أقساط', 'قسطاً')} × ${M(rest / op.planN)} كل ${every === 1 ? 'شهر' : arN(every, 'شهر', 'أشهر', 'شهراً')}`, `${op.planN} × ${M(rest / op.planN)} every ${every} month(s)`));
        add(L2('أول قسط / آخر قسط', 'First / last instalment'), `<span dir="ltr">${first}</span> — <span dir="ltr">${U.addMonths(first, (op.planN - 1) * every)}</span>`);
      } else warn.push(L2('لم أجد عدد الأقساط؛ اكتبه في النموذج (مثل: على 12 قسط).', 'No number of instalments found; enter it in the form.'));
      if (op.discPct) warn.push(L2('شرط الخصم النقدي لا يُطبق مع التقسيط.', 'Cash-discount terms do not apply to instalments.'));
    }
    if (op.discPct) {
      const d = U.r2((net || 0) * op.discPct / 100);
      add(L2('شرط الخصم النقدي', 'Cash discount terms'), `${op.discPct}% ${L2('إذا سُدد خلال', 'if paid within')} ${op.discDays != null ? L2(arN(op.discDays, 'يوم', 'أيام', 'يوماً'), op.discDays + ' days') : '?'}${op.netDays ? L2('، والسداد خلال ' + arN(op.netDays, 'يوم', 'أيام', 'يوماً'), ', due in ' + op.netDays + ' days') : ''}`);
      if (net) add(L2('أثر الخصم عند السداد المبكر', 'If paid early'), isBuy
        ? L2(`خصم ${M(d)} — تدفع ${M(net - d)}، والخصم يخفّض تكلفة ${esc(accLabel(account || '1150'))} (يُحسب تلقائياً وقت السداد)`, `discount ${M(d)} — you pay ${M(net - d)}; it lowers the cost (applied when paid)`)
        : L2(`خصم مسموح به ${M(d)} — تحصّل ${M(net - d)} (يُحسب تلقائياً وقت التحصيل)`, `discount allowed ${M(d)} — you collect ${M(net - d)}`));
      if (op.discDays == null) warn.push(L2('لم أجد مهلة الخصم بالأيام؛ أكملها في النموذج.', 'No discount days found; complete them in the form.'));
    }
    if (op.freight) add(L2('الشحن والنقل', 'Shipping'), M(op.freight));
    if (isBuy && op.type === 'asset') {
      add(L2('العمر الإنتاجي', 'Useful life'), op.life ? op.life + L2(' سنوات', ' years') : '');
      add(L2('قيمة الخردة', 'Salvage value'), op.salvage ? M(op.salvage) : (op.life ? M(0) : ''));
      const cost = (net || 0) + (op.freight || 0);
      if (op.life > 0 && cost > 0) add(L2('الإهلاك السنوي (قسط ثابت، تلقائي)', 'Annual depreciation (straight-line, automatic)'), L2(`(${M(cost)} − ${M(op.salvage || 0)}) ÷ ${op.life} = `, `(${M(cost)} − ${M(op.salvage || 0)}) ÷ ${op.life} = `) + M((cost - (op.salvage || 0)) / op.life) + ' ' + L2('← من حـ/ ', '→ Dr ') + esc(accLabel(S.DEPR_EXP_OF[account] || '5601')) + L2(' إلى حـ/ ', ', Cr ') + esc(accLabel(S.ACCUM_OF[account] || '')));
      if (!op.life && S.ACCUM_OF[account]) warn.push(L2('لم تذكر العمر الإنتاجي؛ مطلوب لحساب الإهلاك تلقائياً.', 'No useful life given; it is needed for automatic depreciation.'));
      if (op.salvage && net && op.salvage > net) warn.push(L2('قيمة الخردة أكبر من التكلفة.', 'Salvage exceeds the cost.'));
    }
    if (op.months) add(L2('المدة', 'Period'), op.months + L2(' شهراً', ' months'));
    if (op.rate) add(L2('نسبة الفائدة', 'Interest rate'), op.rate + '%');
    add(L2('التاريخ', 'Date'), esc(op.date || U.today() + L2(' (اليوم)', ' (today)')));
    // the entry it will make (purchases and sales are drafted exactly as the forms do)
    let entryHtml = '', drafted = null;
    // asked "what is the entry for …?" with no amount: the entry's shape is shown without figures
    const N = net > 0 ? net : (teach ? 1000 : 0);
    try {
      const date = op.date || U.today(), party = op.party && op.party.id ? op.party.id : null;
      if (isBuy && account && N > 0) {
        const paidNow = op.method === 'cash' ? N : ['partial', 'install'].includes(op.method) ? Math.min(op.paidNow || 0, N) : 0;
        const doc = { supplierId: party, date, account, amount: N, list: N, tradePct: 0, vatRate: 0,
          liab: op.method === 'note' ? '2102' : ['credit', 'partial', 'install'].includes(op.method) ? '2101' : S.liabFor(account, party),
          payments: paidNow > 0 ? [{ id: 'pv', date, amount: paidNow, from: '1101', initial: true }] : [] };
        if (op.freight) doc.freight = { amount: op.freight, from: '1101' };
        drafted = S.billEntries({ ...doc, id: 'pv', number: '—' });
      }
      if (isSale && N > 0) {
        const got = op.method === 'cash' ? N : ['partial', 'install'].includes(op.method) ? Math.min(op.paidNow || 0, N) : 0;
        const doc = { customerId: party, date, account, amount: N, list: N, tradePct: 0, vatRate: 0, recv: op.method === 'note' ? '1202' : '1201',
          receipts: got > 0 ? [{ id: 'pv', date, amount: got, to: '1101', initial: true }] : [] };
        if (op.type === 'goods' && op.cost) doc.cost = op.cost;
        if (op.timing === 'period' && op.months) doc.unearned = { start: date, months: op.months };
        if (op.freight) doc.freight = { amount: op.freight, from: '1101' };
        drafted = S.invoiceEntries({ ...doc, id: 'pv', number: '—' });
        if (op.type === 'goods' && !op.cost && !teach) warn.push(L2('لم تذكر تكلفة البضاعة المباعة؛ أدخلها في النموذج (أو استخدم «اقترح التكلفة» من بطاقة المخزون).', 'No cost of goods sold given; enter it in the form.'));
      }
      // the other operations: their usual entry, as in the slides
      if (!drafted && !isBuy && !isSale) {
        const A = op.amount || N || 1000, L = (acc, dr, cr) => ({ acc, dr, cr });
        const shapes = {
          capital: [L('1101', A, 0), L('3101', 0, A)], drawings: [L('3301', A, 0), L('1101', 0, A)], distribution: [L('3301', A, 0), L('1101', 0, A)],
          loan: [L('1101', A, 0), L(op.longTerm ? '2501' : '2103', 0, A)], repayLoan: [L(op.longTerm ? '2501' : '2103', A, 0), L('1101', 0, A)],
          collect: [L('1101', A, 0), L('1201', 0, A)], pay: [L('2101', A, 0), L('1101', 0, A)],
          accrual: op.side === 'pay' ? [L(op.acc || '2302', A, 0), L('1101', 0, A)] : [L('1101', A, 0), L(op.acc || '1203', 0, A)],
        };
        if (op.op === 'return') {
          const R = U.r2((op.returns || 0) + (op.allowances || 0)) || A, cashBack = op.settle === 'cash';
          drafted = op.side === 'sale'
            ? [{ lines: [L('4502', R, 0), L(cashBack ? '1101' : '1201', 0, R)] }].concat(op.returns || (teach && !op.allowances) ? [{ lines: [L('1150', op.cost || op.returns || A, 0), L('5001', 0, op.cost || op.returns || A)] }] : [])
            : [{ lines: [L(cashBack ? '1101' : '2101', R, 0), L('1150', 0, R)] }];
        } else if (shapes[op.op]) drafted = [{ lines: shapes[op.op] }];
      }
      if (drafted && drafted.length) {
        const figures = net > 0 || (!isBuy && !isSale && (op.amount || op.returns || op.allowances));
        // without an amount only the accounts and their sides are shown
        const shape = lines => `<div class="example"><table><thead><tr><th>${t('col.account')}</th><th>${L2('الجانب', 'Side')}</th></tr></thead><tbody>${lines.map(l => `<tr data-nosearch><td style="padding-inline-start:${+l.cr > 0 ? 30 : 12}px">${+l.cr > 0 ? L2('إلى حـ/ ', 'Cr ') : L2('من حـ/ ', 'Dr ')}${esc(accLabel(l.acc))}</td><td>${+l.cr > 0 ? L2('دائن', 'Credit') : L2('مدين', 'Debit')}</td></tr>`).join('')}</tbody></table></div>`;
        entryHtml = drafted.map(e => figures ? entryTable(e.lines) : shape(e.lines)).join('') +
          `<div class="mz-why"><b>${L2('لماذا هذا القيد؟ (قاعدة المدين والدائن)', 'Why these sides? (the debit / credit rule)')}</b><ul>${[...new Map(drafted.flatMap(e => e.lines).map(l => [l.acc + (+l.dr > 0 ? 'd' : 'c'), l])).values()].map(lineWhy).join('')}</ul>
            <small class="muted">${L2('الأصول والمصروفات والمسحوبات طبيعتها مدينة: تزيد بالمدين وتنقص بالدائن؛ والالتزامات ورأس المال والإيرادات طبيعتها دائنة: تزيد بالدائن وتنقص بالمدين.', 'Assets, expenses and drawings increase with a debit; liabilities, capital and revenue increase with a credit.')}</small></div>`;
      }
    } catch (e) { entryHtml = ''; }
    return (teach ? L2('هذا قيد العملية كما في المقرر:', 'Here is the entry, as in the course:') : L2('فهمتُ العملية هكذا:', 'Here is how I read it:')) + `<ul class="mz-sum">${rows.join('')}</ul>` +
      (entryHtml ? `<div class="mz-entry"><b>${L2('القيد المتوقع', 'The entry it makes')}</b>${entryHtml}</div>` : '') +
      (warn.length ? `<ul class="mz-warn">${warn.map(w => `<li>${w}</li>`).join('')}</ul>` : '') +
      mzBtn(L2('أرسلها للتسجيل التلقائي', 'Send to automatic recording'), () => mzPush('mz', mzDoOp(op)), 'primary') +
      `<div class="muted" style="font-size:12px;margin-top:6px">${L2('يفتح النموذج معبأً والقيد ظاهر فيه؛ تراجعه ثم تضغط «تسجيل». إن كان فهمي خطأ أعد كتابة الجملة بتوضيح أكثر.', 'It opens the filled form with the entry; check it and press Record. If I got it wrong, rewrite the sentence more clearly.')}</div>`;
  }

  /* ----- Claude (published page): free questions, harder sentences, with the page's tools ----- */
  function mazenRules() {
    const E = S.ledger(), m = S.sums(E, null, null), ist = S.incomeStatement(E, null, null);
    const tb = S.trialBalance(E, null, 'post').rows.map(r => `${r.a.code} ${r.a.ar}: ${r.dr ? 'Dr ' + r.dr : 'Cr ' + r.cr}`).join('\n') || '—';
    const recent = E.slice(-25).reverse().map(e => `${e.ref} ${e.date} ${descText(e.desc)} :: ` + e.lines.map(l => `${l.acc} ${+l.dr ? 'Dr ' + l.dr : 'Cr ' + l.cr}`).join(', ')).join('\n') || '—';
    const people = S.state.contacts.map(c => `${c.kind === 'customer' ? 'customer' : 'supplier'}: ${tx(c.name)} (balance ${S.contactBalance(c.id, c.kind)})`).join('\n') || '—';
    return `You are "مازن" (Mazen), the assistant built into an Arabic accounting web app ("نظام المحاسبة") made for a Saudi university course "مبادئ المحاسبة والتقارير": double entry, accrual basis, perpetual inventory, no VAT, one cash account "النقدية" (1101). Reply in the user's language (Arabic unless they write English), short and practical: at most 8 short lines of plain text, no tables, no headings. Never invent figures: use only the data below or your tools.

How the app works:
- Menu: الرئيسية: لوحة التحكم (figures, quick buttons, balance status, accounting cycle checklist, chart)، العمليات (a log of everything recorded, edited or cancelled, with Edit buttons)، الأصول والالتزامات (asset register with sell, loans and notes, prepaid/unearned schedules)، المعادلة المحاسبية. التسجيل اليومي: الفواتير (sales and revenue)، المشتريات والمصروفات، قيود اليومية، العملاء والموردون (statements of account)، النقدية ورأس المال، المخزون وتكلفته. نهاية الفترة والتقارير: التسويات والإقفال، التقارير المالية. At the bottom: الشركات، الإعدادات (closing method, accounting period, backups, sample companies)، المساعدة، دليل الحسابات. Top bar: search (whole system), period menu, English button, «+ عملية جديدة». Every main page has «طباعة / PDF»; a «؟» next to titles explains the section.
- When the user asks where something is, name the page and the button exactly. When the user describes a transaction in loose words, first restate briefly what you understood (operation, account, amount, settlement, discount terms, life, salvage, who) and what is missing, then call prepare_operation.
- Every company starts on 1 January ${FY()} with its capital (Dr cash, Cr capital). Accounting period: ${PER().start} to ${PER().end} (changeable in Settings, at most 12 months). Periods at the top: its four quarters or all periods.
- Closing method (${S.closeMethod() === 'summary' ? 'currently Income Summary' : 'currently retained earnings'}): Income Summary method = close revenues to Income Summary (3401), expenses to Income Summary, Income Summary to Capital, drawings (3301) straight to Capital. The other method closes to retained earnings (3201). The closing section shows temporary vs permanent accounts and a post-closing trial balance preview.
- Pages «المعادلة المحاسبية» (transaction analysis exercise + effect of entries) and «المخزون وتكلفته» (perpetual inventory card: FIFO, moving average, LIFO; comparison; lower of cost or market write-down Dr 5001 Cr 1150). Sample companies can be created from the Companies page or Settings.
- Dashboard buttons: بيع / إيراد، شراء / مصروف، تحصيل من عميل، سداد لمورد، مردودات ومسموحات، تحصيل المستحقات، التوزيعات، عمليات أخرى (loans, advances, opening balances, asset sale, manual entry…). Every form builds the journal entry automatically and shows it before «تسجيل». New customer/supplier names are added automatically.
- Settlement: cash, on account, part now, in instalments (down payment, number of instalments, months between them, first date; each instalment is tracked when due), by note. Early-payment discount terms (e.g. 2% within 10 days) are set when "on account" is chosen and are applied automatically when collected/paid within the period (discount allowed / earned). Shipping is one field next to the amount. Trade discounts are not recorded.
- Any entry can be edited with its Edit button (journal, sales, purchases, operations pages): amount, date, description, accounts. Documents can be cancelled with a reversing entry; manual entries reversed.
- Period end (التسويات والإقفال): automatic adjustments (depreciation, prepaid, unearned, interest), manual adjusting entries, closing entries, error check. Every statement says whether it balances. Reports can be printed or exported to PDF or Excel («طباعة التقرير / PDF / Excel»).
- A cash payment can never exceed the cash available. Any entry can be deleted (Delete button next to Edit; permanent, noted in the operations log) unless the period is closed.
- The course (the professor's slides, Harrison / Horngren Arabic edition): accounting = information system; users internal / external; four statements; qualitative characteristics (relevance: predictive, confirmatory, materiality; faithful representation: complete, neutral, free from error; enhancing: comparability, verifiability, timeliness, understandability); assumptions: accrual basis, going concern, entity, periodicity; constraint: cost. Debit-nature: assets, expenses, drawings; credit-nature: liabilities, capital, revenue. Cycle: journal → ledger (T-account, right side debit) → trial balance → adjustments (accrued / prepaid; never cash) → adjusted trial balance / worksheet → statements and closing (in the slides closing goes to retained earnings). Merchandising, perpetual inventory: purchases, freight-in, purchase returns / allowances and the discount earned all go to Inventory; a sale is two entries (revenue at price, cost of goods sold at cost); freight-out is an expense; sales returns two entries, allowances one; the cash discount allowed is a debit; terms like 10/10 n/30; the trade discount is never recorded (record the net amount: 20,000 − 10% = 18,000). Net sales, net purchases, COGS = opening + net purchases − closing, gross profit. When asked for an entry, give it as «من حـ/ … إلى حـ/ …» and explain each side by the account's nature.
${mz.tools ? `Tools: when the user describes a transaction to record, call prepare_operation once (the app opens the filled form; tell the user to check it and press «تسجيل» — never say it is recorded). To change an entry call open_edit with its reference. To check the books call review_books, then explain the problems and how to fix them. To look up entries call find_entries.` : `You cannot act in the app: tell the user exactly which button or page to use.`}

Company data (today ${U.today()}):
Company: ${tx(S.state.org)}. Cash ${S.balOf('1101', m)}; capital ${S.balOf('3101', m)}; revenue ${ist.totalRev}; expenses ${ist.totalExp}; net ${ist.net}; receivables ${S.balOf('1201', m)}; payables ${S.balOf('2101', m)}; inventory ${S.balOf('1150', m)}.
Customers and suppliers:
${people}
Trial balance:
${tb}
Latest entries (newest first):
${recent}`;
  }
  function mazenTools(userText) {
    const str = { type: 'string' }, num = { type: 'number' };
    return [
      { name: 'prepare_operation', description: 'Open the app form for a transaction, filled in, so the user can check its automatic journal entry and press «تسجيل». Returns whether the form opened.',
        inputSchema: { type: 'object', required: ['op'], properties: {
          op: { type: 'string', enum: ['purchase', 'sale', 'collect', 'pay', 'return', 'accrual', 'capital', 'loan', 'repayLoan', 'drawings', 'sellAsset'] },
          type: { type: 'string', description: 'purchase: expense|goods|asset|supplies|prepaid; sale: service|goods' }, account: { type: 'string', description: 'chart code' },
          amount: num, cost: num, tradePct: num, freight: num, method: { type: 'string', enum: ['cash', 'credit', 'partial', 'install', 'note', 'accrued'] }, paidNow: { type: 'number', description: 'part paid now, or the down payment for instalments' }, planN: { type: 'number', description: 'number of instalments' }, planEvery: { type: 'number', description: 'months between instalments' },
          party: str, date: { type: 'string', description: 'YYYY-MM-DD' }, desc: str, life: num, salvage: num, months: num, discPct: num, discDays: num, netDays: num, noteDue: str, rate: num,
          side: { type: 'string', description: 'return: purchase|sale; accrual: collect|pay' }, returns: num, allowances: num, settle: { type: 'string', enum: ['account', 'cash'] }, acc: str } },
        execute: input => {
          const op = aiCleanOp(input || {}, userText);
          if (!op) throw new Error('Unknown operation');
          const msg = mzDoOp(op);
          if (!modal.open) throw new Error(mzText(msg));
          return 'The form is open with the entry; the user will check it and press «تسجيل».';
        } },
      { name: 'open_edit', description: 'Open the edit form of an existing entry by its reference (JE-0001, INV-2026-0001, EXP-0001), optionally pre-filled with a new amount, date (YYYY-MM-DD) or description. The user saves it.',
        inputSchema: { type: 'object', required: ['ref'], properties: { ref: str, amount: num, date: str, desc: str } },
        execute: input => {
          const eid = refToEntry(String(input.ref || ''));
          if (!eid) throw new Error('No entry with that reference');
          editEntry(eid, { amount: +input.amount > 0 ? +input.amount : undefined, date: /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || '')) ? String(input.date) : undefined, desc: input.desc ? String(input.desc).slice(0, 200) : undefined });
          if (!modal.open) throw new Error('This entry cannot be edited');
          return 'The edit form is open; the user will save it.';
        } },
      { name: 'review_books', description: 'Run the automatic checks on the books and on every entry. Returns the problems found, with entry references.',
        execute: () => mzReview().slice(0, 40).map(x => ({ severity: x.sev, ref: x.ref || '', problem: x.ar })) },
      { name: 'find_entries', description: 'Search the journal by words, reference, account code or amount. Returns up to 15 entries with their lines.',
        inputSchema: { type: 'object', properties: { query: str } },
        execute: input => findEntries(String((input && input.query) || '')).slice(0, 15).map(entryBrief) },
    ];
  }
  async function mazenClaude(text) {
    mz.busy = true; mz.ctl = new AbortController();
    const id = mzPush('mz', `<span class="muted">${L2('مازن يفكر…', 'Mazen is thinking…')}</span>`, '');
    if (mz.tools == null) { try { const lim = await sampler.limits(); mz.tools = !!(lim && lim.tools); } catch (e) { mz.tools = false; } }
    // the conversation so far (the instructions are a leading user turn; the list ends on the new message)
    const turns = mz.msgs.filter(x => x.id !== id && x.text).slice(-12).map(x => ({ role: x.who === 'me' ? 'user' : 'assistant', content: x.text }));
    while (turns.length && turns[0].role !== 'user') turns.shift();
    const opts = { cache: false, modelTier: 'quick', signal: mz.ctl.signal, onText: ({ text: t2 }) => mzUpdate(id, t2) };
    if (mz.tools) opts.tools = mazenTools(text);
    try {
      const r = await sampler([{ role: 'user', content: mazenRules() }, ...turns], opts);
      mzUpdate(id, r.text + (r.truncated ? '\n…' : ''), true);
    } catch (e) {
      if (e && e.code === 'cancelled') mzUpdate(id, (e.text || '') + '\n' + L2('(أُوقف)', '(stopped)'), true);
      else {
        aiOff(e);
        const local = mazenLocal(text);
        const fallback = local && local.html ? local.html : local && local.op ? mzDoOp(local.op) : '';
        const m = mz.msgs.find(x => x.id === id);
        if (m) { m.html = (e && e.text ? mzFormat(e.text) + '<br>' : '') + (fallback || esc(aiErrText(e))); m.text = mzText(m.html); }
      }
    }
    mz.busy = false; mz.ctl = null; mzPaint();
  }
  async function mzSend(text) {
    text = String(text || '').trim();
    if (!text || mz.busy) return;
    if (!S.current) return;
    mzPush('me', esc(text));
    let local = null;
    try { local = mazenLocal(text); } catch (ex) { if (!ex.user) throw ex; mzPush('mz', esc(tx(ex.user))); return; }
    if (local && local.op && (local.sure || !sampler)) { mzPush('mz', opSummary(local.op)); return; }
    if (local && local.html && (local.sure || !sampler)) { mzPush('mz', local.html); return; }
    if (sampler) { await mazenClaude(text); return; }
    mzPush('mz', L2('لم أفهم تماماً. جرّب مثلاً: «اشترينا بضاعة بمبلغ 20000 على الحساب من شركة الأمل»، أو «كيف أسجل التوزيعات؟»، أو «راجع القيود»، أو «عدّل القيد JE-0002 المبلغ 3000».',
      'I did not quite get that. Try e.g. "bought goods for 20000 on account from Al Amal", "how do I record distributions?", "review the entries" or "edit JE-0002 amount 3000".'));
  }
  // Mazen's controls
  document.addEventListener('click', e => {
    if (e.target.closest('#mazenFab')) { setMazen(true); return; }
    const c = e.target.closest('[data-mz]');
    if (c) {
      const k = c.dataset.mz;
      if (k === 'close') setMazen(false);
      if (k === 'clear') { mz.msgs = []; mz.acts = {}; mzPaint(); }
      if (k === 'stop' && mz.ctl) mz.ctl.abort();
      return;
    }
    const s = e.target.closest('[data-mz-sugg]');
    if (s) { mzSend(s.textContent); return; }
    const a = e.target.closest('[data-mz-act]');
    if (a && mz.acts[a.dataset.mzAct]) { try { mz.acts[a.dataset.mzAct](); } catch (ex) { if (!ex.user) throw ex; toast(tx(ex.user)); } }
  });
  document.addEventListener('submit', e => {
    if (e.target.id !== 'mzForm') return;
    e.preventDefault();
    const ta = $('mzText'), v = ta.value;
    ta.value = '';
    mzSend(v);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'mzText') { e.preventDefault(); $('mzForm').requestSubmit(); }
  });

  /* ---------- Toast ---------- */
  let toastTimer;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /* ==========================================================
     EVENTS
     ========================================================== */
  const del = kind => id => askConfirm(t('confirm.delete'), () => { S.remove(kind, id); toast(t('deleted')); });
  /** Cancel a posted item with a reversing entry on a chosen date (the original stays on record). */
  const cancelWith = (title, msg, run) => id => openModal({
    title, submit: L2('تسجيل القيد العكسي', 'Record reversing entry'),
    body: `<p style="margin:0 0 12px;line-height:1.8">${esc(msg)}</p><div class="form-grid">${fld(L2('تاريخ القيد العكسي', 'Reversal date'), inp('date', 'date', U.today(), 'required'))}</div>`,
    handler: fd => { run(id, fd.get('date')); toast(L2('تم تسجيل القيد العكسي', 'Reversing entry recorded')); },
  });
  const setUi = (key, after) => v => { ui[key] = v; if (after) after(v); render(); };
  const ACTIONS = {
    newInvoice: () => saleForm(), newExpense: () => purchaseForm(), newJournal: () => journalForm(),
    qSale: () => saleForm(), qBuy: () => purchaseForm(), qCollect: () => settleForm('customer'), qPay: () => settleForm('supplier'),
    qReturn: () => returnForm(), qAccrual: () => accrualForm(), qDist: () => distributionForm(),
    editEntry: id => editEntry(id), exportReport: () => exportForm(), opFilter: setUi('opFilter'),
    helpQ: id => helpModal(id), printPage: () => pageExportForm(),
    deleteEntry: id => {
      const e = S.ledger().find(x => x.id === id);
      const part = String(id).split(':')[1] || '';
      const whole = /^[ief]$/.test(part);
      const what = e ? `${e.ref} — ${descText(e.desc)} (${fmt(e.lines.reduce((s, l) => s + (+l.dr || 0), 0))})` : id;
      askConfirm(L2(`سيُحذف ${whole ? 'المستند كاملاً مع تحصيلاته أو سداداته' : 'هذا القيد'} نهائياً: ${what}. لا يمكن التراجع، ويبقى ذكره في «العمليات» فقط. إن أردت أن يبقى في السجل استخدم «إلغاء» أو «عكس» بدلاً من الحذف. هل تريد الحذف؟`,
        `This will permanently delete ${whole ? 'the whole document with its settlements' : 'this entry'}: ${what}. It cannot be undone; only the Operations log keeps a note. To keep it on record, cancel or reverse it instead. Delete?`),
        () => { S.deleteEntry(id); toast(L2('تم الحذف', 'Deleted')); });
    },
    // accounting equation (standalone exercise)
    eqTab: setUi('eqTab'), eqCols: () => eqColsForm(),
    eqAddRow: () => {
      const d = eqData(), id = U.uid();
      d.rows.push({ id, desc: '', v: {} });
      S.setTool('eqx', d); render();
      const el = [...view.querySelectorAll('[data-fkey]')].find(x => x.dataset.fkey === 'eq:' + id + ':d'); if (el) el.focus();
    },
    eqDelRow: id => { const d = eqData(); d.rows = d.rows.filter(r => r.id !== id); S.setTool('eqx', d); render(); },
    // inventory card and lower of cost or market
    invAdd: type => invMoveForm(type === 'sell' ? 'sell' : 'buy'),
    invDel: id => { const d = invData(); d.moves = d.moves.filter(x => x.id !== id); S.setTool('inv', d); render(); },
    invSample: () => {
      const go = () => { S.setTool('inv', invSampleData()); toast(L2('حُمّلت بيانات تجريبية في بطاقة المخزون', 'Sample data loaded into the inventory card')); };
      if (S.state.inv && ((S.state.inv.moves || []).length || +(S.state.inv.begin || {}).qty > 0)) askConfirm(L2('ستحل البيانات التجريبية محل بطاقة المخزون الحالية. هل تريد المتابعة؟', 'The sample data will replace the current inventory card. Continue?'), go);
      else { go(); render(); }
    },
    invClear: () => askConfirm(L2('سيتم مسح بطاقة المخزون (لا يمس ذلك القيود). هل تريد المتابعة؟', 'The inventory card will be cleared (entries are not touched). Continue?'), () => { S.setTool('inv', null); toast(t('deleted')); }),
    lcmAdd: () => { const items = lcmItems().map(x => ({ ...x })), id = U.uid(); items.push({ id, name: '', qty: '', cost: '', market: '' }); S.setTool('lcm', { items }); render(); const el = [...view.querySelectorAll('[data-fkey]')].find(x => x.dataset.fkey === 'lcm:' + id + ':n'); if (el) el.focus(); },
    lcmDel: id => { S.setTool('lcm', { items: lcmItems().filter(x => x.id !== id) }); render(); },
    lcmEntry: () => lcmEntryForm(),
    // sample companies and the accounting period
    sample: kind => createSample(kind),
    savePeriod: () => {
      S.setPeriod(($('perStart') || {}).value, ($('perEnd') || {}).value);
      if (!periodOk(period)) period = defaultPeriod();
      renderShell(); render(); toast(t('set.saved'));
    },
    resetPeriod: () => { S.setPeriod(null, null); renderShell(); render(); toast(t('set.saved')); },
    startNew: () => {
      const f = $('newCoForm'); if (!f) return;
      f.hidden = false; $('startNewBtn').hidden = true;
      f.querySelector('[name=coName]').focus();
    },
    cancelNew: () => { const f = $('newCoForm'); if (f) { f.hidden = true; f.reset(); $('startNewBtn').hidden = false; } },
    openCo: id => openCo(id),
    delCo: id => {
      const c = S.companies().find(x => x.id === id); if (!c) return;
      askConfirm(L2('سيتم حذف الشركة «' + c.name + '» وكل بياناتها نهائياً، ولا يمكن التراجع. صدّر نسخة احتياطية أولاً إن احتجتها.', 'The company "' + c.name + '" and all its data will be deleted permanently. Export a backup first if you need it.'),
        () => { S.deleteCompany(id); toast(t('deleted')); });
    },
    langToggle: () => $('langBtn').click(),
    themeToggle: () => $('themeBtn').click(),
    opening: () => openingForm(),
    capital: () => capitalForm(), newAccount: accountForm, newContact: contactForm, transfer: transferForm,
    collect: id => { const i = S.state.invoices.find(x => x.id === id); if (i && i.customerId) settleForm('customer', i.customerId, id); },
    pay: id => { const e = S.state.expenses.find(x => x.id === id); if (!e) return; if (e.supplierId && ['2101', '2102', '2502'].includes(e.liab || '2101')) settleForm('supplier', e.supplierId, id); else payForm(id); },
    collectFrom: id => settleForm('customer', id), payTo: id => settleForm('supplier', id),
    statement: id => { const c = contact(id); if (c) statementModal(id, c.kind); },
    registerAsset: registerAssetForm, sellAsset: id => sellAssetForm(id), repayLoan: id => repayLoanForm(id), spread: type => spreadForm(type),
    recordAuto: () => {
      const picks = [...view.querySelectorAll('.auto-pick:checked')].map(x => x.value);
      if (!picks.length) { toast(L2('حدد تسوية واحدة على الأقل', 'Select at least one adjustment')); return; }
      const list = S.recordAuto(closeDefault(), picks);
      toast(L2('سُجلت ', 'Recorded ') + list.length + L2(' تسوية', ' adjustments'));
      render();
    },
    aiReview: () => { aiReview(); },
    tplChooser, tpl: tplForm, closeRecord: recordClosing,
    voidInvoice: cancelWith(L2('إلغاء فاتورة', 'Cancel invoice'), L2('تبقى الفاتورة وقيودها في السجل، ويُسجل قيد عكسي يلغي أثرها (بما فيه أي تحصيل).', 'The invoice and its entries stay on record; a reversing entry cancels their effect (including any collection).'), (id, d) => S.voidDoc('invoice', id, d)),
    voidExpense: cancelWith(L2('إلغاء مصروف', 'Cancel expense'), L2('يبقى المصروف وقيوده في السجل، ويُسجل قيد عكسي يلغي أثره (بما فيه أي سداد).', 'The expense and its entries stay on record; a reversing entry cancels their effect (including any payment).'), (id, d) => S.voidDoc('expense', id, d)),
    reverseJournal: cancelWith(L2('عكس قيد', 'Reverse entry'), L2('يبقى القيد في السجل، ويُسجل قيد معاكس له بنفس المبالغ.', 'The entry stays on record; an opposite entry with the same amounts is recorded.'), (id, d) => S.reverseJournal(id, d)),
    delContact: del('contact'), delAccount: del('account'),
    invFilter: setUi('invFilter'), expFilter: setUi('expFilter'), jeFilter: setUi('jeFilter'), ctTab: setUi('ctTab'),
    repTab: v => { ui.repTab = v; try { history.replaceState(null, '', '#reports/' + v); } catch (e) { /* ignore */ } render(); },
    tbMode: setUi('tbMode'), ledgerView: setUi('ledgerView'),
    chartToggle: () => { ui.chartTable = !ui.chartTable; render(); },
    print: () => window.print(),
    export: () => {
      const data = JSON.stringify(S.state, null, 2), filename = 'accounting-backup-' + U.today() + '.json';
      if (downloads) {
        downloads.save({ filename, data }).catch(err => {
          if (err && err.code !== 'declined') toast(L2('تعذّر حفظ الملف هنا؛ افتح الموقع من متصفح الكمبيوتر.', 'Could not save the file here; open the site in a computer browser.'));
        });
        return;
      }
      const blob = new Blob([data], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
    import: () => $('importFile').click(),
    clear: () => askConfirm(t('set.confirmClear'), () => { S.clear(); renderShell(); toast(t('deleted')); }),
  };

  // the entry agent (on the page or in the operations window)
  document.addEventListener('click', e => {
    const go = e.target.closest('[data-agent-go]');
    if (go) { e.preventDefault(); agentRun(go.closest('.agent')); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey || !e.target.closest('.agent textarea')) return;
    e.preventDefault();
    agentRun(e.target.closest('.agent'));
  });
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el || el.closest('#modal')) return;
    const fn = ACTIONS[el.dataset.action];
    if (fn) {
      e.preventDefault();
      try { fn(el.dataset.id); } catch (ex) { if (!ex.user) throw ex; toast(tx(ex.user)); }
    }
  });
  view.addEventListener('change', e => {
    const el = e.target;
    const key = el.dataset.change;
    if (key === 'ledgerAcc') { const c = codeOf(el.value); if (c) { ui.ledgerAcc = c; render(); } }
    if (key === 'bankAcc') { ui.bankAcc = el.value; render(); }
    if (key === 'closeDate') { ui.closeDate = el.value || null; render(); }
    if (el.id === 'autoAll') view.querySelectorAll('.auto-pick').forEach(x => { x.checked = el.checked; });
    if (key === 'discEarned') { S.setSetting('discEarned', el.value); toast(t('set.saved')); }
    try {
      if (key === 'closeMethod') { S.setCloseMethod(el.value); toast(t('set.saved')); render(); }
      // inventory card settings
      if (['invMethod', 'invItem', 'invBeginQ', 'invBeginC'].includes(key)) {
        const d = invData();
        if (key === 'invMethod') d.method = el.value;
        if (key === 'invItem') d.item = el.value.trim();
        if (key === 'invBeginQ') d.begin.qty = Math.max(0, +el.value || 0);
        if (key === 'invBeginC') d.begin.cost = Math.max(0, +el.value || 0);
        S.setTool('inv', d);
        if (key === 'invMethod') render(); else renderKeep();
      }
      // the equation exercise and the lower-of-cost-or-market items are saved as they are typed
      if (el.dataset.eq) {
        const d = eqData(), row = d.rows.find(x => x.id === el.dataset.row);
        if (row) {
          if (el.dataset.eq === 'desc') row.desc = el.value;
          else { row.v = row.v || {}; if (el.value === '') delete row.v[el.dataset.col]; else row.v[el.dataset.col] = U.r2(+el.value || 0); }
          S.setTool('eqx', d); renderKeep();
        }
      }
      if (el.dataset.lcm) {
        const items = lcmItems().map(x => ({ ...x })), it = items.find(x => x.id === el.dataset.id);
        if (it) { const f = el.dataset.lcm; it[f] = f === 'name' ? el.value : (el.value === '' ? '' : Math.max(0, +el.value || 0)); S.setTool('lcm', { items }); renderKeep(); }
      }
    } catch (ex) { if (!ex.user) throw ex; toast(tx(ex.user)); render(); }
    if (el.id === 'importFile' && el.files[0]) {
      const fr = new FileReader();
      fr.onload = () => {
        try { S.importJSON(JSON.parse(fr.result)); renderShell(); render(); toast(t('set.imported')); }
        catch (err) { toast(t('set.importErr')); }
      };
      fr.readAsText(el.files[0]);
    }
  });
  view.addEventListener('submit', e => {
    if (e.target.id === 'newCoForm') {
      e.preventDefault();
      const fd = new FormData(e.target), errEl = $('newCoErr');
      const name = (fd.get('coName') || '').trim(), capital = +fd.get('coCapital');
      if (!name) { errEl.textContent = L2('اكتب اسم الشركة', 'Enter the company name'); return; }
      if (!(capital > 0)) { errEl.textContent = L2('أدخل رأس المال المستثمر في بداية الشركة', 'Enter the capital invested at the start'); return; }
      try { S.createCompany(name, { capital }); }
      catch (ex) { if (!ex.user) throw ex; errEl.textContent = tx(ex.user); return; }
      ui.ai = null; ui.closeDate = null;
      renderShell();
      if (location.hash === '#dashboard') render(); else location.hash = '#dashboard';
      return;
    }
    if (e.target.id !== 'orgForm') return;
    e.preventDefault();
    const fd = new FormData(e.target);
    const ar = (fd.get('ar') || '').trim(), en = (fd.get('en') || '').trim();
    if (!ar && !en) return;
    S.setOrg({ ar: ar || en, en: en || ar });
    renderShell(); render(); toast(t('set.saved'));
  });

  $('newInvoiceBtn').addEventListener('click', () => {
    const { route } = parseHash();
    if (route === 'invoices') saleForm();
    else if (route === 'expenses') purchaseForm();
    else if (route === 'journal') journalForm();
    else opsChooser();
  });
  $('themeBtn').addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    pref.set('uniacc.theme', theme);
    applyTheme();
    renderShell(); render();
  });
  $('langBtn').addEventListener('click', () => {
    lang = lang === 'ar' ? 'en' : 'ar';
    pref.set('uniacc.lang', lang);
    renderShell(); render();
  });
  $('periodSelect').addEventListener('change', e => {
    period = e.target.value;
    pref.set('uniacc.period', period);
    ui.closeDate = null;
    render();
  });
  /* ---------- Search everywhere: filters the current page and lists matches from the whole system ---------- */
  const searchPanel = document.createElement('div');
  searchPanel.className = 'search-panel';
  searchPanel.hidden = true;
  $('searchInput').closest('.search').appendChild(searchPanel);
  let pendingQ = null;
  function globalResults(q) {
    q = q.toLowerCase();
    const R = [], hit = (...xs) => xs.some(x => String(x == null ? '' : x).toLowerCase().includes(q));
    const G = { op: L2('العمليات', 'Operations'), inv: t('nav.invoices'), exp: t('nav.expenses'), je: t('nav.journal'), ct: t('nav.contacts'), acc: t('nav.accounts'), as: L2('سجل الأصول', 'Asset register') };
    opsList().forEach(c => c.items.forEach(it => { if (hit(it[1])) R.push({ g: G.op, t: it[1], run: it[2] }); }));
    S.state.invoices.forEach(i => { if (hit(i.number, contactName(i.customerId), tx(i.desc), i.amount)) R.push({ g: G.inv, t: i.number + ' — ' + contactName(i.customerId), s: tx(i.desc), href: '#invoices', q: i.number }); });
    S.state.expenses.forEach(e => { if (hit(e.number, contactName(e.supplierId), tx(e.desc), e.amount)) R.push({ g: G.exp, t: e.number + ' — ' + tx(e.desc), s: e.supplierId ? contactName(e.supplierId) : '', href: '#expenses', q: e.number }); });
    S.state.journals.forEach(j => { if (hit(j.number, tx(j.desc), descText(j.desc))) R.push({ g: G.je, t: j.number + ' — ' + descText(j.desc), s: j.date, href: '#journal', q: j.number }); });
    S.state.contacts.forEach(c => { if (hit(tx(c.name), c.phone, c.email)) R.push({ g: G.ct, t: tx(c.name), s: t('kind.' + c.kind), href: '#contacts', q: tx(c.name), tab: c.kind }); });
    S.state.accounts.forEach(a => { if (hit(a.code, a.ar, a.en)) R.push({ g: G.acc, t: accName(a.code), s: t('type.' + a.type), href: '#reports/ledger', ledger: a.code }); });
    S.state.schedules.filter(s => s.type === 'depr').forEach(s => { if (hit(s.name)) R.push({ g: G.as, t: s.name, s: accLabel(s.acc), href: '#position' }); });
    return R.slice(0, 40);
  }
  let searchHits = [];
  function showSearch() {
    const q = $('searchInput').value.trim();
    if (q.length < 2) { searchPanel.hidden = true; return; }
    searchHits = globalResults(q);
    let lastG = '';
    searchPanel.innerHTML = searchHits.length ? searchHits.map((r, i) => {
      const head = r.g !== lastG ? `<div class="sp-group">${esc(r.g)}</div>` : '';
      lastG = r.g;
      return head + `<button type="button" class="sp-item" data-hit="${i}"><span>${esc(r.t)}</span>${r.s ? `<small>${esc(r.s)}</small>` : ''}</button>`;
    }).join('') : `<div class="sp-empty">${L2('لا نتائج', 'No results')}</div>`;
    searchPanel.hidden = false;
  }
  searchPanel.addEventListener('mousedown', e => e.preventDefault());
  searchPanel.addEventListener('click', e => {
    const x = e.target.closest('[data-hit]'); if (!x) return;
    const r = searchHits[+x.dataset.hit];
    searchPanel.hidden = true;
    if (r.run) { $('searchInput').value = ''; try { r.run(); } catch (ex) { if (!ex.user) throw ex; toast(tx(ex.user)); } return; }
    if (r.tab) ui.ctTab = r.tab;
    if (r.ledger) { ui.ledgerAcc = r.ledger; ui.repTab = 'ledger'; }
    pendingQ = r.q || '';
    if (location.hash === r.href) { $('searchInput').value = pendingQ; pendingQ = null; render(); }
    else location.hash = r.href;
  });
  $('searchInput').addEventListener('input', () => { applySearch(); showSearch(); });
  $('searchInput').addEventListener('focus', showSearch);
  $('searchInput').addEventListener('blur', () => { setTimeout(() => { searchPanel.hidden = true; }, 150); });
  $('searchInput').addEventListener('keydown', e => {
    if (e.key === 'Escape') { searchPanel.hidden = true; }
    if (e.key === 'Enter') { const first = searchPanel.querySelector('[data-hit]'); if (first && !searchPanel.hidden) first.click(); }
  });
  window.addEventListener('hashchange', () => { $('searchInput').value = pendingQ || ''; pendingQ = null; render(); window.scrollTo(0, 0); });

  renderShell();
  render();

  /* ---------- Published page: online saving + file downloads ---------- */
  let downloads = null;
  if (window.claude && typeof window.claude.use === 'function') {
    window.claude.use('downloads').then(d => { downloads = d; }).catch(() => {});
    // AI features appear only where Claude can be asked (the published page)
    window.claude.use('sample').then(f => {
      sampler = f || null;
      if (sampler) { document.documentElement.classList.add('ai-on'); const st = $('mzStatus'); if (st) st.textContent = mzStatus(); }
    }).catch(() => {});
  }
  S.connectRemote(
    () => { if (!modal.open) { renderShell(); render(); } else { renderShell(); } },
    () => { const n = $('syncNote'); if (n) n.textContent = storageNote(); },
  );
})();
