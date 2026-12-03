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

  const pro = (p) => p.premium_until && new Date(p.premium_until).getTime() + (p.renew ? 864e5 : 0) > now;
  const paying = profiles.filter((p) => pro(p) && p.stripe_subscription_id && p.renew).length;
  const proNow = profiles.filter(pro).length;

  // Sign-ups per day, last 30 days.
  const signups = {};
  for (let i = 29; i >= 0; i--) signups[day(now - i * 864e5)] = 0;
  for (const p of profiles) if (signups[day(p.created_at)] !== undefined) signups[day(p.created_at)]++;

  // Active in the last 7 days (progress saved).
  const active7 = states.filter((s) => now - new Date(s.updated_at).getTime() < 7 * 864e5).length;

  // Courses students picked.
  const courses = {};
  for (const s of states) for (const c of (s.data && s.data.enrolled) || []) courses[c] = (courses[c] || 0) + 1;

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
    const charges = await stripe.charges.list({ created: { gte: Math.floor((now - 30 * 864e5) / 1000) }, limit: 100 });
    const ok = charges.data.filter((c) => c.paid && c.status === "succeeded");
    const gross = ok.reduce((n, c) => n + c.amount, 0);
    const refunded = ok.reduce((n, c) => n + (c.amount_refunded || 0), 0);
    money = {
      live: !String(process.env.STRIPE_SECRET_KEY || "").startsWith("sk_test"),
      activeSubs: subs.data.length,
      mrr: subs.data.reduce((n, s) => n + (s.items.data[0]?.price?.unit_amount || 0), 0) / 100,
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
    paying,
    referrals,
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
