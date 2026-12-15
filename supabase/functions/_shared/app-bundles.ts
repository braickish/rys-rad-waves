// The iOS app's over-the-air bundles (app/README.md): zips of the game in the public Storage bucket app-bundles, and
// ios/latest.json listing the newest first: { bundles: [{ version, url, checksum, minApp, sha, at }] }.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';

export const BUCKET = 'app-bundles', LIST = 'ios/latest.json', KEEP = 20;
export type Bundle = { version: string; url: string; checksum: string; minApp: string; sha: string; at: string };

export const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

export async function readList(db = admin()): Promise<Bundle[]> {
  const { data, error } = await db.storage.from(BUCKET).download(LIST);
  if (error || !data) return [];
  return (JSON.parse(await data.text()).bundles ?? []) as Bundle[];
}

// Dotted versions compared number by number ("1.10" > "1.9"; missing parts are 0).
export function compareVersions(a: string, b: string) {
  const x = String(a || '0').split('.').map((n) => parseInt(n) || 0), y = String(b || '0').split('.').map((n) => parseInt(n) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

export const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
