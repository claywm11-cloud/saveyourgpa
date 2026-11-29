import { json } from "./_lib/common.js";

// Public settings the browser needs. The anon key is meant to be public;
// the database rules in schema.sql are what keep data safe.
export function GET() {
  return json({ supabaseUrl: process.env.SUPABASE_URL, supabaseAnonKey: process.env.SUPABASE_ANON_KEY });
}
