import Stripe from "stripe";
import { json, getUser, isAdmin, torontoDay } from "./_lib/common.js";

const day = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/Toronto" });

// Numbers for the owner's Admin page. Only admin accounts get anything back.
export async function GET(req) {
  const me = await getUser(req);
  if (!me) return json({ error: "Sign in first." }, 401);
  if (!isAdmin(me.profile)) return json({ error: "Not allowed." }, 403);
  const db = me.db;
  const now = Date.now();

  const { data: profiles = [] } = await db
    .from("profiles")
    .select("id, name, email, created_at, premium_until, renew, plan_src, stripe_subscription_id")
    .order("created_at", { ascending: false });
  const { data: states = [] } = await db.from("user_state").select("data, updated_at");
  const since = new Date(now - 30 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
  const { data: usage = [] } = await db.from("ai_usage").select("day, kind, n").gte("day", since);
  const { count: referrals = 0 } = await db.from("referrals").select("referee", { count: "exact", head: true });
  const { data: feedback = [] } = await db
    .from("feedback")
    .select("created_at, email, name, kind, course, page, message")
    .order("created_at", { ascending: false })
    .limit(50);

  const pro = (p) => p.premium_until && new Date(p.premium_until).getTime() + (p.renew ? 864e5 : 0) > now;
  // Matches Stripe: "paying" means a paid month (not a $0 trial), team accounts left out.
  const subbed = profiles.filter((p) => pro(p) && p.stripe_subscription_id && !isAdmin(p));
  const paidSubs = subbed.filter((p) => p.plan_src !== "1-day free trial");
  const paying = paidSubs.length;
  const cancelling = paidSubs.filter((p) => !p.renew).length;
  const onTrial = subbed.filter((p) => p.plan_src === "1-day free trial").length;
  const proNow = profiles.filter(pro).length;
  const teamPro = profiles.filter((p) => pro(p) && isAdmin(p)).length;

  // Sign-ups per day, last 30 days.
  const signups = {};
  for (let i = 29; i >= 0; i--) signups[day(now - i * 864e5)] = 0;
  for (const p of profiles) if (signups[day(p.created_at)] !== undefined) signups[day(p.created_at)]++;

  // Active in the last 7 days (progress saved).
  const active7 = states.filter((s) => now - new Date(s.updated_at).getTime() < 7 * 864e5).length;

  // Courses students picked.
  const courses = {};
  for (const s of states) for (const c of (s.data && s.data.enrolled) || []) courses[c] = (courses[c] || 0) + 1;

  // Studying: questions answered and mock exams finished, from saved progress.
  const study = { answered: 0, blanks: 0, mocks: 0, mocks7: 0, mockAvg: 0, mocksBy: {} };
  let pctSum = 0;
  for (const s of states) {
    const prog = (s.data && s.data.prog) || {};
    for (const [code, p] of Object.entries(prog)) {
      if (!p || typeof p !== "object") continue;
      for (const r of Object.values(p.mcq || {})) if (Array.isArray(r)) study.answered += (Number(r[0]) || 0) + (Number(r[1]) || 0);
      study.blanks += Object.keys(p.blanks || {}).length;
      for (const m of Array.isArray(p.mocks) ? p.mocks : []) {
        study.mocks++;
        study.mocksBy[code] = (study.mocksBy[code] || 0) + 1;
        if (now - Number(m.t) < 7 * 864e5) study.mocks7++;
        if (m.total) pctSum += m.got / m.total;
      }
    }
  }
  study.mockAvg = study.mocks ? Math.round((pctSum / study.mocks) * 100) : 0;

  // Professor Penguin use, last 30 days.
  const ai = { chat: 0, grade: 0, upload: 0, draft: 0 };
  const aiByDay = {};
  for (const u of usage) {
    ai[u.kind] = (ai[u.kind] || 0) + u.n;
    aiByDay[u.day] = (aiByDay[u.day] || 0) + u.n;
  }

  // Money, straight from Stripe.
  let money = null;
  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const subs = await stripe.subscriptions.list({ status: "active", limit: 100 });
    const trials = await stripe.subscriptions.list({ status: "trialing", limit: 100 });
    const bal = await stripe.balance.retrieve();
    const sumBal = (arr) => (arr || []).filter((b) => b.currency === "cad").reduce((n, b) => n + b.amount, 0) / 100;
    const charges = await stripe.charges.list({ created: { gte: Math.floor((now - 30 * 864e5) / 1000) }, limit: 100 });
    const ok = charges.data.filter((c) => c.paid && c.status === "succeeded");
    const gross = ok.reduce((n, c) => n + c.amount, 0);
    const refunded = ok.reduce((n, c) => n + (c.amount_refunded || 0), 0);
    money = {
      live: !String(process.env.STRIPE_SECRET_KEY || "").startsWith("sk_test"),
      activeSubs: subs.data.filter((x) => !x.cancel_at_period_end).length,
      cancellingSubs: subs.data.filter((x) => x.cancel_at_period_end).length,
      trialSubs: trials.data.filter((x) => !x.cancel_at_period_end).length,
      // Only subscriptions that will actually renew next month.
      mrr: subs.data.filter((x) => !x.cancel_at_period_end).reduce((n, x) => n + (x.items.data[0]?.price?.unit_amount || 0), 0) / 100,
      balanceAvailable: sumBal(bal.available),
      balancePending: sumBal(bal.pending),
      last30: (gross - refunded) / 100,
      refunds30: refunded / 100,
    };
  } catch (e) {
    money = { error: "Couldn't reach Stripe." };
  }

  return json({
    today: torontoDay(),
    users: profiles.length,
    newToday: profiles.filter((p) => day(p.created_at) === torontoDay()).length,
    new7: profiles.filter((p) => now - new Date(p.created_at).getTime() < 7 * 864e5).length,
    active7,
    proNow,
    teamPro,
    paying,
    cancelling,
    onTrial,
    referrals,
    study,
    feedback,
    signups,
    courses,
    ai,
    aiByDay,
    money,
    recent: profiles.slice(0, 25).map((p) => ({
      name: p.name,
      email: p.email,
      joined: p.created_at,
      plan: pro(p) ? (p.stripe_subscription_id && p.renew ? "Paying" : p.plan_src || "Pro") : "Basic",
    })),
  });
}
