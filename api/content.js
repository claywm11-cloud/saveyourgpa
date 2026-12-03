import { json, getUser, isPremium } from "./_lib/common.js";
import { contentFor } from "./_lib/content.js";

// Course content for the logged-in student: everything for Pro, the free parts otherwise.
export async function GET(req) {
  const me = await getUser(req).catch(() => null);
  const pro = isPremium(me?.profile);
  return json({ pro, courses: contentFor(pro) });
}
