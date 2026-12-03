# Sri Rudra portal-plus

> Repository: `Hemaraja9994/sri-rudra-portal-plus` (renamed from `sri-rudra-admin-` on 26 Nov 2026).
> Not to be confused with `sri-rudra-admin` (no dash), which deploys the public website
> (`sri-rudra-speech-hearing-clinic`) and is linked to the original portal's Pages project.

A new look and **clinician dashboards (Audiology and Speech-Language Pathology)** for the Sri Rudra
admin portal at admin.srirudraspeechandhearing.com, added **without changing the portal's own code**.

The portal's source code is not available, so this is a small Cloudflare Worker that sits in front of it:

| Path | What happens |
|---|---|
| any portal page | passed to the portal unchanged; HTML pages get `/__srr/theme.css` and `/__srr/overlay.js` |
| `/clinical/audiology`, `/clinical/slp` | the clinician dashboards (React app in `clinical/`) |
| `/clinical/api/...` | their API (`worker/clinical.js`) |
| `/__srr/...` | theme, small sidebar script, Carlito fonts (SIL OFL) |

- **Sign-in** is the portal's own: every clinical request is checked with the portal's `/api/session`.
- **Data**: two new tables in the portal database `sri-rudra-portal-db` — `clin_patients` and
  `clin_entries`. Existing tables are only read (appointments, test reports, HA trials and sales are
  matched to a patient by the last 10 digits of the phone number). Changes are written to `audit_log`.
- **Printing** is untouched: the theme only applies on screen.
- **Theme**: navy `#173451` and orange `#f46b20` with Carlito, after the DegluTech workspace.

## Address

Everything lives on the clinic's own domain:

| Address | What |
|---|---|
| https://srirudraspeechandhearing.com | public website and its staff area (CRM) — repo `Clinic_Web` |
| https://admin.srirudraspeechandhearing.com | daily portal, new look and clinical dashboards — this Worker |

- This Worker has **no other address**: `workers_dev = false` and `preview_urls = false`.
- It runs through the route `admin.srirudraspeechandhearing.com/*` (zone `srirudraspeechandhearing.com`,
  failure mode **Fail open**), set in Cloudflare → Workers & Pages → `sri-rudra-portal-plus` → Domains.
  The route is deliberately not in `wrangler.toml`: a `routes` entry there would make every deploy
  replace it. It shows under "Routes", not "Custom domains", because the portal itself still owns the
  address and this Worker sits in front of it.
- The clinical pages check sign-in by asking admin.srirudraspeechandhearing.com/api/session (Cloudflare
  sends a Worker's request to its own route straight to the portal). `PORTAL_ORIGIN` is only used in
  local development.
- The two Pages projects' built-in addresses (sri-rudra-portal.pages.dev and
  sri-rudra-speech-hearing-clinic.pages.dev) are redirected to the clinic's domain by a Cloudflare Bulk
  Redirect (account → Bulk redirects), keeping the path.
- **Undo the new look**: delete the route. The portal goes straight back to the old look; the clinical
  tables stay.
- **Undo a bad update**: Cloudflare → `sri-rudra-portal-plus` → Deployments → the previous version →
  Rollback.

## Install as an app

Staff can install the portal like an app: its own icon and window on a computer, full-screen from the
Home Screen on a phone. It is the same portal (same sign-in, always the current version).

