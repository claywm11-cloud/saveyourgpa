import { json, getUser, publicProfile, isPremium } from "./_lib/common.js";

const TRIAL_HOURS = 1;

// The free 1-hour Premium trial, once per student.
export async function POST(req) {
  const me = await getUser(req);
  if (!me) return json({ error: "Sign in first." }, 401);
  const p = me.profile;
  if (p.trial_used) return json({ error: "You already used your free trial." }, 400);
  if (isPremium(p)) return json({ error: "You already have Premium." }, 400);
  const until = new Date(Date.now() + TRIAL_HOURS * 3600e3).toISOString();
  const { data, error } = await me.db
    .from("profiles")
    .update({ trial_used: true, premium_until: until, plan_src: `${TRIAL_HOURS}-hour free trial`, renew: false })
    .eq("id", p.id)
    .eq("trial_used", false)
    .select()
    .single();
  if (error || !data) return json({ error: "Could not start the trial." }, 400);
  return json({ profile: publicProfile(data) });
}
