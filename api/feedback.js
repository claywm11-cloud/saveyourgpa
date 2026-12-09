import { json, admin, getUser } from "./_lib/common.js";

// Help and feedback from students. Works whether or not they're logged in, because
// students who can't get in (no email, forgot password) need help the most.
// Messages are saved to the feedback table and shown on the owner's Admin page.

const KINDS = ["feedback", "problem", "account", "billing", "content"];
const PER_HOUR = 5;

export async function POST(req) {
  const body = await req.json().catch(() => ({}));
  // Hidden field that people never fill in. Bots do: pretend it worked.
  if (body.website) return json({ ok: true });

  const me = await getUser(req);
  const email = String(me?.user?.email || body.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    return json({ error: "Add an email so we can get back to you." }, 400);
  }
  const kind = KINDS.includes(body.kind) ? body.kind : "feedback";
  const message = String(body.message || "").trim().slice(0, 2000);
  if (message.length < 5) return json({ error: "Tell us a bit more, so we can help." }, 400);
  const course = String(body.course || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 10);
  const page = String(body.page || "").replace(/[^a-z-]/g, "").slice(0, 20);

  const db = admin();
  const since = new Date(Date.now() - 3600e3).toISOString();
  const { count = 0 } = await db.from("feedback").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", since);
  if (count >= PER_HOUR) return json({ error: "Thanks, we've got your messages. Give us a bit to reply." }, 429);

  const { error } = await db.from("feedback").insert({
    user_id: me?.user?.id || null,
    email,
    name: String(me?.profile?.name || body.name || "").slice(0, 60),
    kind,
    course,
    page,
    message,
  });
  if (error) return json({ error: "Couldn't send that. Try again in a minute." }, 500);
  return json({ ok: true });
}
