import Stripe from "stripe";
import { json, getUser, isPremium } from "./_lib/common.js";

// Starts a Stripe Checkout page for the monthly plan.
// Body: { trial: true } for the one free day (card required, then monthly unless cancelled).
export async function POST(req) {
  const me = await getUser(req);
  if (!me) return json({ error: "Sign in first." }, 401);
  const p = me.profile;
  if (isPremium(p) && p.renew && p.stripe_subscription_id) return json({ error: "You already have Pro." }, 400);

  const body = await req.json().catch(() => ({}));
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

  let customer = p.stripe_customer_id;
  // A customer saved while Stripe was in test mode doesn't exist in live mode: start fresh.
  if (customer) {
    try {
      const c = await stripe.customers.retrieve(customer);
      if (c.deleted) customer = null;
    } catch (e) {
      customer = null;
    }
  }
  if (!customer) {
    const c = await stripe.customers.create({ email: p.email, name: p.name || undefined, metadata: { user_id: p.id } });
    customer = c.id;
    await me.db.from("profiles").update({ stripe_customer_id: customer }).eq("id", p.id);
  }

  // One free day per account, checked against Stripe itself as well as our own record,
  // so a delayed or missed webhook can't hand out a second trial.
  const subs = await stripe.subscriptions.list({ customer, status: "all", limit: 100 });
  const hadTrial = subs.data.some((x) => x.trial_start);
  if (hadTrial && !p.card_trial_used) {
    await me.db.from("profiles").update({ card_trial_used: true, trial_used: true }).eq("id", p.id);
  }
  // On the free day and wants to pay now: end the trial early and charge the card
  // they already gave, instead of starting a second subscription.
  const trialing = subs.data.find((x) => x.status === "trialing");
  if (trialing && !body.buyNow) {
    return json({ error: "You're on your free Pro day. Tap Buy Pro at the top to start your monthly plan now." }, 400);
  }
  if (body.buyNow) {
    if (!trialing) return json({ error: "You're not on a free Pro day right now." }, 400);
    try {
      await stripe.subscriptions.update(trialing.id, {
        trial_end: "now",
        cancel_at_period_end: false,
        proration_behavior: "none",
        payment_behavior: "error_if_incomplete",
      });
    } catch (e) {
      return json({ error: "Your card didn't go through. Update it under Manage, then try again." }, 402);
    }
    return json({ ok: true, upgraded: true });
  }

  // Never start a second subscription while one is still running.
  if (subs.data.some((x) => ["active", "trialing", "past_due"].includes(x.status) && !x.cancel_at_period_end)) {
    return json({ error: "You already have Pro." }, 400);
  }
  const trialUsed = hadTrial || p.card_trial_used || p.trial_used;
  // Asked for the free day but already had it: say so instead of charging them by surprise.
  if (body.trial && trialUsed) {
    return json({ error: "You've already used your free Pro day. You can still get Pro for $6.99 a month and cancel any time.", trialUsed: true }, 409);
  }
  const withTrial = !!body.trial && !trialUsed;

  // Close any checkout pages this student left open, so two tabs can't both start a free day.
  const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 20 });
  for (const s of open.data) await stripe.checkout.sessions.expire(s.id).catch(() => {});
  const site = process.env.SITE_URL;
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: p.id,
    line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
    subscription_data: { metadata: { user_id: p.id }, ...(withTrial ? { trial_period_days: 1 } : {}) },
    allow_promotion_codes: true,
    success_url: `${site}/?paid=1#plans`,
    cancel_url: `${site}/#plans`,
  });
  return json({ url: session.url });
}
