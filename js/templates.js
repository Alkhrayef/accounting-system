/* ==========================================================
   Ready-made journal entries ("قيود جاهزة")
   One template per transaction type taught in the course.
   Each template: fields the user fills in, and build(v) → entries.
   Account lists: 'CASH' | 'NONCUR' | 'REV' | 'EXP' or an array of codes.
   ========================================================== */
(function () {
  const r2 = n => Math.round(((+n || 0) + Number.EPSILON) * 100) / 100;
  const t = (ar, en) => ({ ar, en });
  const amt = (k, ar, en) => ({ k, type: 'amount', label: t(ar, en) });
  const pct = (k, ar, en) => ({ k, type: 'percent', label: t(ar, en) });
  const num = (k, ar, en) => ({ k, type: 'number', label: t(ar, en) });
  const acc = (k, ar, en, codes) => ({ k, type: 'acc', label: t(ar, en), codes });
  const chk = (k, ar, en) => ({ k, type: 'check', label: t(ar, en) });
  const L = (a, dr, cr) => ({ acc: a, dr: r2(dr), cr: r2(cr) });
  const ACCUM_OF = { '1501': '1502', '1511': '1512', '1521': '1522', '1541': '1542' };
  const E = (ar, en, lines) => ({ desc: t(ar, en), lines: lines.filter(l => l.dr > 0 || l.cr > 0) });
  /** A list of choices (shown as a select); `when` on any field shows it only for some inputs. */
  const choice = (k, ar, en, options) => ({ k, type: 'choice', label: t(ar, en), options });
  const when = (f, fn) => Object.assign(f, { when: fn });
  const n2 = v => (+v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  /** Accumulated depreciation → the depreciation expense account of that kind of asset. */
  const DEPR_EXP_OF_ACCUM = { '1502': '5602', '1512': '5603', '1522': '5604', '1542': '5605' };
  /** Accrued expense: the amount by the chosen way of computing it. */
  const accruedAmt = v => v.method === 'daily' ? v.daily * v.days : v.method === 'interest' ? v.principal * v.rate / 100 * v.months / 12 : v.amount;

  const CATS = [
    { id: 'finance', title: t('التمويل وحقوق الملكية', 'Financing & equity') },
    { id: 'assets', title: t('شراء وبيع الأصول', 'Buying & selling assets') },
    { id: 'revenue', title: t('الإيرادات والتحصيل', 'Revenue & collections') },
    { id: 'expense', title: t('المصروفات والسداد', 'Expenses & payments') },
    { id: 'purchase', title: t('مشتريات البضاعة (الجرد المستمر)', 'Merchandise purchases (perpetual)') },
    { id: 'sale', title: t('مبيعات البضاعة (الجرد المستمر)', 'Merchandise sales (perpetual)') },
    { id: 'adjust', title: t('التسويات الجردية (نهاية الفترة)', 'Adjusting entries (period end)') },
  ];

  const LIST = [
    /* ---------- Financing & equity ---------- */
    {
      id: 'invest_cash', cat: 'finance',
      title: t('استثمار المالك نقداً', 'Owner invests cash'),
      rule: t('زيادة أصل (النقدية) ← مدين، وزيادة رأس المال ← دائن', 'Asset (cash) up → debit; capital up → credit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('to', 'أودع في', 'Deposited to', 'CASH')],
      ex: { amount: 300000, to: '1101' },
      build: v => [E('استثمار المالك نقداً في المنشأة', 'Owner invests cash in the business', [L(v.to, v.amount, 0), L('3101', 0, v.amount)])],
    },
    {
      id: 'invest_assets', cat: 'finance',
      title: t('استثمار المالك بأصول ونقدية', 'Owner invests assets and cash'),
      rule: t('كل أصل يدخل ← مدين، ومجموعها رأس مال ← دائن', 'Each asset received → debit; their total to capital → credit'),
      fields: [acc('asset', 'الأصل', 'Asset', 'NONCUR'), amt('assetAmt', 'قيمة الأصل', 'Asset value'), amt('cash', 'النقدية', 'Cash'), acc('to', 'النقدية في', 'Cash to', 'CASH')],
      ex: { asset: '1511', assetAmt: 100000, cash: 50000, to: '1101' },
      build: v => [E('بدء النشاط باستثمار أصول ونقدية', 'Business started with assets and cash', [L(v.asset, v.assetAmt, 0), L(v.to, v.cash, 0), L('3101', 0, v.assetAmt + v.cash)])],
    },
    {
      id: 'borrow', hidden: true, cat: 'finance',
      title: t('الحصول على قرض', 'Borrow a loan'),
      rule: t('النقدية تزيد ← مدين، والقروض (التزام) تزيد ← دائن', 'Cash up → debit; loan (liability) up → credit'),
      fields: [amt('amount', 'مبلغ القرض', 'Loan amount'), acc('loan', 'نوع القرض', 'Loan type', ['2103', '2501', '2102', '2502']), acc('to', 'أودع في', 'Deposited to', 'CASH')],
      ex: { amount: 40000, loan: '2501', to: '1101' },
      build: v => [E('الحصول على قرض', 'Loan received', [L(v.to, v.amount, 0), L(v.loan, 0, v.amount)])],
    },
    {
      id: 'repay', cat: 'finance',
      title: t('سداد قرض أو ورقة دفع', 'Repay a loan or note'),
      rule: t('الالتزام ينقص ← مدين، والنقدية تنقص ← دائن', 'Liability down → debit; cash down → credit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('loan', 'الالتزام', 'Liability', ['2103', '2501', '2102', '2502']), acc('from', 'الدفع من', 'Paid from', 'CASH')],
      ex: { amount: 100000, loan: '2102', from: '1102' },
      build: v => [E('سداد التزام', 'Liability repaid', [L(v.loan, v.amount, 0), L(v.from, 0, v.amount)])],
    },
    {
      id: 'distribution', hidden: true, cat: 'finance',
      title: t('توزيعات / مسحوبات المالك', 'Distributions / owner drawings'),
      rule: t('التوزيعات تُعامل كالمصروف ← مدين، والنقدية ← دائن (تنقص حقوق الملكية وليست مصروفاً)', 'Distributions → debit (they reduce equity but are not an expense); cash → credit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('from', 'الدفع من', 'Paid from', 'CASH')],
      ex: { amount: 10000, from: '1101' },
      build: v => [E('مسحوبات / توزيعات نقدية', 'Cash drawings / distribution', [L('3301', v.amount, 0), L(v.from, 0, v.amount)])],
    },

    /* ---------- Assets ---------- */
    {
      id: 'buy_asset', hidden: true, cat: 'assets',
      title: t('شراء أصل (نقداً، آجلاً أو بكمبيالة)', 'Buy an asset (cash, on credit or by note)'),
      rule: t('الأصل ← مدين بكامل الثمن؛ النقدية المدفوعة ← دائن؛ الباقي ← دائن للدائنين أو أوراق الدفع', 'Asset → debit full price; cash paid → credit; the rest → credit payables or notes payable'),
      fields: [acc('asset', 'الأصل', 'Asset', 'NONCUR'), amt('total', 'ثمن الشراء', 'Purchase price'), amt('paid', 'المدفوع نقداً', 'Paid in cash'), acc('from', 'الدفع من', 'Paid from', 'CASH'), acc('rest', 'الباقي يسجل في', 'Balance recorded in', ['2101', '2102', '2502'])],
      ex: { asset: '1521', total: 60000, paid: 40000, from: '1101', rest: '2101' },
      check: v => v.paid <= v.total || t('المدفوع أكبر من الثمن', 'Paid exceeds the price'),
      build: v => [E('شراء أصل', 'Asset purchased', [L(v.asset, v.total, 0), L(v.from, 0, v.paid), L(v.rest, 0, v.total - v.paid)])],
    },
    {
      id: 'sell_asset', cat: 'assets',
      title: t('بيع أصل ثابت', 'Sell a fixed asset'),
      rule: t('النقدية / أوراق القبض ← مدين بسعر البيع؛ مجمع الإهلاك ← مدين (يُقفل)؛ الأصل ← دائن بالتكلفة؛ الفرق ربح (دائن) أو خسارة (مدين)', 'Cash / notes receivable → debit the price; accumulated depreciation → debit (closed); asset → credit at cost; the difference is a gain (credit) or a loss (debit)'),
      fields: [acc('asset', 'الأصل المباع', 'Asset sold', 'NONCUR'), amt('cost', 'تكلفة الأصل', 'Asset cost'), amt('accum', 'مجمع إهلاكه حتى تاريخ البيع', 'Its accumulated depreciation to the sale date'),
        amt('amount', 'سعر البيع', 'Sale price'), amt('cash', 'المحصل نقداً', 'Collected in cash'), acc('to', 'النقدية في', 'Cash to', 'CASH'), acc('rest', 'الباقي يسجل في', 'Balance recorded in', ['1202', '1201'])],
      ex: { asset: '1501', to: '1101', rest: '1202' },
      prefill: (S, v) => v && v.asset ? { cost: S.balOf(v.asset, S.sums(S.ledger(), null, null)) || '', accum: S.ACCUM_OF[v.asset] ? (S.balOf(S.ACCUM_OF[v.asset], S.sums(S.ledger(), null, null)) || '') : 0 } : null,
      check: v => v.cash > v.amount ? t('المحصل أكبر من السعر', 'Collected exceeds the price')
        : v.accum > v.cost ? t('مجمع الإهلاك أكبر من التكلفة', 'Accumulated depreciation exceeds the cost')
        : v.accum && !ACCUM_OF[v.asset] ? t('هذا الأصل لا يُهلك (لا مجمع إهلاك له)', 'This asset is not depreciated') : true,
      note: v => { const bv = r2(v.cost - v.accum), g = r2(v.amount - bv); return t('القيمة الدفترية = ' + bv + (g > 0 ? ' — ربح البيع = ' + g : g < 0 ? ' — خسارة البيع = ' + (-g) : ' — لا ربح ولا خسارة'), 'Book value = ' + bv + (g > 0 ? ' — gain = ' + g : g < 0 ? ' — loss = ' + (-g) : ' — no gain or loss')); },
      build: v => { const g = r2(v.amount - (v.cost - v.accum)); return [E('بيع أصل ثابت', 'Fixed asset sold', [
        L(v.to, v.cash, 0), L(v.rest, v.amount - v.cash, 0), L(ACCUM_OF[v.asset] || v.asset, ACCUM_OF[v.asset] ? v.accum : 0, 0),
        L('5706', g < 0 ? -g : 0, 0), L(v.asset, 0, v.cost), L('4603', 0, g > 0 ? g : 0)])]; },
    },

    /* ---------- Revenue ---------- */
    {
      id: 'service_rev', hidden: true, cat: 'revenue',
      title: t('تقديم خدمة (نقداً أو آجلاً أو جزئياً)', 'Service delivered (cash, credit or part)'),
      rule: t('الإيراد يُسجل بكامل قيمة الخدمة عند تقديمها ← دائن؛ المحصل ← مدين النقدية؛ الباقي ← مدين العملاء', 'Revenue is recorded at the full service value when delivered → credit; cash received → debit; the rest → debit receivables'),
      fields: [acc('rev', 'حساب الإيراد', 'Revenue account', 'REV'), amt('total', 'قيمة الخدمة', 'Service value'), amt('cash', 'المحصل الآن', 'Collected now'), acc('to', 'النقدية في', 'Cash to', 'CASH'), acc('rest', 'الباقي يسجل في', 'Balance recorded in', ['1201', '1202'])],
      ex: { rev: '4101', total: 50000, cash: 10000, to: '1101', rest: '1201' },
      check: v => v.cash <= v.total || t('المحصل أكبر من القيمة', 'Collected exceeds the value'),
      build: v => [E('تقديم خدمة للعميل', 'Service delivered to customer', [L(v.to, v.cash, 0), L(v.rest, v.total - v.cash, 0), L(v.rev, 0, v.total)])],
    },
    {
      id: 'collect_ar', hidden: true, cat: 'revenue',
      title: t('تحصيل مبلغ من عميل', 'Collect from a customer'),
      rule: t('النقدية تزيد ← مدين، والعملاء (أو أوراق القبض) تنقص ← دائن', 'Cash up → debit; receivables (or notes) down → credit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('from', 'من حساب', 'From account', ['1201', '1202', '1203']), acc('to', 'النقدية في', 'Cash to', 'CASH')],
      ex: { amount: 5000, from: '1201', to: '1101' },
      settle: { kind: 'customer', when: v => v.from === '1201', gross: v => v.amount, pct: () => 0, cash: v => v.to, rest: (v, left) => ({ ...v, amount: left }) },
      build: v => [E('تحصيل من العملاء', 'Collection from customer', [L(v.to, v.amount, 0), L(v.from, 0, v.amount)])],
    },
    {
      id: 'advance_rev', hidden: true, cat: 'revenue',
      title: t('تحصيل مقدم من عميل (إيراد غير مكتسب)', 'Advance from a customer (unearned revenue)'),
      rule: t('لم تُقدَّم الخدمة بعد، فهو التزام: النقدية ← مدين، إيرادات مقدمة ← دائن', 'The service is not delivered yet, so it is a liability: cash → debit, unearned revenue → credit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('to', 'النقدية في', 'Cash to', 'CASH')],
      ex: { amount: 7000, to: '1101' },
      build: v => [E('تحصيل مقدم لخدمة مستقبلية', 'Cash received for a future service', [L(v.to, v.amount, 0), L('2401', 0, v.amount)])],
    },

    /* ---------- Expenses ---------- */
    {
      id: 'expense', hidden: true, cat: 'expense',
      title: t('مصروف (مدفوع كلياً أو جزئياً أو مستحق)', 'Expense (paid, part-paid or accrued)'),
      rule: t('المصروف يُسجل بكامل قيمة الخدمة المستلمة ← مدين؛ المدفوع ← دائن النقدية؛ الباقي ← دائن مصروفات مستحقة', 'The expense is recorded at the full value of the service received → debit; cash paid → credit; the rest → credit accrued expenses'),
      fields: [acc('exp', 'حساب المصروف', 'Expense account', 'EXP'), amt('total', 'قيمة المصروف', 'Expense amount'), amt('paid', 'المدفوع الآن', 'Paid now'), acc('from', 'الدفع من', 'Paid from', 'CASH'), acc('rest', 'الباقي يسجل في', 'Balance recorded in', ['2302', '2301', '2101'])],
      ex: { exp: '5101', total: 5000, paid: 2000, from: '1101', rest: '2301' },
      check: v => v.paid <= v.total || t('المدفوع أكبر من القيمة', 'Paid exceeds the amount'),
      build: v => [E('إثبات مصروف', 'Expense recorded', [L(v.exp, v.total, 0), L(v.from, 0, v.paid), L(v.rest, 0, v.total - v.paid)])],
    },
    {
      id: 'pay_liab', hidden: true, cat: 'expense',
      title: t('سداد مبلغ للدائنين أو مصروف مستحق', 'Pay a creditor or an accrued expense'),
      rule: t('الالتزام ينقص ← مدين، والنقدية تنقص ← دائن', 'Liability down → debit; cash down → credit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('liab', 'الالتزام', 'Liability', ['2101', '2102', '2301', '2302']), acc('from', 'الدفع من', 'Paid from', 'CASH')],
      ex: { amount: 20000, liab: '2101', from: '1101' },
      settle: { kind: 'supplier', when: v => v.liab === '2101', gross: v => v.amount, cash: v => v.from, rest: (v, left) => ({ ...v, amount: left }) },
      build: v => [E('سداد التزام', 'Liability paid', [L(v.liab, v.amount, 0), L(v.from, 0, v.amount)])],
    },
    {
      id: 'prepay', hidden: true, cat: 'expense',
      title: t('سداد مصروف مقدماً (مصروف مدفوع مقدماً)', 'Pay an expense in advance (prepaid)'),
      rule: t('لم نحصل على الخدمة بعد، فهو أصل: مصروفات مقدمة ← مدين، النقدية ← دائن', 'The service is not received yet, so it is an asset: prepaid expenses → debit, cash → credit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('from', 'الدفع من', 'Paid from', 'CASH')],
      ex: { amount: 30000, from: '1102' },
      build: v => [E('سداد مصروف مقدماً', 'Expense paid in advance', [L('1401', v.amount, 0), L(v.from, 0, v.amount)])],
    },

    /* ---------- Merchandise purchases ---------- */
    {
      id: 'buy_inv', hidden: true, cat: 'purchase',
      title: t('شراء بضاعة (مع خصم تجاري)', 'Buy merchandise (with trade discount)'),
      rule: t('المخزون ← مدين بالصافي بعد الخصم التجاري (الخصم التجاري لا يُسجل)؛ النقدية أو الدائنون ← دائن', 'Inventory → debit at the net price after trade discount (the trade discount is not recorded); cash or payables → credit'),
      fields: [amt('price', 'السعر قبل الخصم', 'List price'), pct('td', 'الخصم التجاري %', 'Trade discount %'), acc('pay', 'طريقة الشراء', 'Bought', ['2101', '1101', '1102'])],
      ex: { price: 120000, td: 10, pay: '2101' },
      note: v => t('صافي الشراء = ' + r2(v.price * (1 - v.td / 100)), 'Net purchase = ' + r2(v.price * (1 - v.td / 100))),
      build: v => { const n = v.price * (1 - v.td / 100); return [E('شراء بضاعة', 'Merchandise purchased', [L('1150', n, 0), L(v.pay, 0, n)])]; },
    },
    {
      id: 'freight_in', cat: 'purchase',
      title: t('تكلفة نقل المشتريات (النقل للداخل)', 'Freight-in on purchases'),
      rule: t('تُضاف لتكلفة المخزون ← مدين المخزون، والنقدية ← دائن', 'Added to inventory cost → debit inventory; cash → credit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('from', 'الدفع من', 'Paid from', 'CASH')],
      ex: { amount: 5000, from: '1101' },
      build: v => [E('سداد تكلفة نقل البضاعة المشتراة', 'Freight-in paid', [L('1150', v.amount, 0), L(v.from, 0, v.amount)])],
    },
    {
      id: 'purch_return', hidden: true, cat: 'purchase',
      title: t('مردودات ومسموحات المشتريات', 'Purchase returns & allowances'),
      rule: t('تخفض تكلفة المخزون ← دائن المخزون؛ الدائنون (أو النقدية المستردة) ← مدين', 'They reduce inventory cost → credit inventory; payables (or cash refunded) → debit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('against', 'تُخصم من', 'Settled against', ['2101', '1101', '1102'])],
      ex: { amount: 8000, against: '2101' },
      build: v => [E('رد بضاعة للمورد / مسموحات مشتريات', 'Goods returned to supplier / allowance', [L(v.against, v.amount, 0), L('1150', 0, v.amount)])],
    },
    {
      id: 'pay_supplier', hidden: true, cat: 'purchase',
      title: t('سداد المورد (مع خصم نقدي إن وُجد)', 'Pay the supplier (with cash discount if any)'),
      rule: t('الدائنون ← مدين بكامل المستحق؛ الخصم المكتسب يخفض المخزون ← دائن؛ المسدد ← دائن النقدية', 'Payables → debit the full amount owed; the discount earned reduces inventory → credit; amount paid → credit cash'),
      fields: [amt('owed', 'المبلغ المستحق للمورد', 'Amount owed'), pct('disc', 'نسبة الخصم النقدي %', 'Cash discount %'), chk('within', 'السداد خلال فترة الخصم', 'Paid within the discount period'), acc('from', 'الدفع من', 'Paid from', 'CASH')],
      ex: { owed: 100000, disc: 1, within: true, from: '1102' },
      settle: { kind: 'supplier', when: v => !(v.within && v.disc), gross: v => v.owed, cash: v => v.from, rest: (v, left) => ({ ...v, owed: left }) },
      note: v => { const d = v.within ? r2(v.owed * v.disc / 100) : 0; return t('الخصم = ' + d + ' — المسدد = ' + r2(v.owed - d), 'Discount = ' + d + ' — paid = ' + r2(v.owed - d)); },
      build: v => { const d = v.within ? v.owed * v.disc / 100 : 0; return [E('سداد المورد', 'Supplier paid', [L('2101', v.owed, 0), L('1150', 0, d), L(v.from, 0, v.owed - d)])]; },
    },

    /* ---------- Merchandise sales ---------- */
    {
      id: 'sale', hidden: true, cat: 'sale',
      title: t('بيع بضاعة (قيدان)', 'Sell merchandise (two entries)'),
      rule: t('١) العملاء أو النقدية ← مدين، المبيعات ← دائن بسعر البيع الصافي. ٢) تكلفة البضاعة المباعة ← مدين، المخزون ← دائن بالتكلفة', '1) Receivables or cash → debit, sales → credit at the net selling price. 2) Cost of goods sold → debit, inventory → credit at cost'),
      fields: [amt('price', 'سعر البيع قبل الخصم', 'List price'), pct('td', 'الخصم التجاري %', 'Trade discount %'), amt('cost', 'تكلفة البضاعة المباعة', 'Cost of goods sold'), acc('pay', 'طريقة البيع', 'Sold', ['1201', '1101', '1102'])],
      ex: { price: 90000, td: 10, cost: 50000, pay: '1201' },
      note: v => t('صافي البيع = ' + r2(v.price * (1 - v.td / 100)) + ' — مجمل الربح = ' + r2(v.price * (1 - v.td / 100) - v.cost), 'Net sale = ' + r2(v.price * (1 - v.td / 100)) + ' — gross profit = ' + r2(v.price * (1 - v.td / 100) - v.cost)),
      build: v => { const n = v.price * (1 - v.td / 100); return [
        E('بيع بضاعة', 'Merchandise sold', [L(v.pay, n, 0), L('4501', 0, n)]),
        E('إثبات تكلفة البضاعة المباعة', 'Cost of goods sold recorded', [L('5001', v.cost, 0), L('1150', 0, v.cost)]),
      ]; },
    },
    {
      id: 'freight_out', cat: 'sale',
      title: t('تكلفة نقل المبيعات (النقل للخارج)', 'Freight-out on sales'),
      rule: t('مصروف بيعي (لا يدخل في صافي المبيعات): النقل للخارج ← مدين، النقدية ← دائن', 'A selling expense (not part of net sales): freight-out → debit; cash → credit'),
      fields: [amt('amount', 'المبلغ', 'Amount'), acc('from', 'الدفع من', 'Paid from', 'CASH')],
      ex: { amount: 2000, from: '1101' },
      build: v => [E('سداد تكلفة نقل البضاعة المباعة', 'Freight-out paid', [L('5705', v.amount, 0), L(v.from, 0, v.amount)])],
    },
    {
      id: 'sales_return', hidden: true, cat: 'sale',
      title: t('مردودات المبيعات (قيدان)', 'Sales return (two entries)'),
      rule: t('١) مردودات ومسموحات المبيعات ← مدين، العملاء ← دائن بسعر البيع. ٢) المخزون ← مدين، تكلفة البضاعة المباعة ← دائن بالتكلفة', '1) Sales returns & allowances → debit, receivables → credit at selling price. 2) Inventory → debit, cost of goods sold → credit at cost'),
      fields: [amt('amount', 'قيمة البضاعة المرتدة', 'Value of goods returned'), amt('cost', 'تكلفتها', 'Their cost'), acc('against', 'تُخصم من', 'Settled against', ['1201', '1101', '1102'])],
      ex: { amount: 11000, cost: 8000, against: '1201' },
      build: v => [
        E('بضاعة مرتدة من العميل', 'Goods returned by customer', [L('4502', v.amount, 0), L(v.against, 0, v.amount)]),
        E('إعادة البضاعة المرتدة للمخزون', 'Returned goods back to inventory', [L('1150', v.cost, 0), L('5001', 0, v.cost)]),
      ],
    },
    {
      id: 'sales_allowance', hidden: true, cat: 'sale',
      title: t('مسموحات المبيعات (قيد واحد)', 'Sales allowance (one entry)'),
      rule: t('العميل يحتفظ بالبضاعة مقابل تخفيض: مردودات ومسموحات المبيعات ← مدين، العملاء ← دائن', 'The customer keeps the goods for a price cut: sales returns & allowances → debit; receivables → credit'),
      fields: [amt('amount', 'قيمة التخفيض', 'Allowance'), acc('against', 'تُخصم من', 'Settled against', ['1201', '1101', '1102'])],
      ex: { amount: 3000, against: '1201' },
      build: v => [E('مسموحات مبيعات للعميل', 'Sales allowance granted', [L('4502', v.amount, 0), L(v.against, 0, v.amount)])],
    },
    {
      id: 'collect_disc', hidden: true, cat: 'sale',
      title: t('التحصيل من العميل (مع خصم نقدي إن وُجد)', 'Collect from the customer (with cash discount if any)'),
      rule: t('النقدية ← مدين بالمحصل؛ الخصم النقدي المسموح به ← مدين؛ العملاء ← دائن بكامل المستحق', 'Cash → debit the amount received; cash discount allowed → debit; receivables → credit the full amount owed'),
      fields: [amt('owed', 'المبلغ المستحق على العميل', 'Amount owed'), pct('disc', 'نسبة الخصم النقدي %', 'Cash discount %'), chk('within', 'التحصيل خلال فترة الخصم', 'Collected within the discount period'), acc('to', 'النقدية في', 'Cash to', 'CASH')],
      ex: { owed: 70000, disc: 2, within: true, to: '1102' },
      settle: { kind: 'customer', when: () => true, gross: v => v.owed, pct: v => v.within ? v.disc : 0, cash: v => v.to, rest: (v, left) => ({ ...v, owed: left }) },
      note: v => { const d = v.within ? r2(v.owed * v.disc / 100) : 0; return t('الخصم = ' + d + ' — المحصل = ' + r2(v.owed - d), 'Discount = ' + d + ' — received = ' + r2(v.owed - d)); },
      build: v => { const d = v.within ? v.owed * v.disc / 100 : 0; return [E('تحصيل من العميل', 'Collection from customer', [L(v.to, v.owed - d, 0), L('4503', d, 0), L('1201', 0, v.owed)])]; },
    },

    /* ---------- Adjusting entries ---------- */
    {
      id: 'adj_accrued_exp', cat: 'adjust', kind: 'adjusting',
      title: t('مصروف مستحق (حصلنا على الخدمة ولم نسدد)', 'Accrued expense (service received, not paid)'),
      rule: t('المصروف ← مدين (قائمة الدخل)، مصروف مستحق (التزام) ← دائن (الميزانية)', 'Expense → debit (income statement); accrued expense (liability) → credit (balance sheet)'),
      fields: [acc('exp', 'حساب المصروف', 'Expense account', 'EXP'), acc('liab', 'الالتزام', 'Liability', ['2301', '2302', '2303']),
        choice('method', 'طريقة الحساب', 'How it is computed', [['direct', t('مبلغ مباشر', 'Direct amount')], ['daily', t('الأجر اليومي × عدد الأيام (رواتب)', 'Daily wage × days (salaries)')], ['interest', t('الأصل × النسبة × المدة (فوائد)', 'Principal × rate × time (interest)')]]),
        when(amt('amount', 'المبلغ المستحق', 'Amount owed'), v => v.method === 'direct'),
        when(amt('daily', 'الأجر اليومي', 'Daily wage'), v => v.method === 'daily'), when(num('days', 'عدد الأيام المستحقة', 'Days owed'), v => v.method === 'daily'),
        when(amt('principal', 'أصل القرض / الكمبيالة', 'Loan / note principal'), v => v.method === 'interest'), when(pct('rate', 'نسبة الفائدة السنوية %', 'Annual interest rate %'), v => v.method === 'interest'),
        when(num('months', 'عدد الأشهر المستحقة', 'Months accrued'), v => v.method === 'interest')],
      ex: { exp: '5101', amount: 2400, liab: '2301', method: 'direct' },
      steps: v => v.method === 'daily' ? t('المصروف المستحق = الأجر اليومي × عدد الأيام = ' + n2(v.daily) + ' × ' + n2(v.days) + ' = ' + n2(accruedAmt(v)), 'Accrued = daily wage × days = ' + n2(v.daily) + ' × ' + n2(v.days) + ' = ' + n2(accruedAmt(v)))
        : v.method === 'interest' ? t('الفائدة المستحقة = الأصل × النسبة × الأشهر ÷ 12 = ' + n2(v.principal) + ' × ' + n2(v.rate) + '% × ' + n2(v.months) + ' ÷ 12 = ' + n2(accruedAmt(v)), 'Accrued interest = principal × rate × months ÷ 12 = ' + n2(v.principal) + ' × ' + n2(v.rate) + '% × ' + n2(v.months) + ' ÷ 12 = ' + n2(accruedAmt(v)))
        : t('المصروف المستحق = ' + n2(v.amount), 'Accrued expense = ' + n2(v.amount)),
      why: t('أساس الاستحقاق: المصروف يُسجل في الفترة التي استفدنا فيها من الخدمة ولو لم يُدفع بعد، فيقابل إيرادات الفترة نفسها.', 'Accrual basis: an expense belongs to the period in which the service was used, even if it is not paid yet, so it is matched with that period\'s revenue.'),
      effect: t('قائمة الدخل: المصروف يزيد فيقل صافي الربح. المركز المالي: الالتزامات (مصروف مستحق) تزيد. حقوق الملكية: تنقص بمقدار المصروف.', 'Income statement: expense up, net profit down. Financial position: liabilities (accrued expense) up. Equity: down by the expense.'),
      build: v => { const a = accruedAmt(v); return [E('تسوية: مصروف مستحق', 'Adjustment: accrued expense', [L(v.exp, a, 0), L(v.liab, 0, a)])]; },
    },
    {
      id: 'adj_accrued_rev', cat: 'adjust', kind: 'adjusting',
      title: t('إيراد مستحق (قدمنا الخدمة ولم نحصل)', 'Accrued revenue (service delivered, not collected)'),
      rule: t('إيراد مستحق (أصل) ← مدين (الميزانية)، الإيراد ← دائن (قائمة الدخل)', 'Accrued revenue (asset) → debit (balance sheet); revenue → credit (income statement)'),
      fields: [acc('rev', 'حساب الإيراد', 'Revenue account', 'REV'), amt('amount', 'المبلغ', 'Amount'), acc('asset', 'الأصل', 'Asset', ['1203', '1204', '1201'])],
      ex: { rev: '4601', amount: 20000, asset: '1203' },
      steps: v => t('الإيراد المستحق = ' + n2(v.amount), 'Accrued revenue = ' + n2(v.amount)),
      why: t('الإيراد يُسجل عند اكتسابه (تقديم الخدمة) لا عند تحصيله؛ ما قدمناه ولم نحصّل ثمنه بعد هو إيراد هذه الفترة.', 'Revenue is recorded when it is earned (service delivered), not when cash comes in; what was delivered but not yet collected is this period\'s revenue.'),
      effect: t('قائمة الدخل: الإيراد يزيد فيزيد صافي الربح. المركز المالي: الأصول (إيراد مستحق) تزيد. حقوق الملكية: تزيد.', 'Income statement: revenue up, net profit up. Financial position: assets (accrued revenue) up. Equity: up.'),
      build: v => [E('تسوية: إيراد مستحق', 'Adjustment: accrued revenue', [L(v.asset, v.amount, 0), L(v.rev, 0, v.amount)])],
    },
    {
      id: 'adj_prepaid', cat: 'adjust', kind: 'adjusting',
      title: t('مصروف مقدم ← ما يخص الفترة', 'Prepaid expense → this period\'s share'),
      rule: t('يتحول جزء الأصل الذي استُهلك إلى مصروف: المصروف ← مدين، المصروفات المقدمة ← دائن', 'The used part of the asset becomes an expense: expense → debit; prepaid expenses → credit'),
      fields: [acc('exp', 'حساب المصروف', 'Expense account', 'EXP'), acc('asset', 'حساب المصروف المقدم', 'Prepaid account', ['1401', '1404', '1405']), amt('total', 'المبلغ المدفوع مقدماً', 'Amount paid in advance'), num('months', 'عدد الأشهر المغطاة', 'Months covered'), num('used', 'الأشهر التي انقضت', 'Months used')],
      ex: { exp: '5702', asset: '1401', total: 3600, months: 36, used: 6 },
      check: v => (v.months > 0 && v.used <= v.months) || t('تحقق من عدد الأشهر', 'Check the months'),
      steps: v => { const a = v.months > 0 ? r2(v.total / v.months * v.used) : 0; return t('ما يخص الفترة = المبلغ ÷ عدد الأشهر × الأشهر المنقضية = ' + n2(v.total) + ' ÷ ' + n2(v.months) + ' × ' + n2(v.used) + ' = ' + n2(a) + ' — ويبقى مقدماً ' + n2(r2(v.total - a)), 'This period = amount ÷ months × months used = ' + n2(v.total) + ' ÷ ' + n2(v.months) + ' × ' + n2(v.used) + ' = ' + n2(a) + ' — still prepaid ' + n2(r2(v.total - a))); },
      why: t('المدفوع مقدماً أصل عند الدفع؛ ما انقضى منه صار مصروفاً لهذه الفترة، والباقي يظل أصلاً للفترات القادمة.', 'A prepayment is an asset when paid; the part used up is this period\'s expense and the rest stays an asset for coming periods.'),
      effect: t('قائمة الدخل: المصروف يزيد فيقل الربح. المركز المالي: الأصول (المصروف المقدم) تنقص. حقوق الملكية: تنقص.', 'Income statement: expense up, profit down. Financial position: assets (prepaid) down. Equity: down.'),
      build: v => { const a = v.months > 0 ? v.total / v.months * v.used : 0; return [E('تسوية: مصروف مقدم', 'Adjustment: prepaid expense used', [L(v.exp, a, 0), L(v.asset || '1401', 0, a)])]; },
    },
    {
      id: 'adj_unearned', cat: 'adjust', kind: 'adjusting',
      title: t('إيراد مقدم ← ما تم اكتسابه', 'Unearned revenue → amount earned'),
      rule: t('يتحول جزء الالتزام الذي قدمنا مقابله الخدمة إلى إيراد: الإيرادات المقدمة ← مدين، الإيراد ← دائن', 'The part of the liability now earned becomes revenue: unearned revenue → debit; revenue → credit'),
      fields: [acc('rev', 'حساب الإيراد', 'Revenue account', 'REV'), amt('total', 'رصيد الإيراد المقدم', 'Unearned balance'), amt('left', 'المتبقي غير مكتسب في نهاية الفترة', 'Still unearned at period end')],
      ex: { rev: '4101', total: 12000, left: 4000 },
      check: v => v.left <= v.total || t('المتبقي أكبر من الرصيد', 'Remaining exceeds the balance'),
      steps: v => t('المكتسب = الرصيد − المتبقي = ' + n2(v.total) + ' − ' + n2(v.left) + ' = ' + n2(r2(v.total - v.left)), 'Earned = balance − still unearned = ' + n2(v.total) + ' − ' + n2(v.left) + ' = ' + n2(r2(v.total - v.left))),
      why: t('المحصّل مقدماً التزام بتقديم خدمة؛ ما قدمناه منه خلال الفترة صار إيراداً مكتسباً، والباقي يظل التزاماً.', 'Cash received in advance is an obligation to deliver; what was delivered in the period is earned revenue and the rest stays a liability.'),
      effect: t('قائمة الدخل: الإيراد يزيد فيزيد الربح. المركز المالي: الالتزامات (إيراد مقدم) تنقص. حقوق الملكية: تزيد.', 'Income statement: revenue up, profit up. Financial position: liabilities (unearned revenue) down. Equity: up.'),
      build: v => [E('تسوية: إيراد مقدم تم اكتسابه', 'Adjustment: unearned revenue earned', [L('2401', v.total - v.left, 0), L(v.rev, 0, v.total - v.left)])],
    },
    {
      id: 'adj_supplies', cat: 'adjust', kind: 'adjusting',
      title: t('المهمات المستخدمة', 'Supplies used'),
      rule: t('المستخدم = الرصيد − المتبقي بالجرد: مصروف المهمات ← مدين، المهمات ← دائن', 'Used = balance − count at period end: supplies expense → debit; supplies → credit'),
      fields: [amt('balance', 'رصيد المهمات (أول الفترة + المشتريات)', 'Supplies balance (opening + purchases)'), amt('left', 'المتبقي بالجرد في نهاية الفترة', 'Left at period-end count')],
      ex: { balance: 8000, left: 2000 },
      prefill: S => ({ balance: S.balOf('1402', S.sums(S.ledger(), null, null)) }),
      check: v => v.left <= v.balance || t('المتبقي أكبر من الرصيد', 'Remaining exceeds the balance'),
      steps: v => t('المستخدم = الرصيد − المتبقي بالجرد = ' + n2(v.balance) + ' − ' + n2(v.left) + ' = ' + n2(r2(v.balance - v.left)), 'Used = balance − count at period end = ' + n2(v.balance) + ' − ' + n2(v.left) + ' = ' + n2(r2(v.balance - v.left))),
      why: t('المهمات أصل عند شرائها؛ ما استُخدم منها خلال الفترة صار مصروفاً، والمتبقي بالجرد هو الأصل في نهاية الفترة.', 'Supplies are an asset when bought; what was used in the period is an expense, and what is left at the count is the asset at period end.'),
      effect: t('قائمة الدخل: مصروف المهمات يزيد فيقل الربح. المركز المالي: الأصول (المهمات) تنقص. حقوق الملكية: تنقص.', 'Income statement: supplies expense up, profit down. Financial position: assets (supplies) down. Equity: down.'),
      build: v => [E('تسوية: المهمات المستخدمة', 'Adjustment: supplies used', [L('5401', v.balance - v.left, 0), L('1402', 0, v.balance - v.left)])],
    },
    {
      id: 'adj_depr', cat: 'adjust', kind: 'adjusting',
      title: t('إهلاك الأصول الثابتة (القسط الثابت)', 'Depreciation (straight-line)'),
      rule: t('الإهلاك السنوي = (التكلفة − الخردة) ÷ العمر. مصروف الإهلاك ← مدين، مجمع الإهلاك ← دائن', 'Annual depreciation = (cost − salvage) ÷ life. Depreciation expense → debit; accumulated depreciation → credit'),
      fields: [acc('accum', 'مجمع الإهلاك', 'Accumulated depreciation', ['1502', '1512', '1522', '1542']), amt('cost', 'تكلفة الأصل', 'Asset cost'), amt('salvage', 'قيمة الخردة', 'Salvage value'), num('life', 'العمر الإنتاجي (سنوات)', 'Useful life (years)'), num('months', 'أشهر الفترة', 'Months in the period')],
      ex: { accum: '1502', cost: 55000, salvage: 5000, life: 5, months: 12 },
      check: v => (v.life > 0 && v.salvage <= v.cost && v.months > 0) || t('تحقق من البيانات', 'Check the inputs'),
      steps: v => { const y = v.life > 0 ? r2((v.cost - v.salvage) / v.life) : 0; return t('الإهلاك السنوي = (التكلفة − الخردة) ÷ العمر = (' + n2(v.cost) + ' − ' + n2(v.salvage) + ') ÷ ' + n2(v.life) + ' = ' + n2(y) + ' — ما يخص ' + n2(v.months) + ' شهراً = ' + n2(y) + ' × ' + n2(v.months) + ' ÷ 12 = ' + n2(r2(y * v.months / 12)), 'Annual = (cost − salvage) ÷ life = (' + n2(v.cost) + ' − ' + n2(v.salvage) + ') ÷ ' + n2(v.life) + ' = ' + n2(y) + ' — for ' + n2(v.months) + ' months = ' + n2(y) + ' × ' + n2(v.months) + ' ÷ 12 = ' + n2(r2(y * v.months / 12))); },
      why: t('تكلفة الأصل الثابت تُوزّع على سنوات استخدامه (مبدأ المقابلة)، فتتحمل كل فترة نصيبها من الإهلاك.', 'A fixed asset\'s cost is spread over the years it is used (matching), so each period carries its share of depreciation.'),
      effect: t('قائمة الدخل: مصروف الإهلاك يزيد فيقل الربح. المركز المالي: مجمع الإهلاك يزيد فتنقص القيمة الدفترية للأصل. حقوق الملكية: تنقص.', 'Income statement: depreciation expense up, profit down. Financial position: accumulated depreciation up, so the asset\'s book value goes down. Equity: down.'),
      build: v => { const a = v.life > 0 ? (v.cost - v.salvage) / v.life * v.months / 12 : 0; return [E('تسوية: إهلاك الأصول الثابتة', 'Adjustment: depreciation', [L(DEPR_EXP_OF_ACCUM[v.accum] || '5601', a, 0), L(v.accum, 0, a)])]; },
    },
    {
      id: 'adj_interest_rev', cat: 'adjust', kind: 'adjusting',
      title: t('إيراد فوائد مستحق', 'Accrued interest revenue'),
      rule: t('الفائدة = الأصل × النسبة × الأشهر ÷ 12. إيرادات مستحقة ← مدين، إيراد الفوائد ← دائن', 'Interest = principal × rate × months ÷ 12. Accrued revenue → debit; interest revenue → credit'),
      fields: [amt('principal', 'أصل المبلغ (الكمبيالة / الوديعة)', 'Principal (note / deposit)'), pct('rate', 'نسبة الفائدة السنوية %', 'Annual interest rate %'), num('months', 'عدد الأشهر المستحقة', 'Months accrued')],
      steps: v => { const i = r2(v.principal * v.rate / 100 * v.months / 12); return t('الفائدة = الأصل × النسبة × الأشهر ÷ 12 = ' + n2(v.principal) + ' × ' + n2(v.rate) + '% × ' + n2(v.months) + ' ÷ 12 = ' + n2(i), 'Interest = principal × rate × months ÷ 12 = ' + n2(v.principal) + ' × ' + n2(v.rate) + '% × ' + n2(v.months) + ' ÷ 12 = ' + n2(i)); },
      why: t('الفائدة تُكتسب مع مرور الوقت؛ ما مضى من المدة حتى نهاية الفترة إيراد لها ولو لم يُحصّل بعد.', 'Interest is earned as time passes; the part up to period end is this period\'s revenue even if not yet collected.'),
      effect: t('قائمة الدخل: إيراد الفوائد يزيد فيزيد الربح. المركز المالي: الأصول (فوائد مستحقة القبض) تزيد. حقوق الملكية: تزيد.', 'Income statement: interest revenue up, profit up. Financial position: assets (interest receivable) up. Equity: up.'),
      build: v => { const i = v.principal * v.rate / 100 * v.months / 12; return [E('تسوية: إيراد فوائد مستحق', 'Adjustment: accrued interest revenue', [L('1204', i, 0), L('4601', 0, i)])]; },
    },
    {
      id: 'adj_interest_exp', cat: 'adjust', kind: 'adjusting',
      title: t('مصروف فوائد مستحق', 'Accrued interest expense'),
      rule: t('الفائدة = الأصل × النسبة × الأشهر ÷ 12. مصروف الفوائد ← مدين، فوائد مستحقة الدفع ← دائن', 'Interest = principal × rate × months ÷ 12. Interest expense → debit; interest payable → credit'),
      fields: [amt('principal', 'أصل القرض / الكمبيالة', 'Loan / note principal'), pct('rate', 'نسبة الفائدة السنوية %', 'Annual interest rate %'), num('months', 'عدد الأشهر المستحقة', 'Months accrued')],
      steps: v => { const i = r2(v.principal * v.rate / 100 * v.months / 12); return t('الفائدة = الأصل × النسبة × الأشهر ÷ 12 = ' + n2(v.principal) + ' × ' + n2(v.rate) + '% × ' + n2(v.months) + ' ÷ 12 = ' + n2(i), 'Interest = principal × rate × months ÷ 12 = ' + n2(v.principal) + ' × ' + n2(v.rate) + '% × ' + n2(v.months) + ' ÷ 12 = ' + n2(i)); },
      why: t('الفائدة تُستحق مع مرور الوقت؛ ما مضى من مدة القرض أو الكمبيالة حتى نهاية الفترة مصروف لها ولو لم يُدفع بعد.', 'Interest builds up as time passes; the part of the loan or note period up to period end is this period\'s expense even if not yet paid.'),
      effect: t('قائمة الدخل: مصروف الفوائد يزيد فيقل الربح. المركز المالي: الالتزامات (فوائد مستحقة الدفع) تزيد. حقوق الملكية: تنقص.', 'Income statement: interest expense up, profit down. Financial position: liabilities (interest payable) up. Equity: down.'),
      build: v => { const i = v.principal * v.rate / 100 * v.months / 12; return [E('تسوية: مصروف فوائد مستحق', 'Adjustment: accrued interest expense', [L('5704', i, 0), L('2303', 0, i)])]; },
    },
  ];

  window.TEMPLATES ={ CATS, LIST, find: id => LIST.find(x => x.id === id) };
})();
