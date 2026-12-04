import { createClient } from "@supabase/supabase-js";

export const admin = () =>
  createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// Reads the logged-in student from the "Authorization: Bearer <token>" header.
export async function getUser(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const db = admin();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) return null;
  const { data: profile } = await db.from("profiles").select("*").eq("id", data.user.id).single();
  return { user: data.user, profile: profile || null, db };
}

// One day of grace when renewal is on, so a slightly late Stripe renewal doesn't lock anyone out.
export const isPremium = (p) =>
  !!(p && p.premium_until && new Date(p.premium_until).getTime() + (p.renew ? 864e5 : 0) > Date.now());

// Toronto date, so "today" resets at midnight for Laurier students.
export const torontoDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });

// Accounts that can see the Admin page and the content editor.
const ADMINS = (process.env.ADMIN_EMAILS || "meis3042@mylaurier.ca,nixo4042@mylaurier.ca")
  .toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
export const isAdmin = (p) => !!(p && ADMINS.includes(String(p.email).toLowerCase()));

export const publicProfile = (p) =>
  p && {
    name: p.name,
    email: p.email,
    premium_until: p.premium_until,
    plan_src: p.plan_src,
    renew: p.renew,
    trial_used: p.trial_used,
    card_trial_used: p.card_trial_used,
    has_billing: !!p.stripe_customer_id,
    is_admin: isAdmin(p),
  };
