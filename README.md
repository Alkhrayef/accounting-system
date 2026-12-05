# University Accounting Section – website

A static accounting website (Arabic RTL with an English toggle) built around the course *Principles of Accounting & Reporting* (مبادئ المحاسبة والتقارير). It starts empty: you enter all the numbers.

## Start page and companies

The site opens on a start page: **Start a new company** (its name and capital). Every company starts on 1 January 2026, and its capital is recorded automatically (Dr Cash, Cr Capital). Each company has its own books; "Companies" at the bottom of the menu goes back to the start page. There is no VAT and there is one cash account (النقدية).

The accounting period is the calendar year 2026 unless another one (at most 12 months) is set in Settings; the period at the top is one of its four quarters or all of it.

A light mode (☀ button at the top or on the start page) is remembered in each browser; the dark look is the default.

Sale and purchase forms take a trade discount % next to the amount: as in the course it is not recorded, the operation is recorded at the net amount. Cash-discount terms (e.g. 2% within 10 days) are set with "On account" and applied automatically on settlement.

Two sample companies (a service company with a full accounting cycle, and a merchandising company) can be created from the start page or Settings. Each is a new, separate company; your data is not touched.

## Pages

| Page | Contents |
|---|---|
| Dashboard | Revenue, expenses, net profit/loss, cash; eight quick buttons (sale, purchase, collection, payment, returns & allowances, collect accruals, distributions, other operations); what needs attention; balance status (trial balance before / after adjustments, A = L + E, post-closing trial balance) with entry counters; the accounting cycle checklist; revenue vs. expenses over the period; latest operations |
| Operations | A log of every operation recorded, edited or cancelled: when, what, its amount, with an Edit button |
| Assets & Liabilities | Composition of assets and liabilities, ratios, fixed asset register, what is due, supplier discounts still available, notes and loans, prepaid / unearned schedules |
| Accounting equation | Assets = Liabilities + Equity: a standalone transaction-analysis table (editable columns, saved with the company) and the same table built from the journal entries |
| Inventory costing | A perpetual inventory card (FIFO, moving average, LIFO), the three methods compared, lower of cost or market with its write-down entry; the sale form can suggest the cost of goods sold from the card |
| Invoices | Sales of services or goods: cash / on account (with early-payment discount terms) / part now / note; shipping |
| Purchases & Expenses | Expenses, merchandise, fixed assets, supplies, prepaid expenses over a period; same settlement options; shipping added to cost |
| Journal Entries | The entry box (write an operation, its entry is prepared), "New operation", manual entries with account search and automatic balancing; every entry has an Edit button |
| Customers & Suppliers | Balances from the ledger, advances, statement of account, collect / pay with automatic discount |
| Cash & Capital | Capital, cash and distributions, cash movements |
| Adjustments & Closing | Automatic adjustments (depreciation, prepaids, unearned revenue, accrued interest), manual adjusting entries with calculation steps and a short note on why and on their effect, closing entries (Income Summary → Capital by default, or straight to retained earnings), temporary and permanent accounts, a post-closing trial balance preview, accounting error check |
| Financial Reports | Income statement, balance sheet, changes in equity, cash flows, trial balance, worksheet, general ledger — each says whether it balances; **Print report / PDF / Excel** (current report or all statements) |
| Companies / Settings / Help / Chart of Accounts | At the bottom of the menu |

## Mazen (the assistant on the left)

Mazen answers questions about the system and about the course itself (the professor's 8 decks: framework, statements, equation, journal and ledger, trial balance, adjustments, worksheet, closing, merchandising), explains any entry side by side with the debit / credit rule ("ما قيد شراء سيارة على الحساب؟"), deletes an entry on request ("احذف القيد JE-0003"), prepares any operation written in a sentence (purchase, sale, revenue, expense, collection, payment, returns & allowances, accruals, distributions, capital, loans), reviews the entries for mistakes, and opens any entry for editing ("عدّل القيد JE-0003 المبلغ 5000"). New customer / supplier names in a sentence are added automatically. His built-in answers work everywhere; on the published page Claude answers what he cannot.

## Files

```
index.html        the page
css/styles.css    styling
js/i18n.js        Arabic / English labels
js/store.js       chart of accounts, accounting engine, operations log, editing
js/templates.js   ready-made journal entries
js/export.js      Excel (.xlsx) and PDF export, made in the browser
js/samples.js     the two sample companies
js/app.js         pages, forms, reports, the entry agent and Mazen
```

## Publish

Upload the whole folder (keep `css` and `js` next to `index.html`) to any static host: Netlify Drop, GitHub Pages or the university web server. No build step.

## Data

Saved in each visitor's browser (localStorage). Use **Settings → Export backup** to save a copy and **Import backup** to restore it.

When the page runs as a published Claude artifact, `connectRemote` in `js/store.js` also saves each company's book online so it shows on every device. Opened as a plain file or on another host, that code does nothing.

## Controls

- Every entry is checked before it is saved: no negative amounts, debits = credits, and entries on Debtors (1201) or Creditors (2101) must name the customer or supplier.
- Nothing can be paid out of cash beyond what is there on that date.
- Any entry can be edited (amount, date, description, accounts) or deleted (the Delete button next to Edit; permanent, noted in the operations log; refused in a closed period, for closing entries, when automatic adjustments rest on it, or when it would leave cash negative). Documents can also be cancelled, and manual entries reversed, by a reversing entry, which keeps them on record.
- Recording closing entries closes the books through the closing date: nothing can be recorded, edited or cancelled on or before it.
- Books saved by an earlier version keep working: a book already closed into retained earnings keeps that closing method, and assets / loans that already have automatic entries keep the accounts they used. New ones use the detailed accounts (depreciation expense per asset type, interest receivable / payable, prepaid rent / insurance).
- Every main page has a "Print / PDF" button (PDF or Excel of the page's tables); a "?" next to section titles explains the section.
- Invoices are internal revenue documents, not certified tax (e-)invoices.
- Entries on a customer or supplier (from any form, a return or a manual entry) settle their oldest open documents first, so balances and document statuses always agree.

## AI (published page only)

On the published Claude artifact (capability `sample`), Mazen and the entry box ask Claude for what the built-in reading cannot handle, and the error check can ask for an AI review of the books. Each use asks the viewer's permission and uses their own Claude account.
