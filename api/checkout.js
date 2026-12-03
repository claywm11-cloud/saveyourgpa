import Stripe from "stripe";
import { json, getUser, isPremium } from "./_lib/common.js";

// Starts a Stripe Checkout page for the monthly plan.
// Body: { trial: true } for the 7-days-free-with-a-card option.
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

  // One free day per person: card goes in now, then it becomes monthly unless they cancel.
  const withTrial = !!body.trial && !p.card_trial_used && !p.trial_used;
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
