import { json, getUser } from "./_lib/common.js";

const REF_MINUTES = 30; // Pro time per friend who signs up with your link

// Your referral code and the friends who joined with it.
export async function GET(req) {
  const me = await getUser(req);
  if (!me) return json({ error: "Sign in first." }, 401);
  const { data: rows } = await me.db
    .from("referrals")
    .select("referee, minutes, created_at")
    .eq("referrer", me.user.id)
    .order("created_at", { ascending: false });
  const ids = (rows || []).map((r) => r.referee);
  let names = {};
  if (ids.length) {
    const { data: ps } = await me.db.from("profiles").select("id, name").in("id", ids);
    for (const p of ps || []) names[p.id] = (p.name || "A friend").split(" ")[0];
  }
  const friends = (rows || []).map((r) => ({ name: names[r.referee] || "A friend", minutes: r.minutes, date: r.created_at }));
  return json({
    code: me.profile.ref_code,
    minutesEach: REF_MINUTES,
    totalMinutes: friends.reduce((n, f) => n + f.minutes, 0),
    friends,
  });
}

// A new student who arrived through a friend's link: credit the friend.
export async function POST(req) {
  const me = await getUser(req);
  if (!me) return json({ error: "Sign in first." }, 401);
  const { code } = await req.json().catch(() => ({}));
  if (!code || !/^[a-z0-9]{4,16}$/i.test(code)) return json({ result: "bad_code" });
  const { data, error } = await me.db.rpc("claim_referral", { p_referee: me.user.id, p_code: code, p_minutes: REF_MINUTES });
  if (error) return json({ error: "Try again later." }, 500);
  return json({ result: data });
}
