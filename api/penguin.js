import { json, getUser, isPremium, torontoDay } from "./_lib/common.js";
import { findSa, gradePrompt } from "./_lib/content.js";

// Daily limits per student. Free numbers match the site; Premium caps stop one
// account from running up the bill.
const LIMITS = {
  free: { chat: 1, grade: 5, upload: 1, draft: 2 },
  premium: { chat: 150, grade: 150, upload: 30, draft: 20 },
};
const MAX_TOKENS = { chat: 700, grade: 1200, upload: 2000, draft: 4000 };
const MAX_CHARS = 60000;

export async function POST(req) {
  const me = await getUser(req);
  if (!me) return json({ error: "Sign in first." }, 401);

  const body = await req.json().catch(() => ({}));
  const { kind } = body;
  let { input } = body;
  // Marking a built-in short answer: build the prompt here from the real rubric
  // and model answer, which free students' browsers don't have.
  if (kind === "grade" && body.ref) {
    const item = findSa(body.ref.course, body.ref.id);
    if (item) input = gradePrompt(item, String(body.answer || "").slice(0, 8000));
  }
  if (!LIMITS.free[kind]) return json({ error: "Unknown request." }, 400);

  let messages;
  if (kind === "chat") {
    if (!Array.isArray(input) || !input.length) return json({ error: "Empty question." }, 400);
    messages = input.slice(-12).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") }));
    if (messages[0].role !== "user") messages.shift();
  } else {
    if (typeof input !== "string" || !input.trim()) return json({ error: "Empty request." }, 400);
    messages = [{ role: "user", content: input }];
  }
  const size = messages.reduce((n, m) => n + m.content.length, 0);
  if (size > MAX_CHARS) return json({ error: "That is too long. Paste a shorter piece." }, 413);

  const tier = isPremium(me.profile) ? "premium" : "free";
  const used = await me.db.rpc("bump_ai_usage", { p_user: me.user.id, p_kind: kind, p_day: torontoDay() });
  if (used.error) return json({ error: "Try again in a minute." }, 500);
  if (used.data > LIMITS[tier][kind]) return json({ error: "limit", tier }, 429);

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.PENGUIN_MODEL || "claude-haiku-5-5",
      max_tokens: MAX_TOKENS[kind],
      system:
        "You are Professor Penguin, a friendly study helper for Wilfrid Laurier University students on SaveYourGPA. " +
        "Stay on school topics. Never write a student's graded assignment for them to hand in; teach instead.",
      messages,
    }),
  });
  if (!r.ok) {
    // Give the use back if the AI call itself failed.
    await me.db.from("ai_usage").update({ n: used.data - 1 }).match({ user_id: me.user.id, day: torontoDay(), kind });
    return json({ error: "Professor Penguin is busy. Try again in a minute." }, 502);
  }
  const out = await r.json();
  const text = (out.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  return json({ text });
}
