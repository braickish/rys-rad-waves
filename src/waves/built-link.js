// A built wave in a link (plans/2026-11-30-builder-wave-detail.md step 1). The payload's profile is a point every 4 m (v2),
// 2.5x as many as v1's every 10 m, with more to each, so the link packs it: the profile as one array per field (the points are
// evenly spaced, so no `s` per point and no key names), then gzipped, as `#built=z<base64url>`. Measured on a 700 m line: the
// v1 link 5.5 K characters; v2 unpacked ~35 K, packed and gzipped ~4 K.
// Older links (`#built=<base64 JSON>`, always starting "ey": "{") decode as before. No game imports: boot.js unpacks a
// link before the game loads (gzip is async) and hands it to built.js readBuilt.

// The profile as columns, if its points are evenly spaced from 0 (else as it is).
export function packBuilt(data) {
  const P = data?.profile;
  if (!Array.isArray(P) || P.length < 2) return data;
  const ds = P[1].s - P[0].s;
  if (!(ds > 0) || P.some((p, i) => Math.abs(p.s - i * ds) > 1e-6)) return data;
  const keys = [...new Set(P.flatMap((p) => Object.keys(p)))].filter((k) => k !== 's');
  if (keys.some((k) => P.some((p) => p[k] != null && typeof p[k] !== 'number'))) return data;
  const cols = Object.fromEntries(keys.map((k) => [k, P.map((p) => p[k] ?? 0)]));
  const { profile, ...rest } = data;
  return { ...rest, packed: { ds, n: P.length, cols } };
}
// Back to a profile of points. `e` (a section's lead) is left off where it is 0, as the builder sends it.
export function unpackBuilt(data) {
  if (!data?.packed) return data;
  const { packed: { ds, n, cols }, ...rest } = data;
  const profile = Array.from({ length: n }, (_, i) => {
    const p = { s: +(i * ds).toFixed(6) };
    for (const k in cols) { const v = cols[k][i]; if (!(k === 'e' && !v)) p[k] = v; }
    return p;
  });
  return { ...rest, profile };
}

const b64url = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64url = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

// The link's text (what follows `#built=`).
export async function encodeLink(data) {
  if (typeof CompressionStream === 'undefined') return encodeV1(data);
  const gz = await through(new TextEncoder().encode(JSON.stringify(packBuilt(data))), new CompressionStream('gzip'));
  return 'z' + b64url(gz);
}
// The older form (base64 JSON, URI-encoded): readable by any version of the game.
export const encodeV1 = (data) => encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(data)))));
// From the link's text to the payload (null if it isn't one).
export async function decodeLink(text) {
  try {
    const t = decodeURIComponent(text);
    if (t[0] === 'z') return unpackBuilt(JSON.parse(new TextDecoder().decode(await through(fromB64url(t.slice(1)), new DecompressionStream('gzip')))));
    return unpackBuilt(JSON.parse(decodeURIComponent(escape(atob(t)))));
  } catch { return null; }
}
