import { json } from "./_lib/common.js";

// The no-card trial has been retired: the free day now starts through Stripe Checkout
// with a card, and becomes monthly unless the student cancels (see checkout.js).
export function POST() {
  return json({ error: "Start your free day from the Try Pro page." }, 410);
}
