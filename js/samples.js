/* ==========================================================
   Sample companies: each button creates a NEW, separate company
   already filled with data, through the same checked postings the
   forms use. The user's own companies are never touched.
   ========================================================== */
(function () {
  const Y = '2026';
  const d = (m, day) => Y + '-' + String(m).padStart(2, '0') + '-' + String(day).padStart(2, '0');

  /** Run the postings; if any of them is refused, the half-made company is removed again. */
  function build(S, names, capital, steps) {
    const id = S.createCompany(names.ar, { capital });
    try {
      S.setOrg({ ar: names.ar, en: names.en });
      steps();
    } catch (ex) {
      S.deleteCompany(id);
      throw ex;
    }
    return id;
  }

  /** Service company: the whole cycle for the first quarter (transactions, adjustments; closing left to the user). */
  function service(S, lang) {
    const L = (ar, en) => (lang === 'en' ? en : ar);
    const uid = S.util.uid;
    return build(S, { ar: 'شركة خدمات (مثال)', en: 'Service company (example)' }, 100000, () => {
      const cust = S.addContact({ kind: 'customer', name: L('العميل أ', 'Customer A') });
      const supp = S.addContact({ kind: 'supplier', name: L('مورد المهمات', 'Supplies vendor') });
      const cash = (date, amount) => [{ id: uid(), date, amount, from: '1101', initial: true }];
      const rcv = (date, amount) => [{ id: uid(), date, amount, to: '1101', initial: true }];
      // equipment for cash, depreciated automatically over 5 years
      S.addExpense({ date: d(1, 2), account: '1541', desc: L('شراء معدات نقداً', 'Equipment bought for cash'), list: 30000, tradePct: 0, amount: 30000, vatRate: 0,
        liab: S.liabFor('1541', null), payments: cash(d(1, 2), 30000), asset: { salvage: 0, life: 5, start: d(1, 1) } });
      // insurance paid for 12 months in advance (prepaid insurance, used up month by month)
      S.addExpense({ date: d(1, 3), account: S.prepaidFor('5702'), desc: L('تأمين مدفوع مقدماً لسنة', 'Insurance paid for a year in advance'), list: 6000, tradePct: 0, amount: 6000, vatRate: 0,
        liab: S.liabFor('1405', null), payments: cash(d(1, 3), 6000), prepaid: { acc: '5702', start: d(1, 1), months: 12 } });
      // supplies on account
      const sup = S.addExpense({ supplierId: supp.id, date: d(1, 5), dueDate: d(2, 4), account: '1402', desc: L('شراء مهمات على الحساب', 'Supplies bought on account'), list: 5000, tradePct: 0, amount: 5000, vatRate: 0, liab: '2101', payments: [] });
      // services: cash, and on account
      S.addInvoice({ date: d(1, 15), account: '4101', desc: L('إيراد خدمات نقداً', 'Services for cash'), list: 25000, tradePct: 0, amount: 25000, vatRate: 0, receipts: rcv(d(1, 15), 25000) });
      const inv = S.addInvoice({ customerId: cust.id, date: d(1, 20), dueDate: d(2, 19), account: '4101', desc: L('خدمات على الحساب', 'Services on account'), list: 15000, tradePct: 0, amount: 15000, vatRate: 0, recv: '1201', receipts: [] });
      S.settle('customer', cust.id, d(2, 10), '1101', [{ docId: inv.id, settle: 10000 }]);
      S.settle('supplier', supp.id, d(2, 15), '1101', [{ docId: sup.id, settle: 3000 }]);
      S.addExpense({ date: d(2, 28), account: '5101', desc: L('رواتب فبراير', 'February salaries'), list: 8000, tradePct: 0, amount: 8000, vatRate: 0, liab: S.liabFor('5101', null), payments: cash(d(2, 28), 8000) });
      // cash received in advance for 6 months of service (unearned, earned month by month)
      S.addInvoice({ customerId: cust.id, date: d(3, 1), account: '4101', desc: L('تحصيل مقدم عن خدمة 6 أشهر', 'Received in advance for 6 months of service'), list: 6000, tradePct: 0, amount: 6000, vatRate: 0,
        receipts: rcv(d(3, 1), 6000), unearned: { start: d(3, 1), months: 6 } });
      S.addExpense({ date: d(3, 10), account: '5201', desc: L('فاتورة الكهرباء والمياه', 'Electricity and water bill'), list: 1200, tradePct: 0, amount: 1200, vatRate: 0, liab: S.liabFor('5201', null), payments: cash(d(3, 10), 1200) });
      S.addDistribution({ date: d(3, 20), amount: 4000 });
      // period end: automatic adjustments (depreciation, prepaid insurance, unearned revenue) and manual ones
      const end = d(3, 31);
      if (S.autoAdjustments(end).length) S.recordAuto(end);
      const adj = (ar, en, lines) => ({ date: end, desc: { ar, en }, kind: 'adjusting', lines });
      S.addJournals([
        adj('تسوية: المهمات المستخدمة', 'Adjustment: supplies used', [{ acc: '5401', dr: 2000, cr: 0 }, { acc: '1402', dr: 0, cr: 2000 }]),
        adj('تسوية: رواتب مستحقة', 'Adjustment: accrued salaries', [{ acc: '5101', dr: 1500, cr: 0 }, { acc: '2301', dr: 0, cr: 1500 }]),
        adj('تسوية: إيراد مستحق', 'Adjustment: accrued revenue', [{ acc: '1203', dr: 2500, cr: 0 }, { acc: '4101', dr: 0, cr: 2500 }]),
      ], { kind: 'adjust', ar: '3 تسويات يدوية بتاريخ ' + end, en: '3 manual adjustments on ' + end, amount: 6000 });
    });
  }

  /** Merchandising company: purchases and sales (perpetual), returns, discounts, freight, and its inventory card. */
  function merch(S, lang) {
    const L = (ar, en) => (lang === 'en' ? en : ar);
    const uid = S.util.uid;
    return build(S, { ar: 'شركة تجارية (مثال)', en: 'Merchandising company (example)' }, 150000, () => {
      const supp = S.addContact({ kind: 'supplier', name: L('مورد البضاعة', 'Goods supplier') });
      const cust = S.addContact({ kind: 'customer', name: L('عميل الجملة', 'Wholesale customer') });
      const terms = { discPct: 2, discDays: 10, netDays: 30 };
      // 500 units × 100 on account (2/10, n/30); freight-in paid in cash is added to the cost
      const bill = S.addExpense({ supplierId: supp.id, date: d(1, 5), dueDate: d(2, 4), account: '1150', desc: L('شراء 500 وحدة × 100 على الحساب', 'Bought 500 units × 100 on account'),
        list: 50000, tradePct: 0, amount: 50000, vatRate: 0, liab: '2101', payments: [], terms, freight: { amount: 1000, from: '1101' } });
      // 20 units returned to the supplier
      S.addReturn('purchase', { partyId: supp.id, date: d(1, 8), returns: 2000, allowances: 0, settle: 'account' });
      // paid within the discount period: 2% of 48,000 reduces the cost of inventory
      S.settle('supplier', supp.id, d(1, 14), '1101', [{ docId: bill.id, settle: 48000 }]);
      S.addExpense({ date: d(1, 20), account: '1150', desc: L('شراء 200 وحدة × 110 نقداً', 'Bought 200 units × 110 for cash'), list: 22000, tradePct: 0, amount: 22000, vatRate: 0,
        liab: S.liabFor('1150', null), payments: [{ id: uid(), date: d(1, 20), amount: 22000, from: '1101', initial: true }] });
      // 300 units sold on account at 160 (cost by FIFO: 300 × 100)
      const sale = S.addInvoice({ customerId: cust.id, date: d(1, 25), dueDate: d(2, 24), account: '4501', desc: L('بيع 300 وحدة × 160 على الحساب', 'Sold 300 units × 160 on account'),
        list: 48000, tradePct: 0, amount: 48000, vatRate: 0, cost: 30000, recv: '1201', receipts: [], terms });
      // an allowance for a defect, then collection within the discount period
      S.addReturn('sale', { partyId: cust.id, date: d(1, 28), returns: 0, allowances: 1600, cost: 0, settle: 'account' });
      S.settle('customer', cust.id, d(2, 3), '1101', [{ docId: sale.id, settle: 46400 }]);
      // 250 units for cash at 165 (cost by FIFO: 180 × 100 + 70 × 110); the seller pays the shipping
      S.addInvoice({ date: d(2, 15), account: '4501', desc: L('بيع 250 وحدة × 165 نقداً', 'Sold 250 units × 165 for cash'), list: 41250, tradePct: 0, amount: 41250, vatRate: 0, cost: 25700,
        receipts: [{ id: uid(), date: d(2, 15), amount: 41250, to: '1101', initial: true }], freight: { amount: 500, from: '1101' } });
      const cashExp = (date, account, ar, en, amount) => S.addExpense({ date, account, desc: L(ar, en), list: amount, tradePct: 0, amount, vatRate: 0, liab: S.liabFor(account, null),
        payments: [{ id: uid(), date, amount, from: '1101', initial: true }] });
      cashExp(d(3, 5), '5501', 'إيجار المحل لشهر مارس', 'Shop rent for March', 3000);
      cashExp(d(3, 25), '5101', 'رواتب الربع الأول', 'First-quarter salaries', 6000);
      // the inventory card with the same units (FIFO)
      S.setTool('inv', { method: 'fifo', item: L('البضاعة', 'Merchandise'), begin: { qty: 0, cost: 0 }, moves: [
        { id: uid(), date: d(1, 5), type: 'buy', qty: 480, cost: 100, desc: L('مشتريات 500 وحدة − مردودات 20', 'Bought 500 units − 20 returned') },
        { id: uid(), date: d(1, 20), type: 'buy', qty: 200, cost: 110, desc: L('مشتريات نقدية', 'Cash purchase') },
        { id: uid(), date: d(1, 25), type: 'sell', qty: 300, desc: L('مبيعات على الحساب', 'Sale on account') },
        { id: uid(), date: d(2, 15), type: 'sell', qty: 250, desc: L('مبيعات نقدية', 'Cash sale') }] });
    });
  }

  window.Samples = { service, merch };
})();
