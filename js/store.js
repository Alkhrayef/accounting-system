/* ==========================================================
   Data store + accounting engine
   - Everything is saved in the browser (localStorage); on the published
     page it is also saved online (see connectRemote).
   - Invoices (sales) and expenses (purchases & expenses) are "source
     documents". The engine turns them into double-entry journal entries
     automatically, and adds the manual / adjusting / closing entries.
     All reports read from that one ledger.
   - Schedules (fixed assets, prepaid expenses, unearned revenue, interest on
     notes and loans) drive the automatic adjusting entries.
   ========================================================== */
(function () {
  const STORE_KEY = 'uniacc.v1';
  const VERSION = 4;

  /* ---------- Chart of accounts ----------
     type:  asset | liability | equity | revenue | expense
     group: current | noncurrent (assets & liabilities only)
     contra: the account reduces its section (normal side is reversed) */
  const A = (code, type, group, ar, en, extra) => Object.assign({ code, type, group, ar, en }, extra || {});
  const DEFAULT_ACCOUNTS = [
    // Current assets
    // one cash account (the bank account was removed at the user's request; old books merge into it)
    A('1101', 'asset', 'current', 'النقدية', 'Cash'),
    A('1150', 'asset', 'current', 'المخزون', 'Inventory'),
    A('1201', 'asset', 'current', 'المدينون (العملاء)', 'Debtors (customers)'),
    A('1202', 'asset', 'current', 'أوراق القبض', 'Notes receivable'),
    A('1203', 'asset', 'current', 'إيرادات مستحقة', 'Accrued revenue'),
    A('1204', 'asset', 'current', 'فوائد مستحقة القبض', 'Interest receivable'),
    A('1401', 'asset', 'current', 'مصروفات مقدمة', 'Prepaid expenses'),
    A('1402', 'asset', 'current', 'المهمات', 'Supplies'),
    A('1403', 'asset', 'current', 'دفعات مقدمة للموردين', 'Advances to suppliers'),
    A('1404', 'asset', 'current', 'إيجار مدفوع مقدماً', 'Prepaid rent'),
    A('1405', 'asset', 'current', 'تأمين مدفوع مقدماً', 'Prepaid insurance'),
    // Non-current assets
    A('1501', 'asset', 'noncurrent', 'الأثاث', 'Furniture'),
    A('1502', 'asset', 'noncurrent', 'مجمع إهلاك الأثاث', 'Accumulated depreciation – furniture', { contra: true }),
    A('1511', 'asset', 'noncurrent', 'المباني', 'Buildings'),
    A('1512', 'asset', 'noncurrent', 'مجمع إهلاك المباني', 'Accumulated depreciation – buildings', { contra: true }),
    A('1521', 'asset', 'noncurrent', 'السيارات', 'Vehicles'),
    A('1522', 'asset', 'noncurrent', 'مجمع إهلاك السيارات', 'Accumulated depreciation – vehicles', { contra: true }),
    A('1531', 'asset', 'noncurrent', 'الأراضي', 'Land'),
    A('1541', 'asset', 'noncurrent', 'الآلات والمعدات', 'Machinery & equipment'),
    A('1542', 'asset', 'noncurrent', 'مجمع إهلاك الآلات والمعدات', 'Accumulated depreciation – machinery & equipment', { contra: true }),
    A('1601', 'asset', 'noncurrent', 'الأصول غير الملموسة', 'Intangible assets'),
    A('1701', 'asset', 'noncurrent', 'الاستثمارات طويلة الأجل', 'Long-term investments'),
    // Current liabilities
    A('2101', 'liability', 'current', 'الدائنون (الموردون)', 'Creditors (suppliers)'),
    A('2102', 'liability', 'current', 'أوراق الدفع قصيرة الأجل', 'Short-term notes payable'),
    A('2103', 'liability', 'current', 'القروض قصيرة الأجل', 'Short-term loans'),
    A('2301', 'liability', 'current', 'رواتب مستحقة', 'Accrued salaries'),
    A('2302', 'liability', 'current', 'مصروفات مستحقة', 'Accrued expenses'),
    A('2303', 'liability', 'current', 'فوائد مستحقة الدفع', 'Interest payable'),
    A('2401', 'liability', 'current', 'إيراد مقدم (غير مكتسب)', 'Unearned revenue'),
    // Non-current liabilities
    A('2501', 'liability', 'noncurrent', 'القروض طويلة الأجل', 'Long-term loans'),
    A('2502', 'liability', 'noncurrent', 'أوراق الدفع طويلة الأجل', 'Long-term notes payable'),
    // Equity
    A('3101', 'equity', null, 'رأس المال', 'Capital'),
    A('3201', 'equity', null, 'الأرباح المبقاة', 'Retained earnings'),
    A('3301', 'equity', null, 'التوزيعات (المسحوبات)', 'Distributions (drawings)', { contra: true }),
    // temporary: revenues and expenses pass through it when the books are closed (sole proprietorship)
    A('3401', 'equity', null, 'ملخص الدخل', 'Income Summary'),
    // Revenue
    A('4101', 'revenue', null, 'إيراد الخدمات', 'Service revenue'),
    A('4501', 'revenue', null, 'إيراد المبيعات', 'Sales revenue'),
    A('4502', 'revenue', null, 'مردودات ومسموحات المبيعات', 'Sales returns & allowances', { contra: true }),
    A('4503', 'revenue', null, 'الخصم النقدي المسموح به', 'Sales (cash) discounts allowed', { contra: true }),
    A('4601', 'revenue', null, 'إيراد الفوائد', 'Interest revenue'),
    A('4602', 'revenue', null, 'إيراد الإيجار', 'Rent revenue'),
    A('4603', 'revenue', null, 'أرباح بيع الأصول', 'Gain on sale of assets'),
    A('4604', 'revenue', null, 'الخصم النقدي المكتسب', 'Purchase (cash) discounts earned'),
    // Expenses
    A('5001', 'expense', null, 'تكلفة البضاعة المباعة', 'Cost of goods sold'),
    A('5101', 'expense', null, 'مصروف الرواتب', 'Salaries expense'),
    A('5201', 'expense', null, 'مصروف الخدمات (المياه والكهرباء)', 'Utilities expense (water & electricity)'),
    A('5301', 'expense', null, 'مصروف الصيانة', 'Maintenance expense'),
    A('5401', 'expense', null, 'مصروف المهمات المستخدمة', 'Supplies used expense'),
    A('5501', 'expense', null, 'مصروف الإيجار', 'Rent expense'),
    A('5601', 'expense', null, 'مصروف الإهلاك', 'Depreciation expense'),
    A('5602', 'expense', null, 'مصروف إهلاك الأثاث', 'Depreciation expense – furniture'),
    A('5603', 'expense', null, 'مصروف إهلاك المباني', 'Depreciation expense – buildings'),
    A('5604', 'expense', null, 'مصروف إهلاك السيارات', 'Depreciation expense – vehicles'),
    A('5605', 'expense', null, 'مصروف إهلاك الآلات والمعدات', 'Depreciation expense – machinery & equipment'),
    A('5702', 'expense', null, 'مصروف التأمين', 'Insurance expense'),
    A('5703', 'expense', null, 'مصروف الإعلان', 'Advertising expense'),
    A('5704', 'expense', null, 'مصروف الفوائد', 'Interest expense'),
    A('5705', 'expense', null, 'مصروف النقل للخارج', 'Freight-out expense'),
    A('5706', 'expense', null, 'خسائر بيع الأصول', 'Loss on sale of assets'),
    A('5707', 'expense', null, 'مصروفات متنوعة', 'Miscellaneous expenses'),
  ];
  /** Fixed asset → its accumulated depreciation account. */
  const ACCUM_OF = { '1501': '1502', '1511': '1512', '1521': '1522', '1541': '1542' };
  /** Fixed asset → its own depreciation expense account. */
  const DEPR_EXP_OF = { '1501': '5602', '1511': '5603', '1521': '5604', '1541': '5605' };
  const DEPR_EXP_CODES = ['5601', '5602', '5603', '5604', '5605'];
  /** Prepaid asset accounts; rent and insurance paid in advance have their own. */
  const PREPAID_ACCS = ['1401', '1404', '1405'];
  const PREPAID_OF = { '5501': '1404', '5702': '1405' };
  const prepaidFor = expAcc => PREPAID_OF[expAcc] || '1401';
  /** Temporary accounts: closed at the end of every period. */
  const isTemp = a => !!a && (a.type === 'revenue' || a.type === 'expense' || a.code === '3301' || a.code === '3401');
  /** Expense accounts that normally carry no VAT (salaries, depreciation, interest). */
  const NO_VAT_EXP = ['5101', '5601', '5704'];
  const VAT_STD = 15;
  /** Accounts that belong to a customer / supplier, and where their advances sit. */
  const CONTACT_ACCS = { customer: ['1201', '1202'], supplier: ['2101', '2102', '2502'] };
  const ADVANCE_ACC = { customer: '2401', supplier: '1403' };
  const NOTE_ACCS = ['1202', '2102', '2502'];

  /** A rule the user broke: carries a bilingual message the forms show as-is. */
  function fail(ar, en) { const e = new Error(en); e.user = { ar, en }; throw e; }
  const SYSTEM_CODES = new Set(DEFAULT_ACCOUNTS.map(a => a.code));
  const TYPES = ['asset', 'liability', 'equity', 'revenue', 'expense'];
  const CASH_CODES = ['1101', '1102'];

  /* ---------- Small helpers ---------- */
  const pad = n => String(n).padStart(2, '0');
  const pad4 = n => String(n).padStart(4, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const addMonths = (s, n) => {
    const d = parse(s), day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return iso(d);
  };
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  /** Months from `a` to `b` (both days included), rounded to the nearest month. */
  const monthsBetween = (a, b) => (!a || !b || b < a) ? 0 : Math.max(0, Math.round((daysBetween(a, b) + 1) / (365 / 12)));
  const today = () => iso(new Date());
  const r2 = n => Math.round(((+n || 0) + Number.EPSILON) * 100) / 100;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const vatOf = (amount, rate) => r2(amount * (rate || 0) / 100);
  const fmtN = n => (+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* ---------- Document math ---------- */
  const cashPart = p => (+p.amount || 0) - (+p.interest || 0);   // the part of a receipt/payment that settles the document
  function invCalc(inv) {
    const vat = vatOf(inv.amount, inv.vatRate), total = r2(inv.amount + vat);
    const rec = inv.receipts || [];
    const collected = r2(rec.reduce((s, r) => s + cashPart(r), 0));
    const initial = r2(rec.filter(r => r.initial).reduce((s, r) => s + (+r.amount || 0), 0));
    // discount = net discount + the output VAT it cancels (both reduce what the customer owes)
    const discountNet = r2(rec.reduce((s, r) => s + (+r.discount || 0), 0));
    const discountVat = r2(rec.reduce((s, r) => s + (+r.discountVat || 0), 0));
    const discount = r2(discountNet + discountVat);
    const due = inv.voided ? 0 : r2(total - collected - discount);
    return { vat, total, collected, initial, discount, discountNet, discountVat, due };
  }
  function expCalc(e) {
    const vat = vatOf(e.amount, e.vatRate), total = r2(e.amount + vat);
    const pays = e.payments || [];
    const paid = r2(pays.reduce((s, p) => s + cashPart(p), 0));
    const initial = r2(pays.filter(p => p.initial).reduce((s, p) => s + (+p.amount || 0), 0));
    const discountNet = r2(pays.reduce((s, p) => s + (+p.discount || 0), 0));
    const discountVat = r2(pays.reduce((s, p) => s + (+p.discountVat || 0), 0));
    const discount = r2(discountNet + discountVat);
    return { vat, total, paid, initial, discount, discountNet, discountVat, due: e.voided ? 0 : r2(total - paid - discount) };
  }
  /**
   * Cash discount on part of a document. `settle` is the part of the balance
   * (VAT included) being cleared; the discount is `pct` % of it, split into the
   * net discount and the VAT it cancels.
   */
  function discountSplit(settle, pct, vatRate) {
    const gross = r2(settle * (pct || 0) / 100);
    const net = r2(gross / (1 + (vatRate || 0) / 100));
    return { gross, net, vat: r2(gross - net), cash: r2(settle - gross) };
  }
  /** Where the unpaid part of an expense is recorded when nothing else is chosen. */
  const liabFor = (account, supplierId) => supplierId ? '2101' : (account === '5101' ? '2301' : '2302');

  /** Cash-discount terms (e.g. 2/10, n/30): the last day the discount applies. */
  function termsInfo(doc) {
    const t = doc && doc.terms;
    if (!t || !(+t.discPct > 0) || !(+t.discDays >= 0)) return null;
    return { pct: +t.discPct, days: +t.discDays, net: +t.netDays || 0, deadline: addDays(doc.date, +t.discDays) };
  }
  /** Discount % that applies automatically when the document is settled on `date`. */
  function autoDiscountPct(doc, date) {
    const ti = termsInfo(doc);
    return ti && !doc.plan && date <= ti.deadline ? ti.pct : 0;
  }

  /** Every company's books start at the beginning of the financial year. */
  const FY = 2026;
  const FY_START = FY + '-01-01';
  function blank() {
    return {
      version: VERSION,
      org: { ar: 'قسم المحاسبة – الجامعة', en: 'University Accounting Section' },
      accounts: DEFAULT_ACCOUNTS.map(a => ({ ...a })),
      contacts: [], invoices: [], expenses: [], journals: [], schedules: [], log: [],
      // closeMethod: 'summary' (Income Summary, then Capital) | 'retained' (straight to retained earnings)
      settings: { discEarned: 'cost', year: FY, closeMethod: 'summary' },
      // tools kept with the company: the equation exercise, the inventory card, lower of cost or market
      eqx: null, inv: null, lcm: null,
      seq: { inv: 0, exp: 0, je: 0 },
    };
  }

  /* ---------- Operations log: every operation recorded, changed or cancelled ---------- */
  const LOG_MAX = 600;
  function logOp(kind, ar, en, extra) {
    if (!Array.isArray(state.log)) state.log = [];
    state.log.push({ id: uid(), at: new Date().toISOString(), kind, ar, en, ...(extra || {}) });
    if (state.log.length > LOG_MAX) state.log.splice(0, state.log.length - LOG_MAX);
  }
  /** Books saved before the log existed: one line per document and entry already there. */
  function seedLog(st) {
    const out = [];
    const total = d => r2((+d.amount || 0) + vatOf(d.amount, d.vatRate));
    const txt = v => v && typeof v === 'object' ? (v.ar || v.en || '') : String(v || '');
    (st.invoices || []).forEach(i => {
      out.push({ kind: 'sale', date: i.date, ref: i.number, amount: total(i), ar: 'بيع / إيراد: ' + txt(i.desc), en: 'Sale / revenue: ' + txt(i.desc), t: 'inv', tid: i.id });
      (i.receipts || []).filter(r => !r.initial).forEach(r => out.push({ kind: 'collect', date: r.date, ref: i.number, amount: r2(r.amount), ar: 'تحصيل من عميل', en: 'Collection', t: 'inv', tid: i.id }));
    });
    (st.expenses || []).forEach(e => {
      out.push({ kind: 'purchase', date: e.date, ref: e.number, amount: total(e), ar: 'شراء / مصروف: ' + txt(e.desc), en: 'Purchase / expense: ' + txt(e.desc), t: 'exp', tid: e.id });
      (e.payments || []).filter(p => !p.initial).forEach(p => out.push({ kind: 'pay', date: p.date, ref: e.number, amount: r2(p.amount), ar: 'سداد لمورد', en: 'Payment', t: 'exp', tid: e.id }));
    });
    (st.journals || []).forEach(j => {
      const kind = j.capital ? 'capital' : j.opening ? 'opening' : j.kind === 'closing' ? 'closing' : j.kind === 'adjusting' ? 'adjust' : 'journal';
      out.push({ kind, date: j.date, ref: j.number, amount: r2(j.lines.reduce((s, l) => s + (+l.dr || 0), 0)), ar: txt(j.desc), en: txt(j.desc), t: 'je', tid: j.id });
    });
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out.slice(-LOG_MAX).map(x => ({ id: uid(), at: null, ...x }));
  }

  /* ---------- Upgrade data saved by earlier versions ---------- */
  function migrate(st) {
    if (!st.version || st.version < 2) {
      (st.invoices || []).forEach(inv => {
        if (!inv.receipts) {
          inv.receipts = [];
          if (inv.paid) inv.receipts.push({ id: uid(), date: inv.paidDate || inv.date, amount: invCalc(inv).total, to: inv.paidTo || '1102' });
        }
        delete inv.paid; delete inv.paidDate; delete inv.paidTo;
      });
      (st.expenses || []).forEach(e => {
        if (!e.payments) {
          const total = expCalc(e).total;
          e.liab = e.via === '2101' ? '2101' : liabFor(e.account, e.supplierId);
          e.payments = [];
          if (e.via && e.via !== '2101') e.payments.push({ id: uid(), date: e.date, amount: total, from: e.via, initial: true });
          else if (e.settled) e.payments.push({ id: uid(), date: e.settledDate || e.date, amount: total, from: e.settledVia || '1102' });
        }
        delete e.via; delete e.settled; delete e.settledDate; delete e.settledVia;
      });
      (st.journals || []).forEach(j => { if (!j.kind) j.kind = 'regular'; });
    }
    st.accounts = st.accounts || [];
    ['contacts', 'invoices', 'expenses', 'journals', 'schedules'].forEach(k => { if (!Array.isArray(st[k])) st[k] = []; });
    if (!Array.isArray(st.log)) st.log = seedLog(st);
    st.settings = Object.assign({ discEarned: 'cost', year: FY }, st.settings || {});
    // books that were already closed into retained earnings keep that method; the others use Income Summary
    if (!['summary', 'retained'].includes(st.settings.closeMethod)) st.settings.closeMethod = st.journals.some(j => j.kind === 'closing') ? 'retained' : 'summary';
    st.seq = Object.assign({ inv: 0, exp: 0, je: 0 }, st.seq || {});
    ['eqx', 'inv', 'lcm'].forEach(k => { if (!st[k] || typeof st[k] !== 'object') st[k] = null; });
    // schedules recorded before the detailed accounts keep the accounts they already used
    const hasAuto = s => st.journals.some(j => j.auto && j.auto.sid === s.id);
    st.schedules.forEach(s => {
      if (s.type === 'depr' && !s.expAcc && hasAuto(s)) s.expAcc = '5601';
      if (s.type === 'interest' && !s.accAcc && (hasAuto(s) || s.settled)) s.accAcc = s.side === 'rev' ? '1203' : '2302';
      if (s.type === 'prepaid' && !s.asset) s.asset = '1401';
    });
    // One cash account: whatever was recorded at the bank (1102) now sits in cash (1101)
    const toCash = v => v === '1102' ? '1101' : v;
    st.journals.forEach(j => j.lines.forEach(l => { l.acc = toCash(l.acc); }));
    st.invoices.forEach(i => { (i.receipts || []).forEach(r => { r.to = toCash(r.to); }); if (i.freight) i.freight.from = toCash(i.freight.from); });
    st.expenses.forEach(e => { (e.payments || []).forEach(p => { p.from = toCash(p.from); }); if (e.freight) e.freight.from = toCash(e.freight.from); });
    // Revenue and expense accounts follow the course: drop the old university-specific ones
    // VAT accounts (1301 / 2201) were removed: they stay only in books that already use them
    const OLD_REV = ['4201', '4301', '4401', '5701', '5801', '1301', '2201', '1102'];
    const used = code => (st.journals || []).some(j => j.lines.some(l => l.acc === code))
      || (st.invoices || []).some(i => i.account === code || (code === '2201' && +i.vatRate > 0))
      || (st.expenses || []).some(e => e.account === code || (code === '1301' && +e.vatRate > 0));
    const remap = (from, to) => {
      (st.journals || []).forEach(j => j.lines.forEach(l => { if (l.acc === from) l.acc = to; }));
      (st.invoices || []).forEach(i => { if (i.account === from) i.account = to; });
    };
    const oldTuition = st.accounts.find(a => a.code === '4101' && a.ar === 'إيرادات الرسوم الدراسية');
    if (oldTuition && used('4101')) {
      // keep tuition data under its own (now custom) code before 4101 becomes service revenue
      const free = ['4199', '4198', '4197'].find(c => !st.accounts.some(a => a.code === c));
      remap('4101', free);
      st.accounts.push({ code: free, type: 'revenue', group: null, ar: oldTuition.ar, en: oldTuition.en });
    }
    // a custom account the user created for service revenue merges into 4101
    st.accounts.filter(a => a.type === 'revenue' && a.code !== '4101' && (a.ar || '').trim() === 'إيراد الخدمات').forEach(a => {
      remap(a.code, '4101');
      st.accounts = st.accounts.filter(x => x !== a);
    });
    // obsolete accounts: removed if unused, kept as custom accounts if they hold data
    st.accounts = st.accounts.filter(a => !OLD_REV.includes(a.code) || used(a.code));
    // Make sure every core account exists with the latest classification
    DEFAULT_ACCOUNTS.forEach(def => {
      const ex = st.accounts.find(a => a.code === def.code);
      if (!ex) st.accounts.push({ ...def });
      else { ex.type = def.type; ex.group = def.group; ex.contra = !!def.contra; ex.ar = def.ar; ex.en = def.en; }
    });
    st.accounts.forEach(a => {
      if ((a.type === 'asset' || a.type === 'liability') && !a.group) a.group = 'current';
    });
    st.accounts.sort((x, y) => x.code.localeCompare(y.code));
    st.version = VERSION;
    return st;
  }

  /* ---------- Persistence: several companies, each with its own book ----------
     In the browser: an index of companies (uniacc.companies) and one key per book
     (uniacc.book.<id>). On the published page the same is kept online, so it shows on
     every device: meta/companies (the list) and ledger/<id> (each book). */
  const OLD_KEY = 'uniacc.v1';
  const INDEX_KEY = 'uniacc.companies';
  const BOOK_KEY = id => 'uniacc.book.' + id;
  const ls = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage full or blocked */ } },
    del: k => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };
  let state;
  let current = null;                                   // id of the open company (null: none open)
  let index = { list: [], deleted: [], last: null };     // list: [{id, name, created}]
  let rev = 0;                      // bumped on every change; the caches below follow it
  const memo = { rev: -1, E: null, open: {} };
  function fresh() { if (memo.rev !== rev) { memo.rev = rev; memo.E = null; memo.open = {}; } }

  const parseBook = raw => { try { const st = raw ? JSON.parse(raw) : null; return st && Array.isArray(st.accounts) ? st : null; } catch (e) { return null; } };
  const nameOf = st => (st && st.org && (st.org.ar || st.org.en)) || '—';
  const indexJson = () => JSON.stringify({ list: index.list, deleted: index.deleted });
  function saveIndex(push) {
    ls.set(INDEX_KEY, JSON.stringify(index));
    if (push !== false) queueRemote('meta/companies', indexJson());
  }
  function loadIndex() {
    const raw = ls.get(INDEX_KEY);
    try { const x = raw ? JSON.parse(raw) : null; if (x && Array.isArray(x.list)) index = { list: x.list, deleted: x.deleted || [], last: x.last || null }; } catch (e) { /* ignore */ }
    if (!raw) {
      // first run of this version: the single book used so far becomes the first company
      const old = parseBook(ls.get(OLD_KEY));
      if (old) {
        ls.set(OLD_KEY + '.backup-v' + (old.version || 1), JSON.stringify(old));
        migrate(old);
        ls.set(BOOK_KEY('main'), JSON.stringify(old));
        index.list.push({ id: 'main', name: nameOf(old) });
        index.last = 'main';
      }
      saveIndex(false);
    }
  }
  function load() {
    loadIndex();
    state = blank();
    current = null;
    rev++;
    return state;
  }
  function openCompany(id) {
    const c = index.list.find(x => x.id === id);
    if (!c) fail('الشركة غير موجودة', 'Company not found');
    const st = parseBook(ls.get(BOOK_KEY(id)));
    state = st ? migrate(st) : blank();
    if (!st) state.org = { ar: c.name, en: c.name };
    current = id; index.last = id;
    saveIndex(false); rev++;
    if (st) ls.set(BOOK_KEY(id), JSON.stringify(state));
    watchBook();
    return state;
  }
  /** A new company starts with the capital its owner invests (cash or bank), so every later entry has funds to rest on. */
  function createCompany(name, start) {
    name = String(name || '').trim();
    if (!name) fail('اكتب اسم الشركة', 'Enter the company name');
    const capital = r2(start && start.capital);
    if (!(capital > 0)) fail('أدخل رأس المال المستثمر في بداية الشركة', 'Enter the capital invested at the start');
    // every company starts on the first day of the financial year, with its capital in cash
    const date = start && /^\d{4}-\d{2}-\d{2}$/.test(start.date || '') ? start.date : FY_START;
    const id = uid();
    index.list.push({ id, name, created: today() });
    state = blank();
    state.org = { ar: name, en: name };
    const j = pushJournal({ date, desc: { ar: 'رأس المال المستثمر في بداية الشركة', en: 'Capital invested at the start' }, capital: true,
      lines: [{ acc: '1101', dr: capital, cr: 0 }, { acc: '3101', dr: 0, cr: capital }] });
    logOp('company', 'بدء الشركة «' + name + '» برأس مال ' + fmtN(capital) + ' (من حـ/ النقدية إلى حـ/ رأس المال)', 'Company "' + name + '" started with capital ' + fmtN(capital),
      { date, ref: j.number, amount: capital, t: 'je', tid: j.id });
    current = id; index.last = id;
    saveIndex();
    watchBook();
    save();
    return id;
  }
  function closeCompany() { current = null; state = blank(); rev++; watchBook(); }
  function deleteCompany(id) {
    index.list = index.list.filter(c => c.id !== id);
    if (!index.deleted.includes(id)) index.deleted.push(id);
    if (index.last === id) index.last = null;
    ls.del(BOOK_KEY(id));
    saveIndex();
    if (remote.db && remote.ready) remote.db.doc('ledger/' + id).delete().catch(() => { /* ignore */ });
    if (current === id) closeCompany();
  }
  function save() {
    rev++;
    if (!current) return;
    const json = JSON.stringify(state);
    ls.set(BOOK_KEY(current), json);
    const c = index.list.find(x => x.id === current);
    if (c && c.name !== nameOf(state)) { c.name = nameOf(state); saveIndex(); }
    queueRemote('ledger/' + current, json);
  }

  /* ---------- Online saving (published Claude artifact only) ---------- */
  const remote = { db: null, ready: false, status: 'local', writing: false, queue: new Map(), last: {}, onChange: null, onStatus: null, unsubBook: null };
  const hasData = st => st && (st.journals.length || st.invoices.length || st.expenses.length || st.contacts.length);
  function setStatus(s) { remote.status = s; if (remote.onStatus) remote.onStatus(s); }
  function queueRemote(path, json) {
    if (!remote.db || !remote.ready || remote.last[path] === json) return;
    remote.queue.set(path, json);
    if (!remote.writing) flushRemote();
  }
  async function flushRemote() {
    // one write at a time; for each document only its latest version is sent
    remote.writing = true;
    const tries = {};
    while (remote.queue.size) {
      const [path, json] = remote.queue.entries().next().value;
      remote.queue.delete(path);
      try {
        await remote.db.doc(path).set({ json, savedAt: new Date().toISOString() });
        remote.last[path] = json;
        setStatus('online');
      } catch (e) {
        setStatus(e && (e.code === 'invalid_argument' || e.code === 'quota_exceeded') ? 'toobig' : 'error');
        tries[path] = (tries[path] || 0) + 1;
        if (e && e.code === 'unavailable' && tries[path] < 4) {
          await new Promise(r => setTimeout(r, 800 + Math.random() * 800));
          if (!remote.queue.has(path)) remote.queue.set(path, json);
        }
      }
    }
    remote.writing = false;
  }
  /** Follow the open company's book online (one subscription at a time). */
  function watchBook() {
    if (remote.unsubBook) { remote.unsubBook(); remote.unsubBook = null; }
    if (!remote.db || !remote.ready || !current) return;
    const id = current, path = 'ledger/' + id;
    let first = true;
    remote.unsubBook = remote.db.doc(path).onSnapshot(snap => {
      if (current !== id) return;
      if (snap.metadata && snap.metadata.hasPendingWrites) return;
      if (first && snap.metadata && snap.metadata.fromCache) return;
      const wasFirst = first;
      first = false;
      if (!snap.exists) {
        // nothing online yet for this company: upload what this browser has
        if (wasFirst && hasData(state)) queueRemote(path, JSON.stringify(state));
        return;
      }
      const d = snap.data() || {};
      if (typeof d.json !== 'string') return;
      if (d.json === remote.last[path] || d.json === JSON.stringify(state)) { remote.last[path] = d.json; return; }
      const incoming = parseBook(d.json);
      if (!incoming) return;
      state = migrate(incoming);
      rev++;
      remote.last[path] = d.json;
      ls.set(BOOK_KEY(id), JSON.stringify(state));
      if (remote.onChange) remote.onChange();
    }, () => setStatus('error'));
  }
  async function connectRemote(onChange, onStatus) {
    remote.onChange = onChange; remote.onStatus = onStatus;
    if (typeof window === 'undefined' || !window.claude || typeof window.claude.use !== 'function') return;
    let db = null;
    try { db = await window.claude.use('db'); } catch (e) { db = null; }
    if (!db) return;
    remote.db = db;
    setStatus('connecting');
    const timer = setTimeout(() => { if (!remote.ready) setStatus('slow'); }, 10000);
    let first = true;
    db.doc('meta/companies').onSnapshot(async snap => {
      if (snap.metadata && snap.metadata.hasPendingWrites) return;
      if (first && snap.metadata && snap.metadata.fromCache) return;
      const wasFirst = first;
      first = false; clearTimeout(timer);
      let rx = null;
      if (snap.exists) {
        try { rx = JSON.parse((snap.data() || {}).json); } catch (e) { rx = null; }
        remote.last['meta/companies'] = (snap.data() || {}).json;
      } else if (wasFirst) {
        // before companies existed, the single book was saved at ledger/main
        try {
          const m = await db.doc('ledger/main').get();
          const st = m.exists ? parseBook((m.data() || {}).json) : null;
          if (st) rx = { list: [{ id: 'main', name: nameOf(st) }], deleted: [] };
        } catch (e) { /* ignore */ }
      }
      const before = JSON.stringify(index.list);
      if (rx && Array.isArray(rx.list)) {
        const deleted = [...new Set([...(index.deleted || []), ...(rx.deleted || [])])];
        const byId = new Map();
        // first time: companies made in this browser are kept and sent online too
        (wasFirst ? index.list : []).concat(rx.list).forEach(c => { if (c && c.id && !deleted.includes(c.id)) byId.set(c.id, { ...(byId.get(c.id) || {}), ...c }); });
        index.list = [...byId.values()];
        index.deleted = deleted;
      }
      remote.ready = true;
      setStatus('online');
      saveIndex(true);
      if (current && !index.list.some(c => c.id === current)) closeCompany();
      if (wasFirst) watchBook();
      if (JSON.stringify(index.list) !== before && remote.onChange) remote.onChange();
    }, () => { clearTimeout(timer); setStatus('error'); });
  }

  /* ---------- Engine: documents → journal entries ---------- */
  const KIND_ORDER = { regular: 0, adjusting: 1, closing: 2 };

  /** One reversing entry for everything a cancelled document posted (accounts netted). */
  function reversal(entries) {
    const net = {};
    entries.forEach(e => e.lines.forEach(l => { net[l.acc] = r2((net[l.acc] || 0) + (+l.dr || 0) - (+l.cr || 0)); }));
    return Object.entries(net).filter(([, v]) => Math.abs(v) > 0.004)
      .map(([acc, v]) => v > 0 ? { acc, dr: 0, cr: v } : { acc, dr: -v, cr: 0 });
  }
  const negBase = vb => vb && Object.fromEntries(Object.entries(vb).map(([k, v]) => [k, -v]));
  const sumBases = list => list.reduce((s, e) => { Object.entries(negBase(e.vb) || {}).forEach(([k, v]) => { s[k] = r2((s[k] || 0) + v); }); return s; }, {});
  /** Where a purchase discount goes: lower cost of what was bought (perpetual inventory), or 4604 by setting. */
  const discAccFor = e => state.settings && state.settings.discEarned === 'account' ? '4604' : e.account;

  /** The entries a sales invoice posts (used by the ledger and by form previews). */
  function invoiceEntries(inv) {
    const c = invCalc(inv), own = [], recv = inv.recv || '1201', ct = inv.customerId || null;
    const initial = (inv.receipts || []).filter(r => r.initial);
    const initAmt = r2(initial.reduce((s, r) => s + (+r.amount || 0), 0));
    const lines = initial.map(r => ({ acc: r.to, dr: r2(r.amount), cr: 0 }));
    if (c.total - initAmt > 0.004) lines.push({ acc: recv, dr: r2(c.total - initAmt), cr: 0 });
    // revenue for a coming period is first unearned (2401), then earned month by month
    lines.push({ acc: inv.unearned ? '2401' : inv.account, dr: 0, cr: r2(inv.amount) });
    if (c.vat) lines.push({ acc: '2201', dr: 0, cr: c.vat });
    if (+inv.cost > 0) lines.push({ acc: '5001', dr: r2(inv.cost), cr: 0 }, { acc: '1150', dr: 0, cr: r2(inv.cost) });
    own.push({ id: inv.id + ':i', date: inv.date, ref: inv.number, desc: { key: 'je.invoice', args: [inv.number, inv.customerId] }, source: 'invoice', kind: 'regular', docId: inv.id, lines,
      contactId: ct, vb: inv.vatRate ? { salesStd: inv.amount } : { salesZero: inv.amount } });
    if (inv.freight && +inv.freight.amount > 0) {
      own.push({ id: inv.id + ':f', date: inv.date, ref: inv.number, desc: { ar: 'مصروف الشحن على البائع – ' + inv.number, en: 'Shipping paid by the seller – ' + inv.number }, source: 'invoice', kind: 'regular', docId: inv.id,
        lines: [{ acc: '5705', dr: r2(inv.freight.amount), cr: 0 }, { acc: inv.freight.from, dr: 0, cr: r2(inv.freight.amount) }], contactId: ct });
    }
    (inv.receipts || []).filter(r => !r.initial).forEach((r, n) => {
      const interest = +r.interest || 0, accrued = +r.interestAccrued || 0;
      const l = [{ acc: r.to, dr: r2(r.amount), cr: 0 }];
      if (r.discount) l.push({ acc: '4503', dr: r.discount, cr: 0 });
      if (r.discountVat) l.push({ acc: '2201', dr: r.discountVat, cr: 0 });
      const principal = r2(cashPart(r) + (r.discount || 0) + (r.discountVat || 0));
      if (principal > 0.004) l.push({ acc: recv, dr: 0, cr: principal });
      if (accrued > 0.004) l.push({ acc: r.accAcc || '1203', dr: 0, cr: r2(accrued) });
      if (interest - accrued > 0.004) l.push({ acc: '4601', dr: 0, cr: r2(interest - accrued) });
      own.push({ id: inv.id + ':r' + n, date: r.date, ref: inv.number, desc: { key: 'je.receipt', args: [inv.number, inv.customerId] }, source: 'receipt', kind: 'regular', docId: inv.id, lines: l,
        contactId: ct, vb: r.discountVat ? { salesStd: -r.discount } : null });
    });
    return own;
  }

  /** The entries a purchase / expense document posts. */
  function billEntries(e) {
    const c = expCalc(e), own = [], liab = e.liab || '2101', ct = e.supplierId || null;
    const initial = (e.payments || []).filter(p => p.initial);
    const initAmt = r2(initial.reduce((s, p) => s + (+p.amount || 0), 0));
    const lines = [{ acc: e.account, dr: r2(e.amount), cr: 0 }];
    if (c.vat) lines.push({ acc: '1301', dr: c.vat, cr: 0 });
    initial.forEach(p => lines.push({ acc: p.from, dr: 0, cr: r2(p.amount) }));
    if (c.total - initAmt > 0.004) lines.push({ acc: liab, dr: 0, cr: r2(c.total - initAmt) });
    own.push({ id: e.id + ':e', date: e.date, ref: e.number, desc: e.desc, source: 'expense', kind: 'regular', docId: e.id, lines,
      contactId: ct, vb: e.vatRate ? { purStd: e.amount } : null });
    if (e.freight && +e.freight.amount > 0) {
      own.push({ id: e.id + ':f', date: e.date, ref: e.number, desc: { ar: 'نقل المشتريات (يُضاف للتكلفة) – ' + e.number, en: 'Freight-in (added to cost) – ' + e.number }, source: 'expense', kind: 'regular', docId: e.id,
        lines: [{ acc: e.account, dr: r2(e.freight.amount), cr: 0 }, { acc: e.freight.from, dr: 0, cr: r2(e.freight.amount) }], contactId: ct });
    }
    (e.payments || []).filter(p => !p.initial).forEach((p, n) => {
      const interest = +p.interest || 0, accrued = +p.interestAccrued || 0;
      const l = [];
      const principal = r2(cashPart(p) + (p.discount || 0) + (p.discountVat || 0));
      if (principal > 0.004) l.push({ acc: liab, dr: principal, cr: 0 });
      if (accrued > 0.004) l.push({ acc: p.accAcc || '2302', dr: r2(accrued), cr: 0 });
      if (interest - accrued > 0.004) l.push({ acc: '5704', dr: r2(interest - accrued), cr: 0 });
      l.push({ acc: p.from, dr: 0, cr: r2(p.amount) });
      if (p.discount) l.push({ acc: p.discAcc || e.account, dr: 0, cr: p.discount });
      if (p.discountVat) l.push({ acc: '1301', dr: 0, cr: p.discountVat });
      own.push({ id: e.id + ':p' + n, date: p.date, ref: e.number, desc: { key: 'je.payment', args: [e.number, e.supplierId] }, source: 'payment', kind: 'regular', docId: e.id,
        lines: l, contactId: ct, vb: p.discountVat ? { purStd: -p.discount } : null });
    });
    return own;
  }

  function ledger() {
    fresh();
    if (memo.E) return memo.E;
    const E = [];
    for (const j of state.journals) {
      E.push({ id: j.id, date: j.date, ref: j.number, desc: j.desc, source: 'manual', kind: j.kind || 'regular', docId: j.id, lines: j.lines,
        contactId: j.contactId || null, vatSettle: !!j.vatKey, reversedBy: j.reversedBy || null, reverses: j.reverses || null,
        opening: !!j.opening, auto: j.auto || null });
    }
    for (const inv of state.invoices) {
      const own = invoiceEntries(inv);
      E.push(...own);
      if (inv.voided) E.push({ id: inv.id + ':v', date: inv.voided.date, ref: inv.number, desc: { ar: 'إلغاء الفاتورة ' + inv.number + ' (قيد عكسي)', en: 'Invoice ' + inv.number + ' cancelled (reversing entry)' },
        source: 'void', kind: 'regular', docId: inv.id, lines: reversal(own), contactId: inv.customerId || null, vb: sumBases(own) });
    }
    for (const e of state.expenses) {
      const own = billEntries(e);
      E.push(...own);
      if (e.voided) E.push({ id: e.id + ':v', date: e.voided.date, ref: e.number, desc: { ar: 'إلغاء المستند ' + e.number + ' (قيد عكسي)', en: 'Document ' + e.number + ' cancelled (reversing entry)' },
        source: 'void', kind: 'regular', docId: e.id, lines: reversal(own), contactId: e.supplierId || null, vb: sumBases(own) });
    }
    E.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1
      : (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
    memo.E = E;
    return E;
  }

  /** Debit/credit totals per account for entries in [from, to] (either may be null) that pass `pred`. */
  function sums(E, from, to, pred) {
    const m = {};
    for (const e of E) {
      if (from && e.date < from) continue;
      if (to && e.date > to) continue;
      if (pred && !pred(e)) continue;
      for (const l of e.lines) {
        const x = m[l.acc] || (m[l.acc] = { dr: 0, cr: 0, n: 0 });
        x.dr += +l.dr || 0; x.cr += +l.cr || 0; x.n++;
      }
    }
    return m;
  }
  const account = code => state.accounts.find(a => a.code === code);
  const debitNormal = a => {
    const base = a.type === 'asset' || a.type === 'expense';
    return a.contra ? !base : base;
  };
  /** Balance on the account's normal side (positive = normal). */
  function balance(a, m) {
    const x = m[a.code] || { dr: 0, cr: 0 };
    return r2(debitNormal(a) ? x.dr - x.cr : x.cr - x.dr);
  }
  const balOf = (code, m) => { const a = account(code); return a ? balance(a, m) : 0; };
  const notClosing = e => e.kind !== 'closing';

  /* ---------- Open items: every entry on a customer / supplier reflects on their documents ----------
     Documents (invoices / purchases on account) and manual debits are open items; manual
     credits (payments recorded as journal entries) settle the oldest items first. */
  function openItems(contactId, kind) {
    fresh();
    const key = kind + ':' + contactId;
    if (memo.open[key]) return memo.open[key];
    const acc = kind === 'supplier' ? '2101' : '1201';
    const items = [];
    let pool = 0;
    if (kind === 'customer') {
      for (const i of state.invoices) if (i.customerId === contactId && !i.voided && (i.recv || '1201') === '1201') items.push({ type: 'invoice', doc: i, date: i.date, ref: i.number, amount: invCalc(i).due });
    } else {
      for (const e of state.expenses) if (e.supplierId === contactId && !e.voided && (e.liab || '2101') === '2101') items.push({ type: 'bill', doc: e, date: e.date, ref: e.number, amount: expCalc(e).due });
    }
    for (const e of ledger()) {
      if (e.source !== 'manual') continue;
      e.lines.forEach((l, n) => {
        if (l.acc !== acc || (l.ct || e.contactId) !== contactId) return;
        const v = r2(kind === 'supplier' ? (+l.cr || 0) - (+l.dr || 0) : (+l.dr || 0) - (+l.cr || 0));
        if (v > 0) items.push({ type: 'journal', entry: e, key: e.id + ':' + n, date: e.date, ref: e.ref, amount: v });
        else pool = r2(pool - v);
      });
    }
    items.sort((a, b) => a.date.localeCompare(b.date) || String(a.ref).localeCompare(String(b.ref)));
    for (const it of items) { const use = Math.min(pool, Math.max(0, it.amount)); it.open = r2(it.amount - use); pool = r2(pool - use); }
    return (memo.open[key] = { items, credit: pool });
  }
  /** What is still owed on a document after everything recorded against it. */
  function docOpen(kind, doc) {
    if (!doc || doc.voided) return 0;
    const isInv = kind === 'invoice';
    const c = isInv ? invCalc(doc) : expCalc(doc);
    const party = isInv ? doc.customerId : doc.supplierId;
    const onCtrl = isInv ? (doc.recv || '1201') === '1201' : (doc.liab || '2101') === '2101';
    if (!party || !onCtrl) return c.due;
    const it = openItems(party, isInv ? 'customer' : 'supplier').items.find(x => x.doc === doc);
    return it ? it.open : c.due;
  }
  /** Instalment schedule of a document, with what is settled on each (oldest first). */
  function planRows(doc, kind) {
    if (!doc.plan || !(doc.plan.n > 0) || !doc.plan.first) return null;
    const c = kind === 'invoice' ? invCalc(doc) : expCalc(doc);
    const base = r2(c.total - c.initial);
    const n = +doc.plan.n, step = +doc.plan.every || 1;
    const each = r2(base / n);
    let settled = r2(c.total - docOpen(kind, doc) - c.initial);
    const rows = [];
    for (let i = 0; i < n; i++) {
      const amount = i === n - 1 ? r2(base - each * (n - 1)) : each;
      const paid = r2(Math.min(amount, Math.max(0, settled)));
      settled = r2(settled - paid);
      rows.push({ no: i + 1, due: addMonths(doc.plan.first, i * step), amount, paid, open: r2(amount - paid) });
    }
    return rows;
  }
  /** Next date something is due on a document (next unpaid instalment, or the due date). */
  function nextDue(kind, doc) {
    const pr = planRows(doc, kind);
    if (pr) { const r = pr.find(x => x.open > 0.004); return r ? { date: r.due, amount: r.open, no: r.no, of: pr.length } : null; }
    return doc.dueDate ? { date: doc.dueDate, amount: docOpen(kind, doc) } : null;
  }

  /* ---------- Statements ---------- */
  const TRADING_CODES = new Set(['4501', '4502', '4503', '5001']);

  function incomeStatement(E, from, to) {
    const m = sums(E, from, to, notClosing);
    // The sales section (net sales, gross profit) is used only when there are merchandise
    // sales or cost of goods sold; otherwise returns/discounts reduce revenue directly.
    const trading = Math.abs(balOf('4501', m)) > 0.004 || Math.abs(balOf('5001', m)) > 0.004;
    const sales = trading ? balOf('4501', m) : 0, returns = trading ? balOf('4502', m) : 0;
    const discounts = trading ? balOf('4503', m) : 0, cogs = trading ? balOf('5001', m) : 0;
    const netSales = r2(sales - returns - discounts);
    const gross = r2(netSales - cogs);
    const otherRev = [], opExp = [];
    for (const a of state.accounts) {
      if (trading ? TRADING_CODES.has(a.code) : (a.code === '4501' || a.code === '5001')) continue;
      if (a.type === 'revenue') otherRev.push({ a, v: a.contra ? -balance(a, m) : balance(a, m) });
      if (a.type === 'expense') opExp.push({ a, v: balance(a, m) });
    }
    const totalOther = r2(otherRev.reduce((s, x) => s + x.v, 0));
    const totalOpExp = r2(opExp.reduce((s, x) => s + x.v, 0));
    const totalRev = r2(netSales + totalOther);
    const totalExp = r2(cogs + totalOpExp);
    return {
      sales, returns, discounts, netSales, cogs, gross, otherRev, opExp, totalOther, totalOpExp,
      totalRev, totalExp, net: r2(totalRev - totalExp),
      hasTrading: trading,
    };
  }

  /** How the books are closed: 'summary' (Income Summary → Capital) or 'retained' (→ retained earnings). */
  const closeMethod = () => ((state.settings || {}).closeMethod === 'retained' ? 'retained' : 'summary');
  const EQ_CORE = ['3101', '3201', '3301', '3401'];
  /** Revenues − expenses not yet closed (balances of the temporary accounts). */
  function openNet(m) {
    let n = 0;
    for (const a of state.accounts) {
      if (a.type === 'revenue') n += a.contra ? -balance(a, m) : balance(a, m);
      if (a.type === 'expense') n -= balance(a, m);
    }
    return n;
  }

  /** Retained earnings pieces as of `asOf`, for the period starting `from`. */
  function retained(E, from, asOf) {
    const all = sums(E, null, asOf);
    const reTotal = r2(balOf('3201', all) + balOf('3401', all) + openNet(all) - balOf('3301', all));
    const profit = incomeStatement(E, from, asOf).net;
    const dist = balOf('3301', sums(E, from, asOf, notClosing));
    return { reTotal, profit, dist, reBegin: r2(reTotal - profit + dist) };
  }

  /**
   * Owner's capital (sole proprietorship, Income Summary method): capital at the start of the
   * period + investments + net profit − drawings = capital at the end. Profit not yet closed and
   * drawings not yet closed are already part of it, so it always equals assets − liabilities.
   */
  function ownerCapital(E, from, asOf) {
    const capAt = m => r2(balOf('3101', m) + balOf('3201', m) + balOf('3401', m) + openNet(m) - balOf('3301', m));
    const capEnd = capAt(sums(E, null, asOf));
    const capBegin = from ? capAt(sums(E, null, addDays(from, -1))) : 0;
    const profit = incomeStatement(E, from, asOf).net;
    const dist = balOf('3301', sums(E, from, asOf, notClosing));
    return { capBegin, invest: r2(capEnd - capBegin - profit + dist), profit, dist, capEnd };
  }

  function balanceSheet(E, asOf, from) {
    const m = sums(E, null, asOf);
    const out = { assetCur: [], assetNon: [], liabCur: [], liabNon: [], otherEq: [] };
    for (const a of state.accounts) {
      const v = balance(a, m);
      if (a.type === 'asset') (a.group === 'noncurrent' ? out.assetNon : out.assetCur).push({ a, v: a.contra ? -v : v });
      if (a.type === 'liability') (a.group === 'noncurrent' ? out.liabNon : out.liabCur).push({ a, v });
      if (a.type === 'equity' && !EQ_CORE.includes(a.code)) out.otherEq.push({ a, v: a.contra ? -v : v });
    }
    const sum = l => r2(l.reduce((s, x) => s + x.v, 0));
    const totACur = sum(out.assetCur), totANon = sum(out.assetNon), totLCur = sum(out.liabCur), totLNon = sum(out.liabNon);
    const totA = r2(totACur + totANon), totL = r2(totLCur + totLNon);
    const method = closeMethod();
    let extra, totE;
    if (method === 'summary') {
      const own = ownerCapital(E, from, asOf);
      extra = { own, capital: own.capEnd, reTotal: 0, reBegin: 0, profit: own.profit, dist: own.dist };
      totE = r2(own.capEnd + sum(out.otherEq));
    } else {
      const re = retained(E, from, asOf);
      extra = { ...re, capital: balOf('3101', m) };
      totE = r2(extra.capital + sum(out.otherEq) + re.reTotal);
    }
    return { ...out, ...extra, method, totACur, totANon, totLCur, totLNon, totA, totL, totE, ok: Math.abs(totA - (totL + totE)) < 0.01 };
  }

  function equityChanges(E, from, to) {
    if (closeMethod() === 'summary') {
      const own = ownerCapital(E, from, to);
      return { method: 'summary', ...own, total: own.capEnd };
    }
    const before = from ? sums(E, null, addDays(from, -1)) : {};
    const capBegin = from ? balOf('3101', before) : 0;
    const capEnd = balOf('3101', sums(E, null, to));
    const re = retained(E, from, to);
    return { method: 'retained', capBegin, capChange: r2(capEnd - capBegin), capEnd, ...re, total: r2(capEnd + re.reTotal) };
  }

  /** Cash flow: every cash movement is classified by the main non-cash account in its entry. */
  function cashCategory(a) {
    if (!a) return 'operating';
    if (a.type === 'asset' && a.group === 'noncurrent') return 'investing';
    if (a.type === 'equity') return 'financing';
    if (a.type === 'liability' && (a.group === 'noncurrent' || a.code === '2102' || a.code === '2103')) return 'financing';
    return 'operating';
  }
  function cashFlow(E, from, to) {
    const cash = new Set(state.accounts.filter(a => a.type === 'asset' && CASH_CODES.includes(a.code)).map(a => a.code));
    const groups = { operating: {}, investing: {}, financing: {} };
    for (const e of E) {
      if ((from && e.date < from) || (to && e.date > to)) continue;
      let net = 0, main = null;
      for (const l of e.lines) {
        if (cash.has(l.acc)) net += (+l.dr || 0) - (+l.cr || 0);
        else if (!main || (+l.dr || +l.cr) > (+main.dr || +main.cr)) main = l;
      }
      net = r2(net);
      if (Math.abs(net) < 0.005 || !main) continue;
      const a = account(main.acc);
      const g = groups[cashCategory(a)];
      g[main.acc] = r2((g[main.acc] || 0) + net);
    }
    const list = g => Object.entries(g).map(([code, v]) => ({ a: account(code), code, v })).sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
    const res = {};
    let netChange = 0;
    for (const k of Object.keys(groups)) {
      const items = list(groups[k]);
      const total = r2(items.reduce((s, x) => s + x.v, 0));
      res[k] = { items, total };
      netChange += total;
    }
    const cashBal = m => r2([...cash].reduce((s, c) => s + balOf(c, m), 0));
    const begin = from ? cashBal(sums(E, null, addDays(from, -1))) : 0;
    const end = cashBal(sums(E, null, to));
    return { ...res, netChange: r2(netChange), begin, end, ok: Math.abs(begin + netChange - end) < 0.01 };
  }

  /** mode: before (no adjusting/closing of the period) | after (no closing of the period) | post (everything) */
  function tbPred(mode, from) {
    const inP = e => !from || e.date >= from;
    if (mode === 'before') return e => !(inP(e) && (e.kind === 'adjusting' || e.kind === 'closing'));
    if (mode === 'after') return e => !(inP(e) && e.kind === 'closing');
    return null;
  }
  /** Trial balance rows from account totals; `temp` = what is left on temporary accounts. */
  function tbFromSums(m) {
    const rows = [];
    let dr = 0, cr = 0, temp = 0;
    for (const a of state.accounts) {
      const x = m[a.code];
      if (!x) continue;
      const net = r2(x.dr - x.cr);
      if (!net) continue;
      const row = { a, dr: net > 0 ? net : 0, cr: net < 0 ? -net : 0 };
      dr += row.dr; cr += row.cr;
      if (isTemp(a)) temp += Math.abs(net);
      rows.push(row);
    }
    return { rows, dr: r2(dr), cr: r2(cr), temp: r2(temp), ok: Math.abs(dr - cr) < 0.01 };
  }
  function trialBalance(E, asOf, mode, from) {
    return tbFromSums(sums(E, null, asOf, tbPred(mode || 'post', from)));
  }
  /** Post-closing trial balance as it would be once `entries` (the closing preview) are posted. */
  function postClosingTB(E, asOf, entries) {
    const m = sums(E, null, asOf);
    (entries || []).forEach(en => en.lines.forEach(l => {
      const x = m[l.acc] || (m[l.acc] = { dr: 0, cr: 0, n: 0 });
      x.dr += +l.dr || 0; x.cr += +l.cr || 0;
    }));
    const tb = tbFromSums(m);
    return { ...tb, ok: tb.ok && tb.temp < 0.01 };
  }
  /** Balances of the temporary and permanent accounts as of `asOf` (before closing). */
  function accountClasses(E, asOf) {
    const m = sums(E, null, asOf);
    const temp = [], perm = [];
    for (const a of state.accounts) {
      const x = m[a.code];
      if (!x) continue;
      const net = r2(x.dr - x.cr);
      if (!net) continue;
      (isTemp(a) ? temp : perm).push({ a, dr: net > 0 ? net : 0, cr: net < 0 ? -net : 0 });
    }
    return { temp, perm };
  }

  function worksheet(E, from, asOf) {
    const before = sums(E, null, asOf, tbPred('before', from));
    const adj = sums(E, from, asOf, e => e.kind === 'adjusting');
    const after = sums(E, null, asOf, tbPred('after', from));
    const side = x => { const n = r2((x ? x.dr - x.cr : 0)); return { dr: n > 0 ? n : 0, cr: n < 0 ? -n : 0 }; };
    const rows = [];
    const tot = { b: { dr: 0, cr: 0 }, j: { dr: 0, cr: 0 }, a: { dr: 0, cr: 0 } };
    for (const acc of state.accounts) {
      const b = side(before[acc.code]), a = side(after[acc.code]);
      const j = { dr: r2(adj[acc.code] ? adj[acc.code].dr : 0), cr: r2(adj[acc.code] ? adj[acc.code].cr : 0) };
      if (!b.dr && !b.cr && !j.dr && !j.cr && !a.dr && !a.cr) continue;
      rows.push({ a: acc, b, j, af: a });
      tot.b.dr += b.dr; tot.b.cr += b.cr; tot.j.dr += j.dr; tot.j.cr += j.cr; tot.a.dr += a.dr; tot.a.cr += a.cr;
    }
    Object.values(tot).forEach(t => { t.dr = r2(t.dr); t.cr = r2(t.cr); });
    return { rows, tot };
  }

  /**
   * The closing entries, computed for balances up to `asOf`.
   * 'summary' (sole proprietorship): 1 credit-balance temporary accounts → Income Summary,
   *   2 Income Summary → debit-balance ones (expenses, sales returns / discounts),
   *   3 Income Summary → Capital (profit raises it, a loss lowers it), 4 Drawings → Capital directly.
   * 'retained': revenues, expenses and distributions each closed into retained earnings.
   * Each entry carries `why`: one line saying why it is made.
   */
  function closingPreview(E, asOf, method) {
    method = method || closeMethod();
    const m = sums(E, null, asOf);
    const net = code => { const x = m[code]; return x ? r2(x.dr - x.cr) : 0; };   // + debit balance, − credit balance
    const zeroLine = a => {
      const n = net(a.code);
      if (Math.abs(n) < 0.005) return null;
      return n > 0 ? { acc: a.code, dr: 0, cr: n } : { acc: a.code, dr: -n, cr: 0 };
    };
    const T = (ar, en) => ({ ar, en });
    if (method === 'retained') {
      const build = (filter, desc, why) => {
        const lines = state.accounts.filter(filter).map(zeroLine).filter(Boolean);
        if (!lines.length) return null;
        const n = r2(lines.reduce((s, l) => s + l.dr - l.cr, 0));
        lines.push(n > 0 ? { acc: '3201', dr: 0, cr: n } : { acc: '3201', dr: -n, cr: 0 });
        lines.sort((x, y) => (y.dr > 0) - (x.dr > 0));   // debit lines first, as in the journal format
        return { desc, why, lines };
      };
      return [
        build(a => a.type === 'revenue', T('قيد إقفال الإيرادات في الأرباح المبقاة', 'Closing entry – revenues to retained earnings'),
          T('الإيرادات حسابات مؤقتة: تُصفّر في نهاية الفترة ويُنقل رصيدها إلى الأرباح المبقاة.', 'Revenues are temporary accounts: they are emptied at period end and their balance moves to retained earnings.')),
        build(a => a.type === 'expense', T('قيد إقفال المصروفات في الأرباح المبقاة', 'Closing entry – expenses to retained earnings'),
          T('المصروفات حسابات مؤقتة: تُصفّر ويُخصم رصيدها من الأرباح المبقاة.', 'Expenses are temporary accounts: they are emptied and their balance is taken from retained earnings.')),
        build(a => a.code === '3301', T('قيد إقفال التوزيعات في الأرباح المبقاة', 'Closing entry – distributions to retained earnings'),
          T('التوزيعات تخفض الأرباح المبقاة، وتُقفل حتى تبدأ الفترة القادمة من صفر.', 'Distributions reduce retained earnings and are closed so the next period starts from zero.')),
      ].filter(Boolean);
    }
    const temp = state.accounts.filter(a => a.type === 'revenue' || a.type === 'expense');
    const crs = temp.filter(a => net(a.code) < -0.004), drs = temp.filter(a => net(a.code) > 0.004);
    const out = [];
    const crTot = r2(crs.reduce((s, a) => s - net(a.code), 0)), drTot = r2(drs.reduce((s, a) => s + net(a.code), 0));
    if (crs.length) out.push({ step: 'rev', desc: T('إقفال الإيرادات في ملخص الدخل', 'Close revenues to Income Summary'),
      why: T('الإيرادات (والحسابات ذات الرصيد الدائن) مؤقتة: تُصفّر ويُنقل مجموعها إلى الجانب الدائن من ملخص الدخل.', 'Revenues (and other credit-balance temporary accounts) are emptied; their total goes to the credit side of Income Summary.'),
      lines: crs.map(a => ({ acc: a.code, dr: -net(a.code), cr: 0 })).concat([{ acc: '3401', dr: 0, cr: crTot }]) });
    if (drs.length) out.push({ step: 'exp', desc: T('إقفال المصروفات في ملخص الدخل', 'Close expenses to Income Summary'),
      why: T('المصروفات (ومردودات وخصم المبيعات) مؤقتة مدينة: تُصفّر ويُنقل مجموعها إلى الجانب المدين من ملخص الدخل.', 'Expenses (and sales returns / discounts) are emptied; their total goes to the debit side of Income Summary.'),
      lines: [{ acc: '3401', dr: drTot, cr: 0 }].concat(drs.map(a => ({ acc: a.code, dr: 0, cr: net(a.code) }))) });
    // Income Summary now holds the net result (credit = profit, debit = loss)
    const isBal = r2(-net('3401') + crTot - drTot);
    if (Math.abs(isBal) > 0.004) out.push({ step: 'summary',
      desc: isBal > 0 ? T('إقفال ملخص الدخل في رأس المال (صافي ربح)', 'Close Income Summary to Capital (net profit)') : T('إقفال ملخص الدخل في رأس المال (صافي خسارة)', 'Close Income Summary to Capital (net loss)'),
      why: isBal > 0 ? T('رصيد ملخص الدخل الدائن هو صافي الربح، وهو حق للمالك فيزيد رأس المال.', 'The credit balance of Income Summary is the net profit; it belongs to the owner, so capital increases.')
        : T('رصيد ملخص الدخل المدين هو صافي الخسارة، ويتحملها المالك فينقص رأس المال.', 'The debit balance of Income Summary is the net loss; the owner bears it, so capital decreases.'),
      lines: isBal > 0 ? [{ acc: '3401', dr: isBal, cr: 0 }, { acc: '3101', dr: 0, cr: isBal }] : [{ acc: '3101', dr: -isBal, cr: 0 }, { acc: '3401', dr: 0, cr: -isBal }] });
    const draw = net('3301');
    if (Math.abs(draw) > 0.004) out.push({ step: 'drawings', desc: T('إقفال المسحوبات (التوزيعات) في رأس المال', 'Close drawings (distributions) to Capital'),
      why: T('المسحوبات ليست مصروفاً فلا تمر بملخص الدخل؛ تُقفل مباشرة في رأس المال فتخفضه.', 'Drawings are not an expense, so they skip Income Summary and are closed straight to capital, reducing it.'),
      lines: draw > 0 ? [{ acc: '3101', dr: draw, cr: 0 }, { acc: '3301', dr: 0, cr: draw }] : [{ acc: '3301', dr: -draw, cr: 0 }, { acc: '3101', dr: 0, cr: -draw }] });
    return out;
  }
  /** Figures around closing: Income Summary before it is closed, and capital before / after. */
  function closingInfo(E, asOf, method) {
    method = method || closeMethod();
    const list = closingPreview(E, asOf, method);
    const m = sums(E, null, asOf);
    const after = postClosingTB(E, asOf, list);
    const bal = code => { const a = account(code); if (!a) return 0; const x = after.rows.find(r => r.a.code === code); return x ? r2(debitNormal(a) ? x.dr - x.cr : x.cr - x.dr) : 0; };
    const sumStep = st => { const e = list.find(x => x.step === st); return e ? e : null; };
    const rev = sumStep('rev'), exp = sumStep('exp');
    const isBal = r2(-((m['3401'] ? m['3401'].dr - m['3401'].cr : 0)) + (rev ? rev.lines.find(l => l.acc === '3401').cr : 0) - (exp ? exp.lines.find(l => l.acc === '3401').dr : 0));
    return { method, list, isBal, profit: r2(openNet(m)), capBefore: balOf('3101', m), capAfter: bal('3101'), reBefore: balOf('3201', m), reAfter: bal('3201'), draw: balOf('3301', m), after };
  }

  /* ---------- Inventory costing (perpetual): FIFO, moving average, LIFO ----------
     data: { begin: {qty, cost}, moves: [{id, date, type: 'buy' | 'sell', qty, cost, desc}] } */
  const r4 = n => Math.round(((+n || 0) + Number.EPSILON) * 10000) / 10000;
  function invMoves(data) {
    return ((data && data.moves) || []).map((x, i) => ({ ...x, i })).sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.i - b.i);
  }
  function invCard(data, method) {
    data = data || {};
    const b = data.begin || {};
    let layers = [];                 // FIFO / LIFO: [{qty, cost}]; average: one pooled layer
    const pool = { qty: 0, value: 0 };
    const rows = [], tot = { availQ: 0, availV: 0, cogsQ: 0, cogsV: 0 };
    let error = null;
    const balance = () => method === 'avg'
      ? { layers: pool.qty > 0 ? [{ qty: r4(pool.qty), cost: r4(pool.value / pool.qty) }] : [], qty: r4(pool.qty), value: r2(pool.value) }
      : { layers: layers.map(l => ({ ...l })), qty: r4(layers.reduce((s, l) => s + l.qty, 0)), value: r2(layers.reduce((s, l) => s + l.qty * l.cost, 0)) };
    const addIn = (qty, cost) => {
      if (method === 'avg') { pool.qty += qty; pool.value = r2(pool.value + qty * cost); }
      else layers.push({ qty, cost });
      tot.availQ += qty; tot.availV = r2(tot.availV + qty * cost);
    };
    if (+b.qty > 0) {
      addIn(+b.qty, +b.cost || 0);
      rows.push({ kind: 'begin', date: '', desc: { ar: 'بضاعة أول المدة', en: 'Beginning inventory' }, inQ: +b.qty, inC: +b.cost || 0, inT: r2(+b.qty * (+b.cost || 0)), out: [], outT: 0, bal: balance() });
    }
    for (const mv of invMoves(data)) {
      const qty = +mv.qty || 0;
      if (!(qty > 0)) continue;
      if (mv.type === 'buy') {
        addIn(qty, +mv.cost || 0);
        rows.push({ kind: 'buy', id: mv.id, date: mv.date, desc: mv.desc || { ar: 'مشتريات', en: 'Purchase' }, inQ: qty, inC: +mv.cost || 0, inT: r2(qty * (+mv.cost || 0)), out: [], outT: 0, bal: balance() });
        continue;
      }
      const onHand = method === 'avg' ? pool.qty : layers.reduce((s, l) => s + l.qty, 0);
      if (qty > onHand + 1e-9) {
        error = error || { id: mv.id, date: mv.date, qty, onHand: r4(onHand),
          ar: 'لا يمكن بيع ' + qty + ' وحدة بتاريخ ' + mv.date + ': المتاح في المخزون ' + r4(onHand) + ' وحدة فقط.',
          en: 'Cannot sell ' + qty + ' units on ' + mv.date + ': only ' + r4(onHand) + ' units on hand.' };
        rows.push({ kind: 'sell', id: mv.id, date: mv.date, desc: mv.desc || { ar: 'مبيعات', en: 'Sale' }, bad: true, out: [], outT: 0, outQ: qty, bal: balance() });
        continue;
      }
      const out = [];
      if (method === 'avg') {
        const unit = pool.qty > 0 ? pool.value / pool.qty : 0;
        const value = qty >= pool.qty - 1e-9 ? pool.value : r2(qty * unit);
        out.push({ qty, cost: r4(unit), total: r2(value) });
        pool.qty = r4(pool.qty - qty); pool.value = r2(pool.value - value);
        if (pool.qty <= 1e-9) { pool.qty = 0; pool.value = 0; }
      } else {
        let need = qty;
        while (need > 1e-9 && layers.length) {
          const L = method === 'lifo' ? layers[layers.length - 1] : layers[0];
          const take = Math.min(need, L.qty);
          out.push({ qty: r4(take), cost: L.cost, total: r2(take * L.cost) });
          L.qty = r4(L.qty - take); need = r4(need - take);
          if (L.qty <= 1e-9) { if (method === 'lifo') layers.pop(); else layers.shift(); }
        }
      }
      const outT = r2(out.reduce((s, x) => s + x.total, 0));
      tot.cogsQ += qty; tot.cogsV = r2(tot.cogsV + outT);
      rows.push({ kind: 'sell', id: mv.id, date: mv.date, desc: mv.desc || { ar: 'مبيعات', en: 'Sale' }, out, outQ: qty, outT, bal: balance() });
    }
    const end = balance();
    return { method, rows, error, avail: { qty: r4(tot.availQ), value: r2(tot.availV) }, cogs: { qty: r4(tot.cogsQ), value: r2(tot.cogsV) }, end };
  }
  /** Cost of `qty` units sold on `date` with the chosen method, from what the card holds by then. */
  function invCostFor(data, method, qty, date) {
    const trial = { begin: (data || {}).begin, moves: invMoves(data).filter(x => !date || x.date <= date).concat([{ id: 'q', date: date || '9999-12-31', type: 'sell', qty }]) };
    const c = invCard(trial, method);
    if (c.error) return { error: c.error };
    const row = c.rows[c.rows.length - 1];
    return { cost: row.outT, parts: row.out };
  }

  /**
   * VAT for [from, to], read from the ledger: every entry that moves output VAT (2201)
   * or input VAT (1301) counts — invoices, expenses, discounts, cancellations and
   * manual entries — except the quarterly settlement entries and closing entries.
   * Bases come from the documents; for manual entries they are VAT ÷ 15%.
   */
  function vatFor(from, to) {
    let out = 0, inp = 0, salesStd = 0, salesZero = 0, purStd = 0;
    for (const e of ledger()) {
      if (e.date < from || e.date > to || e.kind === 'closing' || e.vatSettle) continue;
      let o = 0, i = 0;
      e.lines.forEach(l => {
        if (l.acc === '2201') o += (+l.cr || 0) - (+l.dr || 0);
        if (l.acc === '1301') i += (+l.dr || 0) - (+l.cr || 0);
      });
      out += o; inp += i;
      if (e.vb) {
        salesStd += e.vb.salesStd || 0; salesZero += e.vb.salesZero || 0; purStd += e.vb.purStd || 0;
      } else {
        salesStd += o / (VAT_STD / 100); purStd += i / (VAT_STD / 100);
      }
    }
    return { out: r2(out), inp: r2(inp), net: r2(out - inp), salesStd: r2(salesStd), salesZero: r2(salesZero), purStd: r2(purStd) };
  }

  /* ---------- Customers & suppliers ---------- */
  const lineParty = (e, l) => l.ct || e.contactId;
  /**
   * A customer's / supplier's balance straight from the ledger.
   * which: 'due' (1201+1202 / 2101+2102+2502) | 'advance' (2401 / 1403) | 'net' (due − advance)
   */
  function contactBalance(id, kind, which) {
    const w = which || 'due';
    let due = 0, adv = 0;
    const dueAccs = CONTACT_ACCS[kind] || [], advAcc = ADVANCE_ACC[kind];
    for (const e of ledger()) {
      for (const l of e.lines) {
        if (lineParty(e, l) !== id) continue;
        const d = (+l.dr || 0) - (+l.cr || 0);
        if (dueAccs.includes(l.acc)) due += kind === 'customer' ? d : -d;
        else if (l.acc === advAcc) adv += kind === 'customer' ? -d : d;
      }
    }
    due = r2(due); adv = r2(adv);
    return w === 'advance' ? adv : w === 'net' ? r2(due - adv) : due;
  }
  /** Statement of account: every movement for the contact, with a running balance. */
  function statement(id, kind) {
    const accs = (CONTACT_ACCS[kind] || []).concat([ADVANCE_ACC[kind]]);
    const rows = [];
    let bal = 0;
    for (const e of ledger()) {
      for (const l of e.lines) {
        if (lineParty(e, l) !== id || !accs.includes(l.acc)) continue;
        const d = (+l.dr || 0) - (+l.cr || 0);
        bal = r2(bal + (kind === 'customer' ? d : -d));
        rows.push({ date: e.date, ref: e.ref, desc: e.desc, acc: l.acc, dr: +l.dr || 0, cr: +l.cr || 0, bal });
      }
    }
    return rows;
  }

  /* ---------- Schedules: fixed assets, prepaid, unearned, interest ----------
     Each schedule knows how much it should have recognised by a date; the automatic
     adjusting entries record the difference. */
  function scheduleRecorded(sid) {
    let s = 0;
    for (const j of state.journals) if (j.auto && j.auto.sid === sid && !j.reversedBy) s += j.lines.reduce((a, l) => a + (+l.dr || 0), 0);
    return r2(s);
  }
  /** Cost of a purchased asset: price + freight − discounts credited to it. */
  function billCost(e) {
    const disc = (e.payments || []).filter(p => (p.discAcc || e.account) === e.account).reduce((s, p) => s + (+p.discount || 0), 0);
    return r2(e.amount + (e.freight ? +e.freight.amount || 0 : 0) - disc);
  }
  function schedCost(s) {
    const doc = s.docId && state.expenses.find(x => x.id === s.docId);
    return doc ? billCost(doc) : +s.cost || 0;
  }
  /** Total the schedule should have recognised by `asOf` (including any opening accumulated). */
  function schedTarget(s, asOf) {
    if (s.void) return 0;
    if (s.type === 'depr') {
      const end = s.disposed && s.disposed < asOf ? s.disposed : asOf;
      const base = r2(schedCost(s) - (+s.salvage || 0));
      if (!(s.life > 0) || base <= 0) return 0;
      return r2(Math.min(base, base / (s.life * 12) * monthsBetween(s.start, end)));
    }
    if (s.type === 'prepaid' || s.type === 'unearned') {
      if (!(s.months > 0)) return 0;
      return r2(s.amount * Math.min(s.months, monthsBetween(s.start, asOf)) / s.months);
    }
    if (s.type === 'interest') {
      const end = [asOf, s.end, s.settled].filter(Boolean).sort()[0];
      return r2(s.principal * s.rate / 100 * monthsBetween(s.start, end) / 12);
    }
    return 0;
  }
  const schedDone = s => r2(scheduleRecorded(s.id) + (+s.accumStart || 0) + (+s.direct || 0));
  function schedDue(s, asOf) { return r2(Math.max(0, schedTarget(s, asOf) - schedDone(s))); }
  /** Depreciation expense account of a registered asset (its own account by asset type). */
  const deprExp = s => (s.expAcc && account(s.expAcc)) ? s.expAcc : (DEPR_EXP_OF[s.acc] && account(DEPR_EXP_OF[s.acc]) ? DEPR_EXP_OF[s.acc] : '5601');
  /** Where accrued interest of a note / loan sits: interest receivable / interest payable. */
  const intAcc = s => (s.accAcc && account(s.accAcc)) ? s.accAcc : (s.side === 'rev' ? '1204' : '2303');
  const SCHED_LINES = {
    depr: (s, v) => [{ acc: deprExp(s), dr: v, cr: 0 }, { acc: s.accum, dr: 0, cr: v }],
    prepaid: (s, v) => [{ acc: s.acc, dr: v, cr: 0 }, { acc: PREPAID_ACCS.includes(s.asset) ? s.asset : '1401', dr: 0, cr: v }],
    unearned: (s, v) => [s.contactId ? { acc: '2401', dr: v, cr: 0, ct: s.contactId } : { acc: '2401', dr: v, cr: 0 }, { acc: s.acc, dr: 0, cr: v }],
    interest: (s, v) => s.side === 'rev' ? [{ acc: intAcc(s), dr: v, cr: 0 }, { acc: '4601', dr: 0, cr: v }] : [{ acc: '5704', dr: v, cr: 0 }, { acc: intAcc(s), dr: 0, cr: v }],
  };
  const SCHED_DESC = {
    depr: s => ({ ar: 'إهلاك ' + s.name, en: 'Depreciation – ' + s.name }),
    prepaid: s => ({ ar: 'تسوية مصروف مقدم: ' + s.name, en: 'Prepaid expense used – ' + s.name }),
    unearned: s => ({ ar: 'تسوية إيراد مقدم تم اكتسابه: ' + s.name, en: 'Unearned revenue earned – ' + s.name }),
    interest: s => s.side === 'rev' ? { ar: 'إيراد فوائد مستحق: ' + s.name, en: 'Accrued interest revenue – ' + s.name } : { ar: 'مصروف فوائد مستحق: ' + s.name, en: 'Accrued interest expense – ' + s.name },
  };
  /** The automatic adjusting entries due by `asOf`. */
  function autoAdjustments(asOf) {
    return (state.schedules || []).map(s => {
      const v = schedDue(s, asOf);
      if (v <= 0.004) return null;
      return { sid: s.id, type: s.type, name: s.name, amount: v, lines: SCHED_LINES[s.type](s, v), desc: SCHED_DESC[s.type](s) };
    }).filter(Boolean);
  }
  /** Interest owed on a note / loan up to `date`, and how much of it was already accrued. */
  function interestAt(s, date) {
    const total = schedTarget(s, date);
    const accrued = scheduleRecorded(s.id);
    return { interest: r2(Math.max(0, total - (+s.direct || 0))), accrued: r2(Math.min(accrued, Math.max(0, total - (+s.direct || 0)))) };
  }
  const openInterest = doc => (state.schedules || []).find(s => s.type === 'interest' && s.docId === doc.id && !s.settled && !s.void);
  /** Close an interest schedule on payment; what is left of the principal continues on a new one. */
  function settleInterest(s, date, info, remaining) {
    s.settled = date;
    s.direct = r2((+s.direct || 0) + Math.max(0, info.interest - info.accrued));
    if (remaining > 0.004) state.schedules.push({ ...s, id: uid(), principal: r2(remaining), start: date, settled: undefined, direct: 0 });
  }
  /** Accumulated depreciation of one registered asset (opening + recorded). */
  const assetAccum = s => r2((+s.accumStart || 0) + scheduleRecorded(s.id));

  /* ---------- Rules every posting must pass ---------- */
  /** Last closing date: nothing may be recorded or cancelled on or before it. */
  function lockDate() {
    let d = null;
    for (const j of state.journals) if (j.kind === 'closing' && (!d || j.date > d)) d = j.date;
    return d;
  }
  function guardDate(date) {
    if (!date) fail('التاريخ مطلوب', 'A date is required');
    const L = lockDate();
    if (L && date <= L) fail('الفترة مقفلة حتى ' + L + ' (بعد قيود الإقفال)؛ لا يمكن التسجيل أو الإلغاء بتاريخ ' + date,
      'The books are closed through ' + L + '; nothing can be recorded or cancelled on ' + date);
  }
  /** Every entry must have ≥ 2 lines, no negative or two-sided lines, known accounts, and debits = credits. */
  function checkLines(lines) {
    let dr = 0, cr = 0, n = 0;
    for (const l of lines) {
      const d = +l.dr || 0, c = +l.cr || 0;
      if (!isFinite(d) || !isFinite(c) || d < 0 || c < 0) fail('لا يُقبل مبلغ سالب في القيد', 'Negative amounts are not allowed');
      if (d && c) fail('السطر الواحد إما مدين أو دائن', 'A line is either a debit or a credit');
      if (!account(l.acc)) fail('حساب غير معروف: ' + l.acc, 'Unknown account: ' + l.acc);
      if (d || c) n++;
      dr += d; cr += c;
    }
    if (n < 2) fail('القيد يحتاج سطرين على الأقل', 'An entry needs at least two lines');
    if (Math.abs(r2(dr) - r2(cr)) > 0.004 || r2(dr) <= 0) fail('القيد غير متوازن: المدين ' + r2(dr) + ' والدائن ' + r2(cr), 'Unbalanced entry: debit ' + r2(dr) + ', credit ' + r2(cr));
  }
  /** Debtors (1201) and Creditors (2101) lines must name the customer / supplier (on the line or the entry). */
  function checkContact(lines, contactId) {
    for (const l of lines) {
      if (!((+l.dr || 0) || (+l.cr || 0))) continue;
      const id = l.ct || contactId;
      const c = id ? state.contacts.find(x => x.id === id) : null;
      if (l.acc === '1201' && !(c && c.kind === 'customer')) fail('اختر العميل: القيد يمس حساب المدينين (العملاء)', 'Choose the customer: the entry uses Debtors (customers)');
      if (l.acc === '2101' && !(c && c.kind === 'supplier')) fail('اختر المورد: القيد يمس حساب الدائنين (الموردين)', 'Choose the supplier: the entry uses Creditors (suppliers)');
    }
  }
  const posAmount = v => { if (!isFinite(v) || v <= 0) fail('أدخل مبلغاً أكبر من صفر', 'Enter an amount above zero'); };
  /** Cash in an account on a date (end of day). */
  const cashOn = (acc, date) => balOf(acc, sums(ledger(), null, date));
  /**
   * Nothing can be paid out of the treasury / bank beyond what is there: if new entries would
   * leave a cash account negative on any day from their date on, they are refused.
   */
  function guardCash(list, replaced) {
    // `replaced`: entries an edit takes away (their cash comes back before the new ones are checked)
    replaced = replaced || [];
    const accs = new Set();
    let from = null;
    const mark = (e, l) => { if (CASH_CODES.includes(l.acc)) { accs.add(l.acc); if (!from || e.date < from) from = e.date; } };
    list.forEach(e => (e.lines || []).forEach(l => { if ((+l.cr || 0) > 0.004) mark(e, l); }));
    replaced.forEach(e => (e.lines || []).forEach(l => { if ((+l.dr || 0) > 0.004) mark(e, l); }));
    if (!accs.size) return;
    const E = ledger();
    for (const acc of accs) {
      const base = {}, delta = {};
      const add = (m, d, v) => { m[d] = (m[d] || 0) + v; };
      E.forEach(e => e.lines.forEach(l => { if (l.acc === acc) add(base, e.date, (+l.dr || 0) - (+l.cr || 0)); }));
      list.forEach(e => (e.lines || []).forEach(l => { if (l.acc === acc) add(delta, e.date, (+l.dr || 0) - (+l.cr || 0)); }));
      replaced.forEach(e => (e.lines || []).forEach(l => { if (l.acc === acc) add(delta, e.date, (+l.cr || 0) - (+l.dr || 0)); }));
      let before = 0, cum = 0;
      for (const d of [...new Set([...Object.keys(base), ...Object.keys(delta)])].sort()) {
        before += base[d] || 0; cum += delta[d] || 0;
        const after = before + cum;
        if (d >= from && after < -0.004 && cum < -0.004) {
          const a = account(acc);
          fail('الرصيد في «' + a.ar + '» لا يكفي: المتاح بتاريخ ' + d + ' هو ' + fmtN(Math.max(0, before)) + ' والمطلوب ' + fmtN(-cum) +
            '. سجّل رأس المال أو التمويل أولاً، أو اختر الشراء على الحساب أو بكمبيالة.',
            'Not enough in ' + a.en + ': ' + fmtN(Math.max(0, before)) + ' available on ' + d + ', ' + fmtN(-cum) + ' needed. Record capital or financing first, or buy on account or by note.');
        }
      }
    }
  }
  const nonNeg = (v, ar, en) => { if (!isFinite(+v) || +v < 0) fail('لا يُقبل رقم سالب: ' + ar, 'No negative numbers: ' + en); };
  const contactOk = (id, kind) => !!state.contacts.find(c => c.id === id && c.kind === kind);

  function invoiceStatus(inv) {
    if (inv.voided) return 'void';
    const open = docOpen('invoice', inv);
    if (open <= 0.004) return 'paid';
    const pr = planRows(inv, 'invoice');
    const late = pr ? pr.some(r => r.open > 0.004 && r.due < today()) : (inv.dueDate && inv.dueDate < today());
    if (late) return 'overdue';
    return open < invCalc(inv).total - 0.004 ? 'partial' : 'pending';
  }
  function expenseStatus(e) {
    if (e.voided) return 'void';
    const open = docOpen('bill', e);
    if (open <= 0.004) return 'paid';
    const pr = planRows(e, 'bill');
    const late = pr ? pr.some(r => r.open > 0.004 && r.due < today()) : (e.dueDate && e.dueDate < today());
    if (late) return 'overdue';
    return open < expCalc(e).total - 0.004 ? 'partial' : 'unpaid';
  }

  /* ---------- Review: accounting errors and things left to do ---------- */
  function audit(asOf) {
    const out = [];
    const add = (sev, ar, en, link) => out.push({ sev, ar, en, link: link || '' });
    const E = ledger();
    const m = sums(E, null, asOf);
    // 1. balances on the wrong side
    for (const a of state.accounts) {
      if (!m[a.code] || a.code === '3201' || a.code === '3401') continue;
      const b = balance(a, m);
      if (b >= -0.004) continue;
      if (CASH_CODES.includes(a.code)) add('error', 'رصيد ' + a.ar + ' سالب (' + fmtN(b) + '): المدفوع أكبر من المتاح', a.en + ' is negative (' + fmtN(b) + '): more paid out than available', '#banks');
      else if (a.code === '1150') add('error', 'رصيد المخزون سالب (' + fmtN(b) + '): تكلفة المبيعات أكبر من المشتريات', 'Inventory is negative (' + fmtN(b) + ')', '#reports/ledger');
      else add('warning', 'رصيد ' + a.ar + ' في غير طبيعته (' + fmtN(b) + ')', a.en + ' has an abnormal balance (' + fmtN(b) + ')', '#reports/ledger');
    }
    // 2. accumulated depreciation above cost
    for (const [asset, acc] of Object.entries(ACCUM_OF)) {
      if (balOf(acc, m) > balOf(asset, m) + 0.004) add('error', account(acc).ar + ' أكبر من تكلفة ' + account(asset).ar, account(acc).en + ' exceeds the cost', '#position');
    }
    // 3. adjusting entries not yet recorded
    const pend = autoAdjustments(asOf);
    if (pend.length) add('warning', pend.length + ' تسوية تلقائية مستحقة حتى ' + asOf + ' لم تُسجل (إهلاك، مقدمات، فوائد) بقيمة ' + fmtN(pend.reduce((s, x) => s + x.amount, 0)),
      pend.length + ' automatic adjustments due by ' + asOf + ' are not recorded', '#period');
    // 4. fixed assets with no register (their depreciation cannot be automatic)
    for (const [asset, acc] of Object.entries(ACCUM_OF)) {
      const reg = (state.schedules || []).filter(s => s.type === 'depr' && s.acc === asset && !s.void && !(s.disposed && s.disposed <= asOf));
      const regCost = r2(reg.reduce((s, x) => s + schedCost(x), 0));
      const bal = balOf(asset, m);
      if (bal > regCost + 0.004) add('warning', 'أصول في ' + account(asset).ar + ' بقيمة ' + fmtN(bal - regCost) + ' غير مسجلة في سجل الأصول؛ لن يُحسب إهلاكها تلقائياً', 'Assets in ' + account(asset).en + ' worth ' + fmtN(bal - regCost) + ' are not in the asset register', '#position');
      const regAcc = r2(reg.reduce((s, x) => s + assetAccum(x), 0));
      if (balOf(acc, m) > regAcc + 0.004) add('info', account(acc).ar + ': إهلاك بقيمة ' + fmtN(balOf(acc, m) - regAcc) + ' مسجل يدوياً خارج سجل الأصول', 'Depreciation of ' + fmtN(balOf(acc, m) - regAcc) + ' was recorded outside the register', '#position');
    }
    // 5. prepaid expenses with no period set
    const prepaidLeft = r2((state.schedules || []).filter(s => s.type === 'prepaid' && !s.void).reduce((s, x) => s + Math.max(0, x.amount - scheduleRecorded(x.id)), 0));
    const prepaidBal = r2(PREPAID_ACCS.reduce((s, c) => s + balOf(c, m), 0));
    if (prepaidBal > prepaidLeft + 0.004) add('warning', 'مصروفات مقدمة بقيمة ' + fmtN(prepaidBal - prepaidLeft) + ' بلا مهلة محددة؛ لن تُستهلك تلقائياً', 'Prepaid expenses of ' + fmtN(prepaidBal - prepaidLeft) + ' have no period set', '#position');
    // 6. overdue documents and instalments
    let lateR = 0, lateRn = 0, lateP = 0, latePn = 0;
    state.invoices.forEach(i => { if (invoiceStatus(i) === 'overdue') { lateRn++; lateR += docOpen('invoice', i); } });
    state.expenses.forEach(e => { if (expenseStatus(e) === 'overdue') { latePn++; lateP += docOpen('bill', e); } });
    if (lateRn) add('warning', lateRn + ' مستند عملاء متأخر التحصيل بقيمة ' + fmtN(lateR), lateRn + ' overdue customer documents (' + fmtN(lateR) + ')', '#invoices');
    if (latePn) add('warning', latePn + ' مستند موردين متأخر السداد بقيمة ' + fmtN(lateP), latePn + ' overdue supplier documents (' + fmtN(lateP) + ')', '#expenses');
    // 7. supplier discounts about to expire
    const soon = addDays(today(), 3);
    state.expenses.forEach(e => {
      const ti = termsInfo(e);
      if (ti && !e.plan && !e.voided && docOpen('bill', e) > 0.004 && ti.deadline >= today() && ti.deadline <= soon)
        add('info', 'خصم ' + ti.pct + '% على ' + e.number + ' متاح حتى ' + ti.deadline, ti.pct + '% discount on ' + e.number + ' available until ' + ti.deadline, '#expenses');
    });
    // 8. Debtors / Creditors lines with no customer / supplier
    let noParty = 0;
    E.forEach(e => e.lines.forEach(l => { if ((l.acc === '1201' || l.acc === '2101') && !lineParty(e, l)) noParty++; }));
    if (noParty) add('warning', noParty + ' سطر على المدينين أو الدائنين بلا عميل أو مورد', noParty + ' Debtors/Creditors lines name no customer or supplier', '#contacts');
    // 9. notes and loans past maturity
    (state.schedules || []).forEach(s => {
      if (s.type === 'interest' && !s.settled && !s.void && s.end && s.end < asOf) add('warning', s.name + ': تاريخ الاستحقاق ' + s.end + ' مضى ولم تُسدد', s.name + ': matured on ' + s.end + ' and not settled', '#position');
    });
    // 10. entries dated after today
    const future = E.filter(e => e.date > today()).length;
    if (future) add('info', future + ' قيد بتاريخ لاحق لليوم', future + ' entries are dated after today', '#journal');
    // 11. the equation
    const bs = balanceSheet(E, asOf, null);
    if (!bs.ok) add('error', 'قائمة المركز المالي غير متوازنة', 'The balance sheet does not balance', '#reports/balance');
    return out;
  }

  /* ---------- Mutations ---------- */
  function pushJournal(d) {
    state.seq.je++;
    const j = { id: uid(), number: 'JE-' + pad4(state.seq.je), kind: 'regular', ...d };
    if (!j.contactId) delete j.contactId;
    j.lines = j.lines.filter(l => (+l.dr || 0) || (+l.cr || 0)).map(l => {
      const x = { acc: l.acc, dr: r2(l.dr), cr: r2(l.cr) };
      if (l.ct) x.ct = l.ct;
      return x;
    });
    state.journals.push(j);
    return j;
  }

  const api = {
    get state() { return state; },
    DEFAULT_ACCOUNTS, SYSTEM_CODES, TYPES, CASH_CODES, CONTACT_ACCS, ADVANCE_ACC, NOTE_ACCS, FY, FY_START,
    load, save, connectRemote,
    get syncStatus() { return remote.status; },
    get current() { return current; },
    companies: () => index.list.slice(),
    lastCompany: () => index.list.some(c => c.id === index.last) ? index.last : null,
    /** Size of a company's book (entries and documents) for the start page. */
    companyInfo(id) {
      const st = id === current ? state : parseBook(ls.get(BOOK_KEY(id)));
      return st ? { docs: st.journals.length + st.invoices.length + st.expenses.length, contacts: st.contacts.length } : null;
    },
    openCompany, createCompany, closeCompany, deleteCompany, cashOn,
    util: { pad, iso, parse, addDays, addMonths, daysBetween, monthsBetween, today, r2, uid, vatOf },
    ACCUM_OF, NO_VAT_EXP, VAT_STD, discountSplit, termsInfo, autoDiscountPct,
    DEPR_EXP_OF, DEPR_EXP_CODES, PREPAID_ACCS, prepaidFor, deprExp, intAcc, isTemp, closeMethod,
    ledger, sums, balance, balOf, account, debitNormal, invCalc, expCalc, liabFor, invoiceEntries, billEntries,
    incomeStatement, balanceSheet, equityChanges, cashFlow, trialBalance, worksheet, closingPreview,
    closingInfo, postClosingTB, accountClasses, ownerCapital, invCard, invCostFor,
    /** The accounting period: the calendar year unless the user set other dates in Settings. */
    periodOf() {
      const s = state.settings || {};
      const ok = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
      const custom = ok(s.periodStart) && ok(s.periodEnd) && s.periodStart <= s.periodEnd;
      return custom ? { start: s.periodStart, end: s.periodEnd, custom: true } : { start: (+s.year || FY) + '-01-01', end: (+s.year || FY) + '-12-31', custom: false };
    },
    vatFor, invoiceStatus, expenseStatus, contactBalance, statement, lockDate, openItems, docOpen, planRows, nextDue,
    autoAdjustments, schedTarget, schedDue, scheduleRecorded, schedCost, assetAccum, interestAt, openInterest, audit,

    /* Every posting goes through these checks: valid amounts, balanced entries,
       a customer/supplier on Debtors/Creditors lines, and no dates in a closed period.
       Posted entries are never deleted — they are cancelled by a reversing entry. */

    /** Sales invoice. d: {customerId, date, dueDate, account, desc, list, tradePct, amount, vatRate, cost,
     *  recv ('1201'|'1202'), noteDue, noteRate, terms, plan, freight, receipts (initial)} */
    addInvoice(d) {
      guardDate(d.date); posAmount(d.amount);
      ['cost', 'vatRate', 'tradePct', 'noteRate'].forEach(k => nonNeg(d[k] || 0, k, k));
      const draft = { receipts: [], ...d };
      const c = invCalc(draft);
      const owed = r2(c.total - c.initial);
      if (c.initial > c.total + 0.004) fail('المحصل أكبر من إجمالي الفاتورة', 'Collected exceeds the invoice total');
      if (owed > 0.004 && !contactOk(d.customerId, 'customer')) fail('اختر العميل: جزء من المبلغ على الحساب', 'Choose the customer: part of the amount is on account');
      if (d.plan && !(d.plan.n >= 1 && d.plan.first)) fail('حدد عدد الأقساط وتاريخ أول قسط', 'Set the number of instalments and the first due date');
      if (d.recv === '1202' && !d.noteDue) fail('حدد تاريخ استحقاق الكمبيالة', 'Set the note due date');
      if (d.account === '4501' && !(+d.cost >= 0)) fail('أدخل تكلفة البضاعة المباعة', 'Enter the cost of goods sold');
      if (d.unearned && !(+d.unearned.months > 0 && d.unearned.start)) fail('حدد بداية المدة وعدد أشهرها', 'Set the start and number of months');
      guardCash(invoiceEntries({ ...draft, id: 'new', number: '—' }));
      state.seq.inv++;
      const inv = { id: uid(), number: 'INV-' + d.date.slice(0, 4) + '-' + pad4(state.seq.inv), ...draft };
      state.invoices.push(inv);
      // revenue received for a coming period is earned month by month (automatic adjusting entries)
      if (inv.unearned) state.schedules.push({ id: uid(), type: 'unearned', acc: inv.account, name: inv.desc, amount: r2(inv.amount), start: inv.unearned.start, months: +inv.unearned.months, docId: inv.id });
      if (inv.recv === '1202' && +inv.noteRate > 0 && owed > 0) {
        state.schedules.push({ id: uid(), type: 'interest', side: 'rev', name: L('كمبيالة ', 'Note ') + inv.number, principal: owed, rate: +inv.noteRate, start: inv.date, end: inv.noteDue, docId: inv.id, contactId: inv.customerId });
      }
      logOp('sale', (inv.account === '4501' ? 'بيع بضاعة: ' : 'إيراد: ') + tx2(inv.desc), 'Sale / revenue: ' + tx2(inv.desc), { date: inv.date, ref: inv.number, amount: c.total, t: 'inv', tid: inv.id });
      save(); return inv;
    },

    /** Purchase / expense. d: {supplierId, date, dueDate, account, desc, list, tradePct, amount, vatRate, liab,
     *  noteDue, noteRate, terms, plan, freight, asset {salvage, life, start}, prepaid {acc, start, months}, payments (initial)} */
    addExpense(d) {
      guardDate(d.date); posAmount(d.amount);
      ['vatRate', 'tradePct', 'noteRate'].forEach(k => nonNeg(d[k] || 0, k, k));
      const draft = { payments: [], liab: d.liab || liabFor(d.account, d.supplierId), ...d };
      if (!draft.liab) draft.liab = liabFor(d.account, d.supplierId);
      const c = expCalc(draft);
      const owed = r2(c.total - c.initial);
      if (c.initial > c.total + 0.004) fail('المدفوع أكبر من الإجمالي', 'Paid exceeds the total');
      if (owed > 0.004 && ['2101', '2102', '2502'].includes(draft.liab) && !contactOk(d.supplierId, 'supplier')) fail('اختر المورد: جزء من المبلغ على الحساب', 'Choose the supplier: part of the amount is on account');
      if (d.plan && !(d.plan.n >= 1 && d.plan.first)) fail('حدد عدد الأقساط وتاريخ أول قسط', 'Set the number of instalments and the first due date');
      if (NOTE_ACCS.includes(draft.liab) && owed > 0.004 && !d.noteDue) fail('حدد تاريخ استحقاق الكمبيالة', 'Set the note due date');
      if (d.asset && ACCUM_OF[d.account] && !(+d.asset.life > 0)) fail('أدخل العمر الإنتاجي للأصل', 'Enter the asset\'s useful life');
      if (d.asset && +d.asset.salvage > d.amount + (d.freight ? +d.freight.amount || 0 : 0)) fail('قيمة الخردة أكبر من التكلفة', 'Salvage exceeds the cost');
      if (PREPAID_ACCS.includes(d.account) && d.prepaid && !(+d.prepaid.months > 0 && d.prepaid.acc && d.prepaid.start)) fail('حدد المهلة: حساب المصروف وتاريخ البداية وعدد الأشهر', 'Set the period: expense account, start date and months');
      guardCash(billEntries({ ...draft, id: 'new', number: '—' }));
      state.seq.exp++;
      const e = { id: uid(), number: 'EXP-' + pad4(state.seq.exp), ...draft };
      state.expenses.push(e);
      if (e.asset && ACCUM_OF[e.account]) state.schedules.push({ id: uid(), type: 'depr', acc: e.account, accum: ACCUM_OF[e.account], name: e.desc, salvage: +e.asset.salvage || 0, life: +e.asset.life, start: e.asset.start || e.date, docId: e.id });
      if (PREPAID_ACCS.includes(e.account) && e.prepaid) state.schedules.push({ id: uid(), type: 'prepaid', acc: e.prepaid.acc, asset: e.account, name: e.desc, amount: r2(e.amount), start: e.prepaid.start, months: +e.prepaid.months, docId: e.id });
      if (NOTE_ACCS.includes(e.liab) && +e.noteRate > 0 && owed > 0) state.schedules.push({ id: uid(), type: 'interest', side: 'exp', name: L('كمبيالة ', 'Note ') + e.number, principal: owed, rate: +e.noteRate, start: e.date, end: e.noteDue, docId: e.id, contactId: e.supplierId });
      logOp('purchase', 'شراء / مصروف: ' + tx2(e.desc), 'Purchase / expense: ' + tx2(e.desc), { date: e.date, ref: e.number, amount: c.total, t: 'exp', tid: e.id });
      save(); return e;
    },

    /**
     * Collect from a customer / pay a supplier against several items at once.
     * rows: [{docId} | {journal: true}, settle] — `settle` is the part of the balance cleared (VAT included).
     * A cash discount applies automatically when the date is inside the document's discount period;
     * interest on interest-bearing notes is added to what is paid.
     */
    settle(kind, partyId, date, via, rows) {
      guardDate(date);
      const isCust = kind === 'customer';
      if (!contactOk(partyId, kind)) fail(isCust ? 'اختر العميل' : 'اختر المورد', isCust ? 'Choose the customer' : 'Choose the supplier');
      if (!account(via)) fail('اختر طريقة السداد', 'Choose how it is paid');
      const list = (rows || []).filter(r => +r.settle > 0);
      if (!list.length) fail('حدد مستنداً واحداً على الأقل ومبلغه', 'Pick at least one item and its amount');
      let cashTotal = 0, jTotal = 0;
      const plan = list.map(r => {
        const s = r2(+r.settle);
        if (r.docId) {
          const doc = (isCust ? state.invoices : state.expenses).find(x => x.id === r.docId);
          if (!doc || doc.voided) fail('المستند غير متاح', 'Document not available');
          const open = docOpen(isCust ? 'invoice' : 'bill', doc);
          if (s > open + 0.004) fail('المبلغ أكبر من المتبقي على ' + doc.number, 'Amount exceeds the balance of ' + doc.number);
          const d = discountSplit(s, autoDiscountPct(doc, date), doc.vatRate);
          const si = openInterest(doc);
          const intr = si ? interestAt(si, date) : null;
          cashTotal += d.cash + (intr ? intr.interest : 0);
          return { doc, s, d, si, intr, open };
        }
        jTotal += s; cashTotal += s;
        return { s };
      });
      if (jTotal > 0.004) {
        const oi = openItems(partyId, kind);
        const jOpen = r2(oi.items.filter(x => x.type === 'journal').reduce((a, x) => a + x.open, 0));
        if (jTotal > jOpen + 0.004) fail('المبلغ أكبر من الرصيد المفتوح', 'Amount exceeds the open balance');
      }
      if (via === ADVANCE_ACC[kind] && cashTotal > contactBalance(partyId, kind, 'advance') + 0.004) fail('رصيد الدفعات المقدمة لا يكفي', 'Not enough advance balance');
      if (!isCust) guardCash([{ date, lines: [{ acc: via, dr: 0, cr: r2(cashTotal) }] }]);
      for (const p of plan) {
        if (!p.doc) continue;
        const rec = { id: uid(), date, amount: r2(p.d.cash + (p.intr ? p.intr.interest : 0)) };
        rec[isCust ? 'to' : 'from'] = via;
        if (p.d.net) rec.discount = p.d.net;
        if (p.d.vat) rec.discountVat = p.d.vat;
        if (!isCust && p.d.net) rec.discAcc = discAccFor(p.doc);
        if (p.intr && p.intr.interest > 0) { rec.interest = p.intr.interest; rec.interestAccrued = p.intr.accrued; if (p.intr.accrued > 0.004) rec.accAcc = intAcc(p.si); }
        if (p.si) settleInterest(p.si, date, p.intr, r2(p.open - p.s));
        (isCust ? (p.doc.receipts = p.doc.receipts || []) : (p.doc.payments = p.doc.payments || [])).push(rec);
      }
      if (jTotal > 0.004) {
        const ctl = isCust ? '1201' : '2101', amt = r2(jTotal);
        pushJournal({ date, contactId: partyId, desc: isCust ? { ar: 'تحصيل من العميل', en: 'Collection from customer' } : { ar: 'سداد للمورد', en: 'Payment to supplier' },
          lines: isCust ? [{ acc: via, dr: amt, cr: 0 }, { acc: ctl, dr: 0, cr: amt, ct: partyId }] : [{ acc: ctl, dr: amt, cr: 0, ct: partyId }, { acc: via, dr: 0, cr: amt }] });
      }
      const who = (state.contacts.find(c => c.id === partyId) || {}).name || '';
      const docs = plan.filter(p => p.doc);
      logOp(isCust ? 'collect' : 'pay', (isCust ? 'تحصيل من العميل ' : 'سداد للمورد ') + who, (isCust ? 'Collection from ' : 'Payment to ') + who,
        { date, ref: docs.map(p => p.doc.number).join('، '), amount: r2(cashTotal), t: docs.length === 1 ? (isCust ? 'inv' : 'exp') : null, tid: docs.length === 1 ? docs[0].doc.id : null });
      save();
    },
    /** Single document receipt (kept for documents with no customer, e.g. accrued expenses). */
    addPayment(id, p) {
      const e = state.expenses.find(x => x.id === id);
      if (!e || e.voided) fail('المستند غير متاح', 'Document not available');
      guardDate(p.date); posAmount(+p.amount);
      if (+p.amount > docOpen('bill', e) + 0.004) fail('المبلغ أكبر من المتبقي', 'Amount exceeds the balance due');
      guardCash([{ date: p.date, lines: [{ acc: p.from, dr: 0, cr: r2(p.amount) }] }]);
      e.payments = e.payments || [];
      e.payments.push({ id: uid(), ...p });
      logOp('pay', 'سداد: ' + tx2(e.desc), 'Payment: ' + tx2(e.desc), { date: p.date, ref: e.number, amount: r2(p.amount), t: 'exp', tid: e.id });
      save();
    },
    addReceipt(id, r) {
      const inv = state.invoices.find(x => x.id === id);
      if (!inv || inv.voided) fail('الفاتورة غير متاحة', 'Invoice not available');
      guardDate(r.date);
      const settled = r2(cashPart(r) + (+r.discount || 0) + (+r.discountVat || 0));
      if ((+r.amount || 0) < 0 || (+r.discount || 0) < 0 || (+r.discountVat || 0) < 0 || settled <= 0) fail('أدخل مبلغاً أكبر من صفر', 'Enter an amount above zero');
      if (settled > docOpen('invoice', inv) + 0.004) fail('المبلغ أكبر من المتبقي على الفاتورة', 'Amount exceeds the invoice balance');
      inv.receipts = inv.receipts || [];
      inv.receipts.push({ id: uid(), ...r });
      logOp('collect', 'تحصيل: ' + tx2(inv.desc), 'Collection: ' + tx2(inv.desc), { date: r.date, ref: inv.number, amount: r2(r.amount), t: 'inv', tid: inv.id });
      save();
    },

    /** Several entries recorded together (all checked first, so either all are saved or none).
     *  meta: how the operations log names them ({kind, ar, en}); without it each is logged as an entry. */
    addJournals(list, meta) {
      list.forEach(d => { guardDate(d.date); checkLines(d.lines); checkContact(d.lines, d.contactId); });
      guardCash(list);
      const out = list.map(pushJournal);
      const total = j => r2(j.lines.reduce((s, l) => s + (+l.dr || 0), 0));
      if (meta) logOp(meta.kind, meta.ar, meta.en, { date: out[0].date, ref: out.map(j => j.number).join('، '), amount: meta.amount != null ? meta.amount : total(out[0]), t: 'je', tid: out[0].id });
      else out.forEach(j => {
        const kind = j.capital ? 'capital' : j.opening ? 'opening' : j.kind === 'closing' ? 'closing' : j.kind === 'adjusting' ? 'adjust' : 'journal';
        logOp(kind, tx2(j.desc), tx2(j.desc), { date: j.date, ref: j.number, amount: total(j), t: 'je', tid: j.id });
      });
      save();
      return out;
    },
    addJournal(d, meta) { return api.addJournals([d], meta)[0]; },

    /** Advance from a customer (→ 2401) or to a supplier (→ 1403); optionally earned / used over a period. */
    addAdvance(kind, d) {
      guardDate(d.date); posAmount(+d.amount);
      if (!contactOk(d.partyId, kind)) fail(kind === 'customer' ? 'اختر العميل' : 'اختر المورد', kind === 'customer' ? 'Choose the customer' : 'Choose the supplier');
      const amt = r2(d.amount), adv = ADVANCE_ACC[kind];
      const lines = kind === 'customer' ? [{ acc: d.cash, dr: amt, cr: 0 }, { acc: adv, dr: 0, cr: amt, ct: d.partyId }] : [{ acc: adv, dr: amt, cr: 0, ct: d.partyId }, { acc: d.cash, dr: 0, cr: amt }];
      checkLines(lines);
      guardCash([{ date: d.date, lines }]);
      if (kind === 'customer' && d.earn && +d.earn.months > 0 && !account(d.earn.acc)) fail('اختر حساب الإيراد', 'Choose the revenue account');
      const j = pushJournal({ date: d.date, contactId: d.partyId, desc: d.desc || (kind === 'customer' ? { ar: 'تحصيل مقدم من العميل', en: 'Advance received from customer' } : { ar: 'سداد مقدم للمورد', en: 'Advance paid to supplier' }), lines });
      if (kind === 'customer' && d.earn && +d.earn.months > 0) state.schedules.push({ id: uid(), type: 'unearned', acc: d.earn.acc, name: tx2(j.desc) + ' – ' + (state.contacts.find(c => c.id === d.partyId) || {}).name, amount: amt, start: d.earn.start || d.date, months: +d.earn.months, contactId: d.partyId, jid: j.id });
      logOp('advance', tx2(j.desc) + ' – ' + ((state.contacts.find(c => c.id === d.partyId) || {}).name || ''), tx2(j.desc), { date: d.date, ref: j.number, amount: amt, t: 'je', tid: j.id });
      save(); return j;
    },

    /** Loan received; with an interest rate its interest accrues automatically until it is repaid. */
    addLoan(d) {
      guardDate(d.date); posAmount(+d.amount); nonNeg(d.rate || 0, 'نسبة الفائدة', 'interest rate');
      const amt = r2(d.amount);
      const lines = [{ acc: d.cash, dr: amt, cr: 0 }, { acc: d.loan, dr: 0, cr: amt }];
      checkLines(lines);
      const j = pushJournal({ date: d.date, desc: d.desc || { ar: 'الحصول على قرض', en: 'Loan received' }, lines });
      if (+d.rate > 0) state.schedules.push({ id: uid(), type: 'interest', side: 'exp', name: (account(d.loan) || {}).ar + ' ' + j.number, principal: amt, rate: +d.rate, start: d.date, end: d.end || null, loanAcc: d.loan, jid: j.id });
      logOp('loan', 'الحصول على قرض' + (+d.rate > 0 ? ' بفائدة ' + d.rate + '%' : ''), 'Loan received', { date: d.date, ref: j.number, amount: amt, t: 'je', tid: j.id });
      save(); return j;
    },
    /** Repay (part of) a loan with its interest to date. */
    repayLoan(sid, d) {
      const s = state.schedules.find(x => x.id === sid && x.type === 'interest' && x.loanAcc);
      if (!s || s.settled) fail('القرض غير متاح', 'Loan not available');
      guardDate(d.date); posAmount(+d.principal);
      if (+d.principal > s.principal + 0.004) fail('المبلغ أكبر من أصل القرض', 'Amount exceeds the principal');
      const info = interestAt(s, d.date);
      const lines = [{ acc: s.loanAcc, dr: r2(d.principal), cr: 0 }];
      if (info.accrued > 0.004) lines.push({ acc: intAcc(s), dr: info.accrued, cr: 0 });
      if (info.interest - info.accrued > 0.004) lines.push({ acc: '5704', dr: r2(info.interest - info.accrued), cr: 0 });
      lines.push({ acc: d.cash, dr: 0, cr: r2(+d.principal + info.interest) });
      checkLines(lines);
      guardCash([{ date: d.date, lines }]);
      const j = pushJournal({ date: d.date, desc: { ar: 'سداد ' + s.name + ' وفوائده', en: 'Repayment of ' + s.name + ' with interest' }, lines });
      settleInterest(s, d.date, info, r2(s.principal - d.principal));
      logOp('repay', tx2(j.desc), tx2(j.desc), { date: d.date, ref: j.number, amount: r2(+d.principal + info.interest), t: 'je', tid: j.id });
      save();
    },

    /** Opening balances: one balanced entry; Debtors / Creditors lines carry their customer / supplier. */
    addOpening(date, lines) {
      api.addJournals([{ date, desc: { ar: 'أرصدة أول المدة', en: 'Opening balances' }, opening: true, lines }]);
    },
    /** Put an asset (bought earlier, or with an opening balance) on the register without posting anything. */
    registerAsset(d) {
      if (!ACCUM_OF[d.acc]) fail('هذا الحساب لا يُهلك', 'This account is not depreciated');
      posAmount(+d.cost); nonNeg(d.salvage || 0, 'الخردة', 'salvage'); nonNeg(d.accumStart || 0, 'مجمع الإهلاك', 'accumulated');
      if (!(+d.life > 0)) fail('أدخل العمر الإنتاجي', 'Enter the useful life');
      if (+d.accumStart > +d.cost - (+d.salvage || 0) + 0.004) fail('مجمع الإهلاك أكبر من القيمة القابلة للإهلاك', 'Accumulated exceeds the depreciable amount');
      if (!d.start) fail('أدخل تاريخ بداية الإهلاك', 'Enter the depreciation start date');
      state.schedules.push({ id: uid(), type: 'depr', acc: d.acc, accum: ACCUM_OF[d.acc], name: d.name || (account(d.acc) || {}).ar, cost: r2(d.cost), salvage: r2(d.salvage || 0), life: +d.life, start: d.start, accumStart: r2(d.accumStart || 0) });
      logOp('asset', 'إضافة أصل قائم إلى سجل الأصول: ' + (d.name || (account(d.acc) || {}).ar), 'Asset added to the register', { date: d.start, amount: r2(d.cost) });
      save();
    },
    /** Set or change the period of a prepaid expense / unearned revenue recorded earlier. */
    addSpread(d) {
      posAmount(+d.amount);
      if (!(+d.months > 0) || !d.start || !account(d.acc)) fail('أكمل البيانات', 'Complete the details');
      state.schedules.push({ id: uid(), type: d.type, acc: d.acc, name: d.name || '', amount: r2(d.amount), start: d.start, months: +d.months, contactId: d.contactId || undefined,
        asset: d.type === 'prepaid' ? (PREPAID_ACCS.includes(d.asset) ? d.asset : '1401') : undefined });
      logOp('adjust', (d.type === 'prepaid' ? 'تحديد مهلة مصروف مقدم: ' : 'تحديد مدة إيراد مقدم: ') + (d.name || ''), 'Period set: ' + (d.name || ''), { date: d.start, amount: r2(d.amount) });
      save();
    },
    /**
     * Sell a registered asset: depreciation is first brought up to the sale date, then the asset
     * and its accumulated depreciation are removed and the gain or loss is recorded.
     */
    sellAsset(sid, d) {
      const s = state.schedules.find(x => x.id === sid && x.type === 'depr');
      if (!s || s.disposed || s.void) fail('الأصل غير متاح', 'Asset not available');
      guardDate(d.date); nonNeg(d.price, 'سعر البيع', 'price'); nonNeg(d.cash || 0, 'المحصل', 'cash');
      if (+d.cash > +d.price + 0.004) fail('المحصل أكبر من السعر', 'Collected exceeds the price');
      if (d.date < s.start) fail('تاريخ البيع قبل تاريخ الشراء', 'Sale date is before the start date');
      const catchUp = schedDue(s, d.date);
      const cost = schedCost(s), accum = r2(assetAccum(s) + catchUp), bv = r2(cost - accum), gain = r2(+d.price - bv);
      const rest = r2(+d.price - (+d.cash || 0));
      const sale = [
        { acc: d.to, dr: r2(+d.cash || 0), cr: 0 },
        rest > 0 ? (d.contactId ? { acc: d.restAcc, dr: rest, cr: 0, ct: d.contactId } : { acc: d.restAcc, dr: rest, cr: 0 }) : null,
        { acc: s.accum, dr: accum, cr: 0 },
        gain < 0 ? { acc: '5706', dr: -gain, cr: 0 } : null,
        { acc: s.acc, dr: 0, cr: cost },
        gain > 0 ? { acc: '4603', dr: 0, cr: gain } : null,
      ].filter(Boolean);
      const list = [];
      if (catchUp > 0.004) list.push({ date: d.date, desc: SCHED_DESC.depr(s), auto: { sid: s.id }, lines: SCHED_LINES.depr(s, catchUp) });
      list.push({ date: d.date, desc: { ar: 'بيع ' + s.name, en: 'Sale of ' + s.name }, contactId: d.contactId || undefined, lines: sale });
      list.forEach(x => { checkLines(x.lines); checkContact(x.lines, x.contactId); });
      const js = list.map(pushJournal);
      s.disposed = d.date;
      logOp('asset', 'بيع ' + s.name + (gain > 0 ? ' — ربح ' + fmtN(gain) : gain < 0 ? ' — خسارة ' + fmtN(-gain) : ''), 'Sale of ' + s.name, { date: d.date, ref: js.map(j => j.number).join('، '), amount: r2(+d.price), t: 'je', tid: js[js.length - 1].id });
      save();
      return { cost, accum, bv, gain, catchUp };
    },
    /** Record the automatic adjusting entries chosen (by schedule id) as of `asOf`. */
    recordAuto(asOf, sids) {
      const list = autoAdjustments(asOf).filter(x => !sids || sids.includes(x.sid));
      if (!list.length) fail('لا توجد تسويات محددة', 'No adjustments selected');
      return api.addJournals(list.map(x => ({ date: asOf, desc: x.desc, kind: 'adjusting', auto: { sid: x.sid }, lines: x.lines })),
        { kind: 'adjust', ar: list.length + ' تسوية تلقائية حتى ' + asOf, en: list.length + ' automatic adjustments to ' + asOf, amount: r2(list.reduce((s, x) => s + x.amount, 0)) });
    },

    /** Cancel an invoice / purchase: a reversing entry on `date`; the original stays on record. */
    voidDoc(kind, id, date) {
      const d = (kind === 'invoice' ? state.invoices : state.expenses).find(x => x.id === id);
      if (!d || d.voided) fail('المستند ملغى مسبقاً', 'Already cancelled');
      guardDate(date);
      if (date < d.date) fail('تاريخ الإلغاء قبل تاريخ المستند', 'The cancellation date is before the document date');
      guardCash([{ date, lines: reversal(kind === 'invoice' ? invoiceEntries(d) : billEntries(d)) }]);
      d.voided = { date, at: new Date().toISOString() };
      state.schedules.forEach(s => { if (s.docId === id && !s.settled && !s.disposed) s.void = true; });
      logOp('void', 'إلغاء ' + d.number + ' بقيد عكسي: ' + tx2(d.desc), 'Cancelled ' + d.number, { date, ref: d.number, amount: (kind === 'invoice' ? invCalc(d) : expCalc(d)).total, t: kind === 'invoice' ? 'inv' : 'exp', tid: d.id });
      save();
    },
    /** Reverse a manual journal entry with an opposite entry on `date`. */
    reverseJournal(id, date) {
      const j = state.journals.find(x => x.id === id);
      if (!j || j.reversedBy || j.reverses) fail('لا يمكن عكس هذا القيد', 'This entry cannot be reversed');
      if (j.kind === 'closing') fail('قيود الإقفال لا تُعكس', 'Closing entries cannot be reversed');
      if (j.vatKey) fail('قيد تسوية الضريبة لا يُعكس', 'The VAT settlement entry cannot be reversed');
      if (date < j.date) fail('تاريخ العكس قبل تاريخ القيد', 'The reversal date is before the entry date');
      const desc = { ar: 'قيد عكسي للقيد ' + j.number, en: 'Reversal of ' + j.number };
      const r = api.addJournals([{ date, desc, kind: j.kind, contactId: j.contactId, reverses: j.id, lines: j.lines.map(l => ({ acc: l.acc, dr: l.cr, cr: l.dr, ct: l.ct })) }],
        { kind: 'reverse', ar: 'عكس القيد ' + j.number + ': ' + tx2(j.desc), en: 'Reversed ' + j.number })[0];
      j.reversedBy = r.id;
      // schedules created by this entry stop
      state.schedules.forEach(s => { if (s.jid === j.id) s.void = true; });
      save();
      return r;
    },

    /* ---------- Editing: any entry can be changed (amount, date, description, accounts…) ---------- */

    /** Change a recorded entry in place: date, description, accounts and amounts, customer / supplier. */
    editJournal(id, d) {
      const j = state.journals.find(x => x.id === id);
      if (!j) fail('القيد غير موجود', 'Entry not found');
      if (j.kind === 'closing') fail('قيود الإقفال لا تُعدّل؛ تُحسب من الأرصدة', 'Closing entries cannot be edited');
      if (j.reversedBy || j.reverses) fail('هذا القيد جزء من قيد عكسي؛ لا يُعدّل', 'This entry is part of a reversal and cannot be edited');
      guardDate(j.date); guardDate(d.date);
      const cid = d.contactId !== undefined ? d.contactId : j.contactId;
      const lines = (d.lines || []).filter(l => (+l.dr || 0) || (+l.cr || 0)).map(l => {
        const x = { acc: l.acc, dr: r2(l.dr), cr: r2(l.cr) };
        if (l.ct) x.ct = l.ct;
        return x;
      });
      checkLines(lines); checkContact(lines, cid);
      guardCash([{ date: d.date, lines }], [{ date: j.date, lines: j.lines }]);
      const old = r2(j.lines.reduce((s, l) => s + (+l.dr || 0), 0));
      j.date = d.date;
      if (d.desc != null && String(tx2(d.desc)).trim()) j.desc = d.desc;
      j.lines = lines;
      if (cid) j.contactId = cid; else delete j.contactId;
      if (['regular', 'adjusting'].includes(d.kind)) j.kind = d.kind;
      // schedules this entry started follow it (a loan's principal, an advance earned over time)
      state.schedules.forEach(s => {
        if (s.jid !== j.id || s.void || s.settled) return;
        if (s.type === 'interest' && s.loanAcc) { s.principal = r2(lines.filter(l => l.acc === s.loanAcc).reduce((a, l) => a + (+l.cr || 0), 0)) || s.principal; s.start = j.date; }
        if (s.type === 'unearned') s.amount = r2(lines.filter(l => l.acc === '2401').reduce((a, l) => a + (+l.cr || 0), 0)) || s.amount;
      });
      const now = r2(lines.reduce((s, l) => s + (+l.dr || 0), 0));
      logOp('edit', 'تعديل القيد ' + j.number + ': ' + tx2(j.desc) + (Math.abs(old - now) > 0.004 ? ' (المبلغ ' + fmtN(old) + ' ← ' + fmtN(now) + ')' : ''), 'Edited ' + j.number + ': ' + tx2(j.desc),
        { date: j.date, ref: j.number, amount: now, t: 'je', tid: j.id });
      save(); return j;
    },

    /** Change a sale / purchase document (date, description, amount, cost, party, account, shipping); its entries are rebuilt from it. */
    editDoc(kind, id, d) {
      const isInv = kind === 'invoice';
      const doc = (isInv ? state.invoices : state.expenses).find(x => x.id === id);
      if (!doc || doc.voided) fail('المستند غير متاح أو ملغى', 'Document not available or cancelled');
      guardDate(doc.date); guardDate(d.date); posAmount(+d.amount);
      nonNeg(d.cost || 0, 'التكلفة', 'cost'); nonNeg(d.freight || 0, 'الشحن', 'shipping');
      const calc = isInv ? invCalc : expCalc, build = isInv ? invoiceEntries : billEntries;
      const copy = JSON.parse(JSON.stringify(doc));
      const oldTotal = calc(doc).total;
      copy.date = d.date;
      if (d.desc != null && String(d.desc).trim()) copy.desc = String(d.desc).trim();
      copy.amount = r2(+d.amount); copy.list = copy.amount; copy.tradePct = 0;
      if (isInv && copy.account === '4501') copy.cost = r2(+d.cost || 0);
      if (d.account && account(d.account)) copy.account = d.account;
      const pk = isInv ? 'customerId' : 'supplierId';
      if (d.partyId !== undefined) copy[pk] = d.partyId || null;
      if (+d.freight > 0) copy.freight = { amount: r2(+d.freight), from: (copy.freight && copy.freight.from) || '1101' }; else delete copy.freight;
      // what was settled on the day moves with the document; paid in full stays paid in full
      const list = isInv ? (copy.receipts = copy.receipts || []) : (copy.payments = copy.payments || []);
      const init = list.filter(r => r.initial);
      const initSum = r2(init.reduce((s, r) => s + (+r.amount || 0), 0));
      const newTotal = calc(copy).total;
      if (init.length && Math.abs(initSum - oldTotal) < 0.005) init[0].amount = r2(newTotal - init.slice(1).reduce((s, r) => s + (+r.amount || 0), 0));
      else if (initSum > newTotal + 0.004) fail('المبلغ الجديد أقل مما دُفع عند التسجيل (' + fmtN(initSum) + ')', 'The new amount is below what was settled at the time (' + fmtN(initSum) + ')');
      init.forEach(r => { r.date = copy.date; });
      if (list.some(r => !r.initial && r.date < copy.date)) fail('يوجد تحصيل أو سداد على المستند قبل التاريخ الجديد', 'A collection or payment on this document is dated before the new date');
      if (calc(copy).due < -0.004) fail('المبلغ الجديد أقل مما حُصّل أو سُدد منه', 'The new amount is below what was already settled');
      const shift = daysBetween(doc.date, copy.date);
      if (shift && copy.dueDate) copy.dueDate = addDays(copy.dueDate, shift);
      if (shift && copy.noteDue) copy.noteDue = addDays(copy.noteDue, shift);
      if (shift && copy.asset && copy.asset.start) copy.asset.start = addDays(copy.asset.start, shift);
      if (shift && copy.prepaid && copy.prepaid.start) copy.prepaid.start = addDays(copy.prepaid.start, shift);
      if (shift && copy.unearned && copy.unearned.start) copy.unearned.start = addDays(copy.unearned.start, shift);
      const owed = r2(newTotal - calc(copy).initial);
      if (isInv && owed > 0.004 && (copy.recv || '1201') === '1201' && !contactOk(copy.customerId, 'customer')) fail('اختر العميل: جزء من المبلغ على الحساب', 'Choose the customer: part of the amount is on account');
      if (!isInv && owed > 0.004 && ['2101', '2102', '2502'].includes(copy.liab) && !contactOk(copy.supplierId, 'supplier')) fail('اختر المورد: جزء من المبلغ على الحساب', 'Choose the supplier: part of the amount is on account');
      if (isInv && copy.account === '4501' && !(copy.cost > 0)) fail('أدخل تكلفة البضاعة المباعة', 'Enter the cost of goods sold');
      const before = build(doc), after = build(copy);
      after.forEach(e => checkLines(e.lines));
      guardCash(after, before);
      Object.keys(doc).forEach(k => { if (!(k in copy)) delete doc[k]; });
      Object.assign(doc, copy);
      // schedules the document started follow it
      state.schedules.forEach(s => {
        if (s.docId !== doc.id || s.void) return;
        if ((s.type === 'prepaid' || s.type === 'unearned') && !s.settled) { s.amount = r2(doc.amount); s.name = tx2(doc.desc); if (shift) s.start = addDays(s.start, shift); }
        if (s.type === 'depr' && !s.disposed) { s.name = tx2(doc.desc); if (shift) s.start = addDays(s.start, shift); if (ACCUM_OF[doc.account]) { s.acc = doc.account; s.accum = ACCUM_OF[doc.account]; } }
        if (s.type === 'interest' && !s.settled) { s.principal = owed; s.start = doc.date; if (shift && s.end) s.end = addDays(s.end, shift); }
      });
      logOp('edit', 'تعديل ' + doc.number + ': ' + tx2(doc.desc) + (Math.abs(oldTotal - newTotal) > 0.004 ? ' (المبلغ ' + fmtN(oldTotal) + ' ← ' + fmtN(newTotal) + ')' : ''), 'Edited ' + doc.number + ': ' + tx2(doc.desc),
        { date: doc.date, ref: doc.number, amount: newTotal, t: isInv ? 'inv' : 'exp', tid: doc.id });
      save(); return doc;
    },

    /** Change a later collection / payment on a document (date and cash amount); the cash discount is worked out again for the new date. */
    editSettle(kind, docId, recId, d) {
      const isInv = kind === 'invoice';
      const doc = (isInv ? state.invoices : state.expenses).find(x => x.id === docId);
      if (!doc || doc.voided) fail('المستند غير متاح', 'Document not available');
      const list = (isInv ? doc.receipts : doc.payments) || [];
      const at = list.findIndex(x => x.id === recId && !x.initial);
      if (at < 0) fail('العملية غير موجودة', 'Not found');
      const rec = list[at];
      if (+rec.interest > 0) fail('هذا السداد يشمل فوائد؛ لا يُعدّل هنا. سجّل قيداً تصحيحياً بدلاً منه.', 'This settlement includes interest and cannot be edited here; record a correcting entry instead.');
      guardDate(rec.date); guardDate(d.date); posAmount(+d.amount);
      if (d.date < doc.date) fail('التاريخ قبل تاريخ المستند', 'The date is before the document date');
      const settledOld = r2(cashPart(rec) + (+rec.discount || 0) + (+rec.discountVat || 0));
      const openBefore = r2(docOpen(isInv ? 'invoice' : 'bill', doc) + settledOld);
      const amount = r2(+d.amount);
      if (amount > openBefore + 0.004) fail('المبلغ أكبر من المتبقي على المستند (' + fmtN(openBefore) + ')', 'Amount exceeds the balance (' + fmtN(openBefore) + ')');
      const pct = autoDiscountPct(doc, d.date);
      let settle = pct ? r2(amount / (1 - pct / 100)) : amount;
      if (settle > openBefore) settle = openBefore;
      const disc = r2(settle - amount);
      const rc = { ...rec, date: d.date, amount };
      delete rc.discount; delete rc.discountVat; delete rc.discAcc;
      if (disc > 0.004) { rc.discount = disc; if (!isInv) rc.discAcc = rec.discAcc || discAccFor(doc); }
      const copy = JSON.parse(JSON.stringify(doc));
      (isInv ? copy.receipts : copy.payments)[at] = rc;
      const build = isInv ? invoiceEntries : billEntries;
      guardCash(build(copy), build(doc));
      list[at] = rc;
      logOp('edit', 'تعديل ' + (isInv ? 'تحصيل ' : 'سداد ') + doc.number + ' (' + fmtN(+rec.amount) + ' ← ' + fmtN(amount) + (disc > 0.004 ? '، خصم ' + fmtN(disc) : '') + ')', 'Edited settlement on ' + doc.number,
        { date: d.date, ref: doc.number, amount, t: isInv ? 'inv' : 'exp', tid: doc.id });
      save();
    },

    /**
     * Delete an entry for good (unlike cancelling, nothing stays on record except the operations log).
     * eid is a ledger entry id: a manual journal, a document (":i" / ":e" / ":f" → the whole document)
     * or one of its settlements (":r0" / ":p0"). Refused in a closed period, for closing entries and
     * reversal pairs, when automatic adjustments were already recorded on it, or when it would leave
     * cash negative afterwards.
     */
    deleteEntry(eid) {
      const total = lines => r2(lines.reduce((s, l) => s + (+l.dr || 0), 0));
      const autoOn = sids => state.journals.some(x => x.auto && sids.includes(x.auto.sid));
      const j = state.journals.find(x => x.id === eid);
      if (j) {
        if (j.kind === 'closing') fail('قيود الإقفال لا تُحذف', 'Closing entries cannot be deleted');
        if (j.reversedBy || j.reverses) fail('هذا القيد جزء من قيد عكسي؛ لا يُحذف', 'This entry is part of a reversal and cannot be deleted');
        guardDate(j.date);
        const sids = state.schedules.filter(s => s.jid === j.id).map(s => s.id);
        if (autoOn(sids)) fail('سُجلت تسويات تلقائية على هذا القيد (فوائد أو إيراد مقدم)؛ احذفها أولاً', 'Automatic adjustments were recorded on this entry; delete them first');
        guardCash([], [{ date: j.date, lines: j.lines }]);
        state.journals = state.journals.filter(x => x !== j);
        state.schedules = state.schedules.filter(s => s.jid !== j.id);
        logOp('delete', 'حذف القيد ' + j.number + ': ' + tx2(j.desc), 'Deleted ' + j.number, { date: j.date, ref: j.number, amount: total(j.lines) });
        save(); return;
      }
      const [docId, part] = String(eid).split(':');
      const inv = state.invoices.find(x => x.id === docId), exp = !inv && state.expenses.find(x => x.id === docId);
      const doc = inv || exp;
      if (!doc) fail('القيد غير موجود', 'Entry not found');
      const isInv = !!inv, build = isInv ? invoiceEntries : billEntries;
      if (/^[rp]\d+$/.test(part || '')) {
        // one collection / payment of the document
        const list = (isInv ? doc.receipts : doc.payments) || [];
        const rec = list.filter(x => !x.initial)[+part.slice(1)];
        if (!rec) fail('العملية غير موجودة', 'Not found');
        if (+rec.interest > 0) fail('هذا السداد يشمل فوائد؛ لا يُحذف هنا', 'This settlement includes interest and cannot be deleted here');
        guardDate(rec.date);
        const own = build(doc).filter(e => e.id === doc.id + ':' + part);
        guardCash([], own);
        const at = list.indexOf(rec);
        list.splice(at, 1);
        logOp('delete', 'حذف ' + (isInv ? 'تحصيل' : 'سداد') + ' على ' + doc.number + ' (' + fmtN(+rec.amount) + ')', 'Deleted a settlement on ' + doc.number,
          { date: rec.date, ref: doc.number, amount: r2(+rec.amount) });
        save(); return;
      }
      // the whole document, with its settlements and its schedules
      guardDate(doc.date);
      ((isInv ? doc.receipts : doc.payments) || []).forEach(r => guardDate(r.date));
      if (doc.voided) guardDate(doc.voided.date);
      const sids = state.schedules.filter(s => s.docId === doc.id).map(s => s.id);
      if (autoOn(sids)) fail('سُجلت تسويات تلقائية على هذا المستند (إهلاك أو مقدمات أو فوائد)؛ احذفها أولاً من قيود اليومية', 'Automatic adjustments were recorded on this document (depreciation, prepaid, interest); delete them first');
      const own = build(doc);
      guardCash([], doc.voided ? own.concat([{ date: doc.voided.date, lines: reversal(own) }]) : own);
      if (isInv) state.invoices = state.invoices.filter(x => x !== doc); else state.expenses = state.expenses.filter(x => x !== doc);
      state.schedules = state.schedules.filter(s => s.docId !== doc.id);
      logOp('delete', 'حذف ' + doc.number + ': ' + tx2(doc.desc), 'Deleted ' + doc.number, { date: doc.date, ref: doc.number, amount: (isInv ? invCalc(doc) : expCalc(doc)).total });
      save();
    },

    /* ---------- Returns & allowances, accruals, distributions ---------- */

    /**
     * Returns and allowances (perpetual inventory).
     * Purchase side: Dr the supplier (or cash refunded), Cr inventory (or the account bought).
     * Sale side: Dr sales returns & allowances, Cr the customer (or cash); returned goods go back to inventory at cost.
     * d: {partyId, date, returns, allowances, cost, settle: 'account' | 'cash', account, desc}
     */
    addReturn(side, d) {
      const isP = side === 'purchase', kind = isP ? 'supplier' : 'customer';
      guardDate(d.date);
      ['returns', 'allowances', 'cost'].forEach(k => nonNeg(d[k] || 0, k, k));
      const ret = r2(d.returns || 0), allow = r2(d.allowances || 0), cost = r2(d.cost || 0), total = r2(ret + allow);
      if (!(total > 0)) fail('أدخل قيمة المردودات أو المسموحات', 'Enter the returns or the allowances');
      const onAcc = d.settle !== 'cash';
      if (onAcc && !contactOk(d.partyId, kind)) fail(isP ? 'اختر المورد' : 'اختر العميل', isP ? 'Choose the supplier' : 'Choose the customer');
      const who = (state.contacts.find(c => c.id === d.partyId) || {}).name || '';
      const parts = [ret > 0 ? 'مردودات ' + fmtN(ret) : '', allow > 0 ? 'مسموحات ' + fmtN(allow) : ''].filter(Boolean).join(' و');
      const desc = d.desc || { ar: (isP ? 'مردودات ومسموحات مشتريات' : 'مردودات ومسموحات مبيعات') + (who ? ' – ' + who : '') + ' (' + parts + ')',
        en: (isP ? 'Purchase' : 'Sales') + ' returns & allowances' + (who ? ' – ' + who : '') };
      const ct = d.partyId || undefined;
      const list = [];
      if (isP) {
        const credit = d.account && account(d.account) ? d.account : '1150';
        list.push({ date: d.date, desc, contactId: ct, lines: [onAcc ? { acc: '2101', dr: total, cr: 0, ct } : { acc: '1101', dr: total, cr: 0 }, { acc: credit, dr: 0, cr: total }] });
      } else {
        list.push({ date: d.date, desc, contactId: ct, lines: [{ acc: '4502', dr: total, cr: 0 }, onAcc ? { acc: '1201', dr: 0, cr: total, ct } : { acc: '1101', dr: 0, cr: total }] });
        if (ret > 0 && cost > 0) list.push({ date: d.date, desc: { ar: 'إعادة البضاعة المرتدة إلى المخزون بالتكلفة', en: 'Returned goods back to inventory at cost' }, lines: [{ acc: '1150', dr: cost, cr: 0 }, { acc: '5001', dr: 0, cr: cost }] });
      }
      return api.addJournals(list, { kind: 'return', ar: tx2(desc), en: tx2(desc), amount: total });
    },

    /** Collect accrued revenue (cash ← accrued revenue) or pay an accrued expense / salary (accrued → cash). */
    settleAccrual(side, d) {
      guardDate(d.date); posAmount(+d.amount);
      const a = account(d.acc);
      if (!a) fail('اختر الحساب', 'Choose the account');
      const amt = r2(+d.amount);
      const bal = balOf(d.acc, sums(ledger(), null, d.date));
      if (amt > bal + 0.004) fail('المبلغ أكبر من رصيد «' + a.ar + '» بتاريخ ' + d.date + ' (' + fmtN(Math.max(0, bal)) + ')', 'Amount exceeds the balance of ' + a.en + ' on ' + d.date + ' (' + fmtN(Math.max(0, bal)) + ')');
      const collect = side === 'collect';
      const desc = d.desc || (collect ? { ar: 'تحصيل ' + a.ar, en: 'Collection of ' + a.en } : { ar: 'سداد ' + a.ar, en: 'Payment of ' + a.en });
      const lines = collect ? [{ acc: '1101', dr: amt, cr: 0 }, { acc: d.acc, dr: 0, cr: amt }] : [{ acc: d.acc, dr: amt, cr: 0 }, { acc: '1101', dr: 0, cr: amt }];
      return api.addJournal({ date: d.date, desc, lines }, { kind: 'accrual', ar: tx2(desc), en: tx2(desc), amount: amt });
    },

    /** Distributions (owner drawings): Dr distributions, Cr cash. */
    addDistribution(d) {
      guardDate(d.date); posAmount(+d.amount);
      const amt = r2(+d.amount);
      const desc = d.desc || { ar: 'توزيعات (مسحوبات) نقدية', en: 'Cash distribution (drawings)' };
      return api.addJournal({ date: d.date, desc, lines: [{ acc: '3301', dr: amt, cr: 0 }, { acc: '1101', dr: 0, cr: amt }] }, { kind: 'distribution', ar: tx2(desc), en: tx2(desc), amount: amt });
    },

    addAccount(a) { state.accounts.push(a); state.accounts.sort((x, y) => x.code.localeCompare(y.code)); save(); },
    addContact(c) {
      const x = { id: uid(), ...c }; state.contacts.push(x);
      logOp('contact', 'إضافة ' + (c.kind === 'customer' ? 'العميل' : 'المورد') + ' «' + c.name + '»', 'Added ' + c.kind + ' "' + c.name + '"', {});
      save(); return x;
    },
    contactUsed: id => state.invoices.some(i => i.customerId === id) || state.expenses.some(e => e.supplierId === id)
      || state.journals.some(j => j.contactId === id || j.lines.some(l => l.ct === id)),
    /** Only unused contacts and unused custom accounts can be removed. */
    remove(kind, id) {
      if (kind === 'contact') {
        if (api.contactUsed(id)) fail('لا يمكن حذف جهة عليها قيود', 'A contact with entries cannot be removed');
        state.contacts = state.contacts.filter(x => x.id !== id);
      } else if (kind === 'account') {
        if (SYSTEM_CODES.has(id) || Object.keys(sums(ledger())).includes(id)) fail('لا يمكن حذف حساب أساسي أو حساب عليه قيود', 'A core or used account cannot be removed');
        state.accounts = state.accounts.filter(a => a.code !== id);
      } else fail('القيود المرحّلة لا تُحذف؛ استخدم الإلغاء بقيد عكسي', 'Posted entries are not deleted; cancel them with a reversing entry');
      save();
    },
    setOrg(org) { state.org = org; save(); },
    setSetting(k, v) { state.settings = state.settings || {}; state.settings[k] = v; save(); },
    /** Accounting period dates (null, null = back to the calendar year). At most 12 months. */
    setPeriod(start, end) {
      state.settings = state.settings || {};
      if (!start && !end) { delete state.settings.periodStart; delete state.settings.periodEnd; save(); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !/^\d{4}-\d{2}-\d{2}$/.test(end || '')) fail('أدخل تاريخ البداية والنهاية', 'Enter the start and end dates');
      if (end <= start) fail('تاريخ النهاية يجب أن يكون بعد تاريخ البداية', 'The end date must be after the start date');
      if (end > addDays(addMonths(start, 12), -1)) fail('الفترة المحاسبية لا تزيد على 12 شهراً', 'The accounting period cannot be longer than 12 months');
      state.settings.periodStart = start; state.settings.periodEnd = end;
      logOp('settings', 'تغيير الفترة المحاسبية: من ' + start + ' إلى ' + end, 'Accounting period set: ' + start + ' to ' + end, {});
      save();
    },
    /** Change the closing method (only affects closings recorded from now on). */
    setCloseMethod(v) {
      if (!['summary', 'retained'].includes(v)) fail('طريقة غير معروفة', 'Unknown method');
      state.settings = state.settings || {};
      state.settings.closeMethod = v;
      logOp('settings', 'طريقة الإقفال: ' + (v === 'summary' ? 'ملخص الدخل ثم رأس المال' : 'الأرباح المبقاة مباشرة'), 'Closing method: ' + (v === 'summary' ? 'Income Summary, then Capital' : 'retained earnings'), {});
      save();
    },
    /** The tools kept with the company: 'eqx' (equation exercise), 'inv' (inventory card), 'lcm' (lower of cost or market). */
    setTool(key, data) {
      if (!['eqx', 'inv', 'lcm'].includes(key)) fail('غير معروف', 'Unknown');
      if (key === 'inv' && data) {
        const bad = (data.moves || []).find(x => !(+x.qty > 0) || !x.date || !['buy', 'sell'].includes(x.type) || (x.type === 'buy' && !(+x.cost >= 0)));
        if (bad) fail('أكمل الحركة: التاريخ والكمية (والتكلفة للمشتريات)', 'Complete the movement: date and quantity (and unit cost for purchases)');
        if (data.begin && (+data.begin.qty < 0 || +data.begin.cost < 0)) fail('لا يُقبل رقم سالب', 'No negative numbers');
        const c = invCard(data, 'fifo');
        if (c.error) fail(c.error.ar, c.error.en);
      }
      state[key] = data || null;
      save();
    },
    /** Lower of cost or market: write-down entry (Dr cost of goods sold, Cr inventory) on `date`. */
    addLcmWriteDown(date, amount, basis) {
      guardDate(date); posAmount(+amount);
      const amt = r2(+amount);
      const desc = { ar: 'تخفيض المخزون إلى الأقل من التكلفة أو السوق (' + (basis === 'total' ? 'على الإجمالي' : 'لكل صنف') + ')', en: 'Inventory written down to the lower of cost or market (' + (basis === 'total' ? 'total' : 'item by item') + ')' };
      return api.addJournal({ date, desc, kind: 'adjusting', lines: [{ acc: '5001', dr: amt, cr: 0 }, { acc: '1150', dr: 0, cr: amt }] },
        { kind: 'adjust', ar: desc.ar, en: desc.en, amount: amt });
    },
    /** Empty the open company's book (its name stays). */
    clear() { const org = state.org; state = blank(); state.org = org; save(); },
    importJSON(obj) {
      if (!obj || !Array.isArray(obj.accounts) || !Array.isArray(obj.invoices) || !Array.isArray(obj.expenses) || !Array.isArray(obj.journals)) throw new Error('bad');
      const st = { ...blank(), ...obj };
      if (!Array.isArray(obj.log)) delete st.log;   // a backup from before the operations log: build it from the books
      // a backup from before the closing-method setting: migrate decides from its closing entries
      st.settings = { ...(obj.settings || {}) };
      state = migrate(st); save();
    },
  };
  // bilingual helpers used in names above
  function L(ar) { return ar; }
  function tx2(d) { return d && typeof d === 'object' ? (d.ar || d.en || '') : String(d || ''); }
  window.Store = api;
})();
