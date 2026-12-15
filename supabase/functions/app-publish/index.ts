// POST /functions/v1/app-publish: a new over-the-air bundle for the iOS app, from the GitHub Action
// (.github/workflows/app-bundle.yml) on each push to main that changes the game. Body: the zip. Headers:
// authorization (Bearer: the run's GitHub OIDC token, so no shared secret: only a run of braickish/rys-rad-waves on
// main, for that same commit, can publish), x-bundle-version, x-bundle-sha, x-min-app (app/bundle.json: the oldest App
// Store build of the app this bundle runs on).
// The zip goes to Storage, then to the front of ios/latest.json; past the newest KEEP, older zips are deleted.
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.3.1';
import { admin, BUCKET, json, KEEP, LIST, readList } from '../_shared/app-bundles.ts';

const GITHUB = 'https://token.actions.githubusercontent.com', REPO = 'braickish/rys-rad-waves', AUDIENCE = 'rys-rad-waves-app-publish';
const keys = createRemoteJWKSet(new URL(`${GITHUB}/.well-known/jwks`));

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  let run;
  try {
    run = (await jwtVerify((req.headers.get('authorization') ?? '').replace(/^Bearer /, ''), keys, { issuer: GITHUB, audience: AUDIENCE })).payload;
  } catch { return json(403, { error: 'not a GitHub Actions run' }); }
  if (run.repository !== REPO || run.ref !== 'refs/heads/main' || run.event_name === 'pull_request') return json(403, { error: 'not main of ' + REPO });
  const version = req.headers.get('x-bundle-version') ?? '', sha = req.headers.get('x-bundle-sha') ?? '', minApp = req.headers.get('x-min-app') ?? '';
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[0-9a-f]{40}$/.test(sha) || !/^\d+(\.\d+)*$/.test(minApp)) return json(400, { error: 'headers' });
  if (run.sha !== sha) return json(403, { error: 'sha' });
  const zip = await req.arrayBuffer();
  if (zip.byteLength < 1000) return json(400, { error: 'empty zip' });

  const db = admin();
  await db.storage.createBucket(BUCKET, { public: true }).catch(() => {}); // (already there after the first time)
  const path = `ios/${version}.zip`;
  const up = await db.storage.from(BUCKET).upload(path, zip, { contentType: 'application/zip', upsert: true, cacheControl: '31536000' });
  if (up.error) return json(500, { error: up.error.message });
  const checksum = hex(await crypto.subtle.digest('SHA-256', zip));
  const url = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;

  const old = (await readList(db)).filter((b) => b.version !== version);
  const bundles = [{ version, url, checksum, minApp, sha, at: new Date().toISOString() }, ...old];
  const gone = bundles.splice(KEEP);
  const saved = await db.storage.from(BUCKET).upload(LIST, JSON.stringify({ bundles }, null, 1), { contentType: 'application/json', upsert: true, cacheControl: '0' });
  if (saved.error) return json(500, { error: saved.error.message });
  if (gone.length) await db.storage.from(BUCKET).remove(gone.map((b) => `ios/${b.version}.zip`));
  return json(200, { version, checksum, bytes: zip.byteLength, kept: bundles.length });
});
