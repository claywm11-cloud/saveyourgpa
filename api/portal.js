import Stripe from "stripe";
import { json, getUser } from "./_lib/common.js";

// Stripe's own page where students cancel, turn renewal back on, or change their card.
export async function POST(req) {
  const me = await getUser(req);
  if (!me) return json({ error: "Sign in first." }, 401);
  if (!me.profile.stripe_customer_id) return json({ error: "No subscription yet." }, 400);
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  try {
    await stripe.customers.retrieve(me.profile.stripe_customer_id);
  } catch (e) {
    return json({ error: "No subscription yet." }, 400);
  }
  const s = await stripe.billingPortal.sessions.create({
    customer: me.profile.stripe_customer_id,
    return_url: `${process.env.SITE_URL}/#plans`,
  });
  return json({ url: s.url });
}
