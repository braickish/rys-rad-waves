// POST /functions/v1/report  { kind: 'surfer'|'break'|'contest', target_user?, break_id?, contest_id?, reason, note? }
// Report and Block (supabase/migrations/20261217000000_report_block.sql; App Store Guideline 1.2): the player's game calls
// this to report a surfer, a break or a contest. As the player (their own sign-in, a guest's too) public.report checks
// it and saves it; then it's emailed to us (REPORTS_TO) with what was reported and links to it, to act on within a day
// (app/README.md "Reports"). A failed email keeps the report (emailed_at stays empty: the README's query finds it).
//
// Env: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (given), RESEND_API_KEY or MAILPIT_URL
// (_shared/mail.ts), GAME_URL (https://rysradwaves.com/ by default), REPORTS_TO (howdy@rysradwaves.com by default).
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { sendMail } from '../_shared/mail.ts';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const GAME = (Deno.env.get('GAME_URL') || 'https://rysradwaves.com/').replace(/\/?$/, '/');
const TO = Deno.env.get('REPORTS_TO') || 'howdy@rysradwaves.com';
const REASONS: Record<string, string> = { name: 'An offensive name', harassment: 'Harassment or abuse', cheating: 'Cheating', other: 'Something else' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return answer(405, { error: 'POST only' });
  const as = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false }, global: { headers: { authorization: req.headers.get('authorization') ?? '' } },
  });
  const b = await req.json().catch(() => ({}));
  const { data: id, error } = await as.rpc('report', {
    kind: b.kind, target_user: b.target_user || null, break_id: b.break_id || null, contest_id: b.contest_id || null,
    reason: b.reason || 'other', note: typeof b.note === 'string' ? b.note.slice(0, 500) : null,
  });
  if (error) return answer(error.code === '42501' ? 403 : 400, { error: error.hint || error.message });

  // the email: what was reported, by whom, with links
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  try {
    const { data: r } = await db.from('reports').select('*').eq('id', id).single();
    const who = async (uid: string | null) => {
      if (!uid) return { line: 'nobody (gone)', link: '' };
      const { data: p } = await db.from('profiles').select('handle, display_name, city').eq('id', uid).maybeSingle();
      if (p) return { line: `@${p.handle}${p.display_name ? ` (“${p.display_name}”)` : ''}${p.city ? `, ${p.city}` : ''} · ${uid}`, link: `${GAME}profile.html?u=${encodeURIComponent(p.handle)}` };
      return { line: `a guest (no profile) · ${uid}`, link: '' };
    };
    const [by, target] = await Promise.all([who(r.reporter), who(r.target_user)]);
    const rows: [string, string, string?][] = [['Reason', REASONS[r.reason] || r.reason], ['Note', r.note || '(none)'], ['Reported', target.line, target.link], ['By', by.line, by.link]];
    let what = 'a surfer';
    if (r.break_id) {
      const { data: k } = await db.from('breaks').select('name, visibility').eq('id', r.break_id).maybeSingle();
      what = `the break “${k?.name ?? '?'}”`;
      rows.splice(2, 0, ['Break', `${k?.name ?? '?'} (${k?.visibility ?? 'gone'}) · ${r.break_id}`, `${GAME}index.html?break=${r.break_id}`]);
    }
    if (r.contest_id) {
      const { data: k } = await db.from('contests').select('name, code').eq('id', r.contest_id).maybeSingle();
      what = `the contest “${k?.name ?? '?'}”`;
      rows.splice(2, 0, ['Contest', `${k?.name ?? '?'} · ${k?.code ?? ''} · ${r.contest_id}`, k ? `${GAME}contest.html?c=${encodeURIComponent(k.code)}` : '']);
    }
    const subject = `Report: ${what} (${(REASONS[r.reason] || r.reason).toLowerCase()})`;
    const text = [`Someone reported ${what} in Ry's Rad Waves. Act on it within a day (app/README.md "Reports").`, '',
      ...rows.map(([k, v, l]) => `${k}: ${v}${l ? `\n  ${l}` : ''}`), '', `Report ${r.id}`].join('\n');
    const html = `<p>Someone reported ${esc(what)} in Ry's Rad Waves. Act on it within a day (app/README.md “Reports”).</p><table>`
      + rows.map(([k, v, l]) => `<tr><td style="padding:4px 12px 4px 0;vertical-align:top"><b>${esc(k)}</b></td><td style="padding:4px 0">${esc(v)}${l ? `<br><a href="${esc(l)}">${esc(l)}</a>` : ''}</td></tr>`).join('')
      + `</table><p style="color:#888">Report ${esc(r.id)}</p>`;
    await sendMail(TO, { subject, html, text }, `report-${r.id}`);
    await db.from('reports').update({ emailed_at: new Date().toISOString() }).eq('id', r.id);
    return answer(200, { id, emailed: true });
  } catch (e) {
    console.error('report email', e);
    return answer(200, { id, emailed: false }); // (it's saved: the README's query finds the ones not emailed)
  }
});
