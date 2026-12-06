import { json, admin } from "./_lib/common.js";

// Makes sure every student who asked for an email gets one, without wasting the daily
// email limit.
//
// 1. When the site can't send a sign-up or reset email (for example the daily email
//    limit is used up), the page saves the request here instead of showing an error.
// 2. Every hour Supabase calls this with the secret key. It:
//    - sends each saved request once, as soon as the email service accepts it, and
//    - sends ONE follow-up to a student who signed up but didn't confirm within 2 hours.
//    Every student is emailed this way at most once. Nobody gets a second follow-up.

const DOMAIN = "@mylaurier.ca";
const PER_RUN = 15;
const MAX_TRIES = 3;
const GAP_MIN = 90;
const FOLLOW_UP_MIN = 120; // wait this long after the first email before the one follow-up
const WINDOW_DAYS = 3;

const site = () => process.env.SITE_URL || "https://www.saveyourgpa.ca";
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

async function send(kind, email, name) {
  const base = process.env.SUPABASE_URL + "/auth/v1/";
  const redirect = "?redirect_to=" + encodeURIComponent(site() + "/");
  const body =
    kind === "recovery"
      ? { email }
      : { email, create_user: true, data: name ? { name } : undefined };
  const r = await fetch(base + (kind === "recovery" ? "recover" : "otp") + redirect, {
    method: "POST",
    headers: { apikey: process.env.SUPABASE_ANON_KEY, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return r.status;
}

export async function POST(req) {
  const db = admin();
  const body = await req.json().catch(() => ({}));

  // From the page: save a request whose email couldn't be sent.
  if (body.queue) {
    const email = String(body.queue.email || "").trim().toLowerCase();
    const kind = body.queue.kind === "recovery" ? "recovery" : "signup";
    const name = String(body.queue.name || "").slice(0, 60);
    if (!email.endsWith(DOMAIN) || email.length > 80) return json({ error: "Use your Laurier email." }, 400);
    const { data: row } = await db.from("email_queue").select("email").eq("email", email).maybeSingle();
    if (row) await db.from("email_queue").update({ kind, name: name || undefined, done: false }).eq("email", email);
    else await db.from("email_queue").insert({ email, kind, name });
    return json({ ok: true });
  }

  // From the hourly job: check the secret key kept in the database.
  const { data: key } = await db.from("app_settings").select("value").eq("key", "retry_key").maybeSingle();
  if (!key || req.headers.get("x-retry-key") !== key.value) return json({ error: "Not allowed." }, 403);

  // Add students who signed up recently but never confirmed.
  const users = [];
  for (let page = 1; page < 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) break;
    users.push(...data.users);
    if (data.users.length < 1000) break;
  }
  const byEmail = new Map(users.map((u) => [String(u.email).toLowerCase(), u]));
  const since = ago(WINDOW_DAYS * 1440);

  // One follow-up for students who didn't confirm their first email within 2 hours.
  // Anyone already in the list (followed up before, or saved after a failed send) is skipped.
  for (const u of users) {
    if (u.email_confirmed_at) continue;
    const created = new Date(u.created_at).getTime();
    const firstEmail = new Date(u.confirmation_sent_at || u.created_at).getTime();
    if (created < Date.now() - WINDOW_DAYS * 864e5 || firstEmail > Date.now() - FOLLOW_UP_MIN * 60000) continue;
    await db.from("email_queue").upsert(
      { email: String(u.email).toLowerCase(), kind: "signup", name: u.user_metadata?.name || "" },
      { onConflict: "email", ignoreDuplicates: true }
    );
  }

  const { data: rows = [] } = await db
    .from("email_queue")
    .select("*")
    .eq("done", false)
    .lt("tries", MAX_TRIES)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(200);

  const out = { sent: [], skipped: 0, stopped: null };
  for (const q of rows) {
    if (out.sent.length >= PER_RUN) break;
    const u = byEmail.get(q.email);
    // Already confirmed (sign-up), or nothing left to do: close it.
    if (q.kind === "signup" && u?.email_confirmed_at) {
      await db.from("email_queue").update({ done: true }).eq("email", q.email);
      continue;
    }
    // Too soon since the last email this student got.
    const lastEmail = Math.max(0, ...[q.last_try, u?.confirmation_sent_at, u?.recovery_sent_at].filter(Boolean).map((d) => new Date(d).getTime()));
    if (lastEmail > Date.now() - GAP_MIN * 60000) { out.skipped++; continue; }

    const status = await send(q.kind, q.email, q.name);
    if (status === 200) {
      await db.from("email_queue")
        .update({ tries: q.tries + 1, last_try: new Date().toISOString(), done: true })
        .eq("email", q.email);
      out.sent.push(q.email);
    } else {
      // Email limit reached or the service is down: try again next hour.
      out.stopped = status;
      break;
    }
  }
  return json(out);
}
