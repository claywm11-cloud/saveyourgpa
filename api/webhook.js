import Stripe from "stripe";
import { admin } from "./_lib/common.js";

// Stripe calls this when someone pays, renews, cancels or a payment fails.
// It is the only thing that turns Pro on or off for paying students.
export async function POST(req) {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const raw = await req.text();
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    return new Response("Bad signature", { status: 400 });
  }

  const db = admin();
  const sync = async (subId) => {
    let sub = await stripe.subscriptions.retrieve(subId);
    // Cancelling during the free day ends it on the spot: no charge, and Pro turns off right away.
    // Paid months still run to the end of the month (cancel_at_period_end).
    if (sub.status === "trialing" && (sub.cancel_at_period_end || sub.cancel_at)) {
      sub = await stripe.subscriptions.cancel(sub.id);
    }
    const item = sub.items?.data?.[0];
    const end = sub.current_period_end || item?.current_period_end;
    const live = ["active", "trialing", "past_due"].includes(sub.status);
    const update = {
      stripe_subscription_id: sub.id,
      renew: live && !sub.cancel_at_period_end,
      plan_src: sub.status === "trialing" ? "1-day free trial" : "Monthly Pro",
    };
    // Paid up to the end of the current month. A day of grace for renewals is added in isPremium.
    if (live && end) update.premium_until = new Date(end * 1000).toISOString();
    if (sub.status === "canceled" || sub.status === "unpaid") update.premium_until = new Date().toISOString();
    if (sub.status === "trialing") { update.card_trial_used = true; update.trial_used = true; }

    const userId = sub.metadata?.user_id;
    const q = db.from("profiles").update(update);
    await (userId ? q.eq("id", userId) : q.eq("stripe_customer_id", sub.customer));
  };

  const o = event.data.object;
  switch (event.type) {
    case "checkout.session.completed":
      if (o.subscription) await sync(o.subscription);
      break;
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await sync(o.id);
      break;
    case "invoice.paid":
    case "invoice.payment_failed": {
      const subId = o.subscription || o.parent?.subscription_details?.subscription;
      if (subId) await sync(subId);
      break;
    }
  }
  return new Response("ok");
}
