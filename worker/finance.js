// Finance insights API (/clinical/api/finance...), owner and admin only.
// Reads the portal's own tables (collections, expenses, ha_sales, clinics, brands); writes nothing to
// them. AI suggestions use Cloudflare Workers AI and get totals only: no patient names or phones.
// Suggestions and the monthly summaries are kept in Workers KV (FILES): finance/latest, finance/monthly/YYYY-MM.
import { indiaToday } from '../shared/clinical.js';
import { aiDigest, isIso, previousPeriod, summarizeFinance } from '../shared/finance.js';
import { runModel } from './ai.js';
import { CATEGORIES } from './categories.js';
import { HttpError, audit, json, nowSql, readJson } from './common.js';

const LABELS = Object.fromEntries(CATEGORIES);
const MONTHLY_PREFIX = 'finance/monthly/';

function onlyManagers(ctx) {
  if (!ctx.user.canManageUsers) throw new HttpError(403, 'Finance insights are for the clinic owner and admins only.');
}

function readPeriod(params) {
  const today = indiaToday();
  const from = params.from || `${today.slice(0, 7)}-01`;
  const to = params.to || today;
  if (!isIso(from) || !isIso(to) || from > to) throw new HttpError(400, 'Choose a valid From and To date.');
  if (Date.parse(to) - Date.parse(from) > 3 * 366 * 86400000) throw new HttpError(400, 'Choose a period of up to three years.');
  const clinic = params.clinic && /^\d+$/.test(String(params.clinic)) ? Number(params.clinic) : null;
  return { from, to, clinic };
}

export async function financeSummary(db, { from, to, clinic }) {
  const prev = previousPeriod(from, to);
  const where = (col) => `${col} BETWEEN ? AND ?${clinic ? ' AND clinic_id = ?' : ''}`;
  const args = clinic ? [prev.from, to, clinic] : [prev.from, to];
  const [collections, expenses, sales, clinics] = await db.batch([
    db.prepare(`SELECT id, clinic_id, collection_date, category, amount_paise, method, notes FROM collections WHERE ${where('collection_date')}`).bind(...args),
    db.prepare(`SELECT id, clinic_id, spent_on, category, amount_paise FROM expenses WHERE ${where('spent_on')}`).bind(...args),
    db.prepare(`SELECT s.clinic_id, s.sale_date, s.qty, s.sale_paise, s.profit_paise, s.dr_share_paise, s.holistic_share_paise, s.referred_by, b.name AS brand_name
                FROM ha_sales s LEFT JOIN brands b ON b.id = s.brand_id WHERE s.sale_date BETWEEN ? AND ?${clinic ? ' AND s.clinic_id = ?' : ''}`).bind(...args),
    db.prepare('SELECT id, name FROM clinics ORDER BY name'),
  ]);
  const summary = summarizeFinance(
    { collections: collections.results, expenses: expenses.results, sales: sales.results },
    { from, to, prevFrom: prev.from, prevTo: prev.to },
    { labels: LABELS, clinics: clinics.results },
  );
  summary.clinic = clinic;
  summary.clinics = clinics.results;
  return summary;
}

async function getFinance(ctx) {
  onlyManagers(ctx);
  const q = Object.fromEntries(ctx.url.searchParams);
  return json(await financeSummary(ctx.db, readPeriod(q)));
}

// ---------- AI suggestions ----------

const SYSTEM = `You are a practice-management adviser for a small Indian audiology, hearing-aid and speech-language pathology clinic.
You get the clinic's totals for a period (in Indian rupees) with the previous period for comparison.
Write practical, specific advice the owner can act on next month. Base every point on the numbers given; quote the figures you rely on.
Cover: which services and referring doctors bring income and which are growing or falling; costs that are high or rising; profit per centre;
hearing-aid sales; and concrete strategies (referral relationships, follow-up and review visits, package pricing, under-used services,
cost control, staffing at centres). Be honest when data is thin (few records) and say what to record better.
Never invent numbers. Do not give legal, tax or medical advice. Plain English, short sentences.`;

const SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    highlights: { type: 'array', items: { type: 'string' } },
    concerns: { type: 'array', items: { type: 'string' } },
    strategies: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, detail: { type: 'string' } }, required: ['title', 'detail'] } },
    data_gaps: { type: 'array', items: { type: 'string' } },
  },
  required: ['headline', 'highlights', 'concerns', 'strategies'],
};

const cleanList = (v, n) => (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? x.trim() : x)).filter(Boolean).slice(0, n);

export async function financeInsights(env, summary, centreName) {
  const digest = aiDigest(summary, centreName);
  const out = await runModel(env, {
    system: SYSTEM,
    content: `Clinic figures (JSON):\n${JSON.stringify(digest)}`,
    schema: SCHEMA,
    maxTokens: 1800,
  });
  return {
    headline: String(out.headline || '').trim().slice(0, 400),
    highlights: cleanList(out.highlights, 8).map((s) => String(s).slice(0, 500)),
    concerns: cleanList(out.concerns, 8).map((s) => String(s).slice(0, 500)),
    strategies: cleanList(out.strategies, 8).filter((s) => s && s.title).map((s) => ({ title: String(s.title).slice(0, 160), detail: String(s.detail || '').slice(0, 700) })),
    data_gaps: cleanList(out.data_gaps, 5).map((s) => String(s).slice(0, 400)),
    period: summary.period,
    centre: centreName || 'All centres',
    made_at: nowSql(),
  };
}

async function postInsights(ctx) {
  onlyManagers(ctx);
  const body = await readJson(ctx.request);
  const period = readPeriod(body || {});
  const summary = await financeSummary(ctx.db, period);
  const centre = period.clinic ? (summary.clinics.find((c) => c.id === period.clinic) || {}).name : '';
  const insights = await financeInsights(ctx.env, summary, centre);
  insights.made_by = ctx.user.full_name || '';
  if (ctx.env.FILES) await ctx.env.FILES.put('finance/latest', JSON.stringify(insights)).catch(() => {});
  await audit(ctx, 'clinical.finance.ai', 'finance', null, { from: period.from, to: period.to, clinic: period.clinic });
  return json(insights);
}

async function getMonthly(ctx) {
  onlyManagers(ctx);
  if (!ctx.env.FILES) return json({ summaries: [] });
  const list = await ctx.env.FILES.list({ prefix: MONTHLY_PREFIX });
  const keys = list.keys.map((k) => k.name).sort().reverse().slice(0, 12);
  const summaries = (await Promise.all(keys.map((k) => ctx.env.FILES.get(k, { type: 'json' }).catch(() => null)))).filter(Boolean);
  return json({ summaries });
}

export const FINANCE_ROUTES = [
  ['GET', /^\/finance$/, getFinance],
  ['POST', /^\/finance\/insights$/, postInsights],
  ['GET', /^\/finance\/monthly$/, getMonthly],
];

// ---------- the monthly summary (Cloudflare cron, 1st of each month) ----------
// Summarises the month just ended, all centres, and keeps it under finance/monthly/YYYY-MM.
export async function monthlyFinanceSummary(env, now = Date.now()) {
  if (!env.DB || !env.FILES) return;
  const today = indiaToday(now);
  const firstOfThis = `${today.slice(0, 7)}-01`;
  const last = new Date(Date.parse(`${firstOfThis}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const from = `${last.slice(0, 7)}-01`;
  const key = `${MONTHLY_PREFIX}${last.slice(0, 7)}`;
  if (await env.FILES.get(key)) return; // already made
  const summary = await financeSummary(env.DB, { from, to: last, clinic: null });
  const insights = await financeInsights(env, summary, 'All centres');
  insights.month = last.slice(0, 7);
  insights.kpis = summary.kpis;
  insights.made_by = 'Automatic monthly summary';
  await env.FILES.put(key, JSON.stringify(insights));
}
