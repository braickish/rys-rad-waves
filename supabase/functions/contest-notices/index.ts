// POST /functions/v1/contest-notices  (plans/2026-11-27-open-contests.md step 6)
// The Open contests tick asks this (pg_net) when reminder emails are waiting. It claims them (take_notices, as the
// service role) and sends each: round 1 open, your heat closing soon, your heat's results. Anyone may ask: it only
// sends what the database has queued, once each. A failed send goes back in the queue (notice_failed, up to 3 tries).
//
// Each goes by email, by push to the iOS app (2026-12-18, _shared/apns.ts), or both, as take_notices says (`email`, `push`). Two
// kinds are push only: call_in (the host of a live contest calls everyone into the lobby) and invite (invited by username).
// A phone Apple says is gone is forgotten (push_tokens).
//
// Env: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (given), RESEND_API_KEY or MAILPIT_URL (_shared/mail.ts), GAME_URL, and
// APNS_KEY, APNS_KEY_ID (_shared/apns.ts).
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { buildEmail } from '../send-email/emails.js';
import { sendMail } from '../_shared/mail.ts';
import { sendPush, type Push } from '../_shared/apns.ts';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const GAME = (Deno.env.get('GAME_URL') || 'https://rysradwaves.com/').replace(/\/?$/, '/');
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const SPOTS: Record<string, string> = { point: 'Raglan', raglanPlus: 'Raglan+', reef: 'Pipe', queens: 'Queens', trestles: 'Trestles', dynamic: 'Dynamic', haleiwa: 'Haleiwa', tunas: 'Tunas', hazards: 'Hazards' };
const when = (t: string) => new Date(t).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short' });
const ordinal = (n: number) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');

type Notice = {
  id: string; kind: string; email: string | null; push: string[] | null; host: string | null; handle: string | null;
  contest: { code: string; name: string; state: string; condensed?: boolean; rounds?: number; spot: string; end_minutes: number | null; end_waves: number | null };
  heat: { id: string; round: number; number: number; window_ends_at: string; final: boolean } | null;
  me: { place: number | null; total: number | null; advanced: boolean | null; surfed: boolean } | null;
  winner: string | null; next: { round: number; window_ends_at: string } | null;
};

export function noticeEmail(n: Notice) {
  const c = n.contest, link = `${GAME}index.html?contest=${encodeURIComponent(c.code)}`;
  const heat = c.end_minutes ? `${Number(c.end_minutes)} minute` : `${c.end_waves} wave`;
  const h = n.heat!, which = h.final ? 'the final' : `round ${h.round}`;
  return buildEmail({
    kind: `contest_${n.kind}`, email: n.email, contest: c.name, spot: SPOTS[c.spot] || c.spot, heat, which, link, condensed: !!c.condensed, rounds: c.rounds || 1,
    closes: when(h.window_ends_at), recap: `${GAME}index.html?recap=${encodeURIComponent(c.code)}&heat=${h.id}`,
    place: n.me?.place ? ordinal(n.me.place) : null, total: n.me?.total != null ? Number(n.me.total).toFixed(2) : null,
    surfed: !!n.me?.surfed, advanced: n.me?.advanced ?? null, winner: n.winner, final: h.final,
    next: n.next ? { round: n.next.round, closes: when(n.next.window_ends_at) } : null,
  });
}

// (how long until: "3 hours", "40 minutes")
const until = (t: string) => {
  const m = Math.max(1, Math.round((Date.parse(t) - Date.now()) / 60e3));
  return m >= 120 ? `${Math.round(m / 60)} hours` : m >= 60 ? 'an hour' : `${m} minute${m === 1 ? '' : 's'}`;
};
// What the push says: short, and a tap opens the contest (or its results)
export function noticePush(n: Notice): Push {
  const c = n.contest, lobby = `${GAME}index.html?contest=${encodeURIComponent(c.code)}`, spot = SPOTS[c.spot] || c.spot;
  const which = n.heat?.final ? 'the final' : `round ${n.heat?.round}`, host = n.host || 'The host';
  switch (n.kind) {
    case 'round_open': return { title: `${c.name} is on`, body: c.condensed ? `Surf your heats at ${spot} in the next ${until(n.heat!.window_ends_at)}.` : `Round 1 at ${spot} is open: surf your heat in the next ${until(n.heat!.window_ends_at)}.`, url: lobby, collapse: `${c.code}-open` };
    case 'closing_soon': return { title: `${c.name}: your heat closes soon`, body: `${which[0].toUpperCase() + which.slice(1)} closes in ${until(n.heat!.window_ends_at)} and you haven't surfed it yet.`, url: lobby };
    case 'results': {
      const me = n.me, total = me?.total != null ? ` with ${Number(me.total).toFixed(2)}` : '';
      const body = !me?.surfed ? `${which[0].toUpperCase() + which.slice(1)} is over${n.winner ? `: ${n.winner} won it` : ''}.`
        : n.heat?.final && me.place === 1 ? `You won${total}! 🏆` : me.place ? `You came ${ordinal(me.place)}${total}${me.advanced ? `: through to round ${n.next?.round ?? n.heat!.round + 1}` : n.heat?.final ? '' : ': out this time'}.` : 'The results are in.';
      return { title: `${c.name}: ${n.heat?.final ? 'the final' : `round ${n.heat?.round}`} results`, body, url: lobby };
    }
    case 'call_in': return { title: `${host} is starting ${c.name}`, body: `Come to the lobby to drop in together at ${spot}.`, url: lobby, collapse: `${c.code}-call` };
    case 'invite': return { title: `${host} invited you to ${c.name}`, body: `A contest at ${spot}. Tap to have a look and join.`, url: lobby };
    default: return { title: c.name, body: 'Something happened in your contest.', url: lobby };
  }
}

if (import.meta.main) Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return answer(405, { error: 'POST only' });
  let sent = 0, failed = 0;
  for (let round = 0; round < 5; round++) { // (20 a batch, a few batches a call)
    const { data, error } = await db.rpc('take_notices', { n: 20 });
    if (error) { console.error('take_notices', error); return answer(500, { error: 'take_failed' }); }
    const list = (data || []) as Notice[];
    if (!list.length) break;
    for (const n of list) {
      // (the email first: a notice that fails is tried again, and a push that went needn't be what holds it back)
      let mailed = false, pushed = 0, pushFail = false, err = '';
      if (n.email) { try { await sendMail(n.email, noticeEmail(n), `notice-${n.id}`); mailed = true; } catch (e) { err = String((e as Error)?.message || e); } }
      if (n.push?.length) {
        try {
          const r = await sendPush(n.push, noticePush(n));
          pushed = r.sent;
          if (r.dead.length) await db.from('push_tokens').delete().in('token', r.dead);
          if (r.failed.length) { console.warn('push', n.id, r.failed.join(', ')); pushFail = !r.sent; }
        } catch (e) { console.error('push', n.id, e); pushFail = true; }
      }
      if (mailed || pushed || (!n.email && !pushFail)) sent++; // (push only, and no phone left to take it: nothing more to try)
      else { failed++; console.error('contest-notices', n.id, err); await db.rpc('notice_failed', { notice_id: n.id, err: err || 'push_failed' }); }
    }
  }
  return answer(200, { sent, failed });
});
