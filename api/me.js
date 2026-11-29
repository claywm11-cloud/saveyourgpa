import { json, getUser, publicProfile } from "./_lib/common.js";

export async function GET(req) {
  const me = await getUser(req);
  if (!me) return json({ error: "Sign in first." }, 401);
  return json({ profile: publicProfile(me.profile) });
}