| Device | How |
|---|---|
| Windows or Mac, Chrome or Edge | one click: "Install app" (the browser's own install box) |
| Android, Chrome | one click: "Install app" |
| iPhone or iPad | Apple allows no install button: Share → Add to Home Screen → Add (shown step by step) |

Where the link appears: a card under the sign-in form, "Install app" at the end of the sidebar (portal
and clinical pages), the shareable page **admin.srirudraspeechandhearing.com/install** (with a QR code
for phones), and "Install admin portal app" in the website's staff area (repo `Clinic_Web`).

Files: `static/__srr/app.webmanifest` (name, icons, shortcuts to Appointments, Audiology and SLP),
`icons/` (श्री drawn in Noto Serif Devanagari Bold, SIL OFL), `install.js` (install button logic and
the iPhone steps), `install.html` (served at `/install`), `sw.js` (served at `/sw.js`) and
`offline.html`.

The service worker caches only the "No internet connection" page. Portal pages and patient data are
never stored on the device. To switch it off for everyone, follow the comment at the top of `sw.js`.

## Collection categories

The portal's Collections page has its category list built in. The Worker swaps it for the list in
`worker/categories.js` as the page passes through (one entry per test or item). Never remove or
rename an id already in use (a label may change, as "Implant Dry Bricks" became "Implant Dry Aid
Kit" on 30 Nov 2026, with the id kept); if the portal is redeployed with a different built-in list,
the swap simply does not happen.

**Record collection** (30 Nov 2026): the portal's own "Record collection" button and the orange
"✓ Tick tests & items" button now both open the tick list; each line is **Done** (paid, saved as a
collection) or **Recommended** (only printed); patient name and referring doctor go into Notes; "Record &
print slip" / "Print slip" print the referral slip from a hidden frame. "Single entry form" in the panel
opens the portal's original form. A "Price list" button sits next to it and in the sidebar.

**Bills** (30 Nov 2026): "Record & make bill" takes the next bill number (one running series,
KV key `config/billno`), saves the Done lines with "Bill No. N" in Notes, then shows the bill with every
field editable (name, lines, qty, rate, letterhead, terms) and prints it like the paper "Cash bill /
invoice". Letterhead, GSTIN 37AFFFS3375C1ZY, address, phone and hearing-aid terms are prefilled from
the paper bill book (`BILL_DEFAULTS` in `shared/services.js`) and edited per centre on `/clinical/prices`
(KV key `config/centres`). Terms print automatically when the bill has a hearing-aid item.

**Record tests & items** (button next to "Record collection", `static/__srr/collections.js`): staff
tick the tests and items paid for, or tap a combination (PTA & Impedance, PTA & Tinnitus Evaluation,
Impedance & Tinnitus Evaluation, BERA & OAE, BERA, OAE & Impedance, PTA, Impedance, OAE & BERA),
type each amount and save. Each ticked line is saved as its own collection through the portal's own
`POST /api/collections`, so per-test totals stay correct; the combination name goes into Notes. The
groups and combinations are `GROUPS` and `COMBINATIONS` in `worker/categories.js`.

**By bill, referring doctors, expense categories** (3 Dec 2026):
- **Collections "By bill" view** (`static/__srr/collections.js`): the portal's one-row-per-test table is
  read as shown (so its filters still work), hidden, and replaced by one row per bill: date, patient,
  *Referred by*, tests, payment, bill number, total. A bill opens to its entries with the portal's own
  Edit and Delete. "Each entry" brings back the portal's table. Older entries are read from Notes
  ("Patient: … · Ref: Dr. … · Bill No. …"), so nothing stored was changed.
- **Export CSV** (the portal's own button, taken over on Collections since 3 Dec 2026): saves what the
  filters show, arranged for Excel: Patient, Referred by and Bill No. in their own columns, dates as
  dd-mm-yyyy, plain-number amounts and a TOTAL row. "By bill" view: one row per bill with a column per
  test or item; "Each entry" view: one row per entry. With nothing listed, the portal's export runs.
- **Referring doctors**: "Referred by Dr." in the panel is a drop-down of saved names (Workers KV,
  `config/doctors`, `/clinical/api/doctors`) plus names already in the list on screen; a new name is
  added on saving. Names are stored without "Dr." and with capitals ("dr suneel" -> "Suneel").
- **Expenses**: the built-in category list is swapped (`EXPENSE_CATEGORIES` in `worker/categories.js`)
  to add **Courier** and **RTC Courier**; the label helper prints "RTC" in capitals.

## Excel and PDF downloads, Finance insights (3 Dec 2026)

- **Excel + PDF + Print on every section** (raised icon buttons; Print opens the same A4 PDF in the print window) (`static/__srr/exports.js`, loaded on every portal page and the
  clinical app): Sales, HA Trials, Collections, HA Orders, Expenses, Appointments, Test Reports (Past
  reports tab), Attendance, and the Audiology / SLP patient lists. The portal's "Export CSV" is hidden.
  Both save what the filters show, read from the table on screen. Excel is a real .xlsx (small zip
  writer, no library): letterhead rows, bold frozen headings, column widths, numbers as numbers, a
  TOTAL row, dates as dd-mm-yyyy. PDF is A4 (landscape when a table has more than 8 columns) with the
  logo and the letterhead of the centre filtered (Price list & bill details; main details for "All"),
  page numbers and "Generated on". The PDF uses jsPDF + jspdf-autotable (MIT), copied at build time
  into `dist/__srr/vendor` (served by the portal itself). The PDF font has Western letters only: ₹
  prints as "Rs." and other scripts as "?".
- **Finance insights** (`/clinical/finance`, owner and admin only; link in the sidebar and on the
  Dashboard): collections, expenses, net, hearing-aid sales with change vs the previous period of the
  same length; month-by-month chart; income by test & item; referring doctors (from collection Notes
  and HA sales "Referred by"); profit per centre and expenses by category; HA sales by brand; payment
  methods. Each section links to its portal page. Excel (one sheet per section) and PDF.
  API `worker/finance.js` (reads collections, expenses, ha_sales, clinics, brands; writes nothing to
  them); totals in `shared/finance.js`.
- **AI suggestions**: "Get suggestions" (Workers AI, `runModel` in `worker/ai.js`) for the period on
  screen, and an automatic summary of the month just ended made by the cron in `wrangler.toml`
  (00:30 UTC on the 1st, retried on the 2nd and 3rd only if missing), kept in KV
  `finance/monthly/YYYY-MM`. The AI gets totals only: no patient names or phone numbers.

## Tests & services, referral slip and price list (30 Nov 2026)

- **Tests & services** (patient page, `clinical/src/Services.jsx`): tick tests and items as on the paper
  referral slip, mark each *Recommended* or *Done*, with its price. Saved as one timeline entry of kind
  `services` in `clin_entries` (JSON body, `shared/services.js`) — no new table.
- **Print slip**: "Save & print slip", or "Print slip" on a saved entry. Hearing tests and Speech show
  every box (ticked or not, like the paper slip); hearing aid and implant items show only what was ticked.
- **Price list** (`/clinical/prices`, owner/admin): one price per item for every centre, kept in Workers
  KV (`FILES`, key `config/prices`) — no database step. The Collections panel and the checklist fill
  amounts from it; staff can change an amount for one patient.

## Where each version lives (checked 30 Nov 2026)

| Code | Source of truth | Deployed from |
|---|---|---|
| This Worker (new look, clinical pages, categories, Record tests & items) | this repo, `main` | this repo, `main` (Workers Builds) |
| Public website + its staff area (`/admin/`) | `Clinic_Web`, branch `live` | `sri-rudra-admin`, branch `live`, folder `website/` |
| Daily staff portal itself (Pages project `sri-rudra-portal`) | **only on the clinic laptop** — not in GitHub | uploaded by hand from the laptop |

- `sri-rudra-admin` `main` holds an older partial copy of the portal and is connected to the
  portal's Pages project: do not push to it.
- On 30 Nov 2026 the deployed website (`sri-rudra-admin` `live`) was ahead of `Clinic_Web` `live`
  (tympanogram axes, per-test bill/report selection from the `cursor/impedance-axes-test-selection-3460`
  branch). Bring `Clinic_Web` `live` up to it before changing the website again.
- To get the portal's own source into GitHub, push its folder from the clinic laptop into
  `sri-rudra-admin` as `admin/` (on a new branch, not `main`).

## Reports, therapy plans and AI records

On each patient's page, and from "Add from file" on the caseload:

- **Add from file** — upload a case sheet, report or photo; Cloudflare Workers AI (free daily
  allowance) reads it and fills in the Add patient form for the clinician to check, with a
  duplicate-patient check. Files are kept with the patient in Workers KV (binding `FILES`).
- **Diagnostic reports** — templates matched to the clinic's own reports: audiology (PTA/SRT/SDS,
  immittance impression, separate right/left **audiogram plots**, OAE, BERA/ABR, ASSR, VEMP,
  tinnitus — each optional and editable) and SLP (voice, fluency, child, adult, with ASHA
  protocols). The impression is AI-drafted and editable; the per-ear diagnosis is clinician-written.
  Reports print on A4 with the clinic logo and letterhead.
- **Therapy plans** — the AI drafts the framework, goals and every session; the clinician edits,
  ticks sessions done (added to the timeline), records the progress data sheet, and prints.
- **Master control** (`/clinical/master`, owner/admin only) — every centre with its staff; add
  people, move them, change roles, switch accounts off, reset passwords. Works on the portal's own
  staff and centre records.

AI use is recorded in the portal's audit log; nothing is saved or printed without a clinician's
click. The report/plan models are in `shared/reports.js` and `shared/plans.js`; the server is
`worker/documents.js` and `worker/ai.js`; local development uses `--var AI_MOCK:1` for fixed answers.

## One-time database step

Two additive migrations in `sri-rudra-portal-db` (Cloudflare → D1 → Console → Execute; safe to run
twice): `docs/d1-console-clinical.sql` (patients and entries) and `docs/d1-console-clinical-2.sql`
(files, reports, plans). All `CREATE TABLE IF NOT EXISTS`. Also needs the `FILES` KV namespace and
the Workers AI binding (both in `wrangler.toml`).

## Development

```bash
npm install
npm test          # clinical rules (shared/clinical.js)
npm run build     # dashboards -> dist/clinical, theme -> dist/__srr
npx wrangler dev --var PORTAL_ORIGIN:http://127.0.0.1:8790   # against a local stand-in portal
```

Cloudflare builds and deploys this repository on every push to `main`
(Workers Builds: build `npm run build`, deploy `npx wrangler deploy`). There is no preview address,
so a push to `main` goes **straight to the live portal**: test locally with the stand-in portal first,
and push only once the change is approved.
