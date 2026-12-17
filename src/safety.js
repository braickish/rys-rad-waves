// Report and Block (App Store Guideline 1.2; the user, 2026-12-17; supabase/migrations/20261217000000_report_block.sql).
// - Block: a surfer you block disappears for you: their profile page says so (no breaks or results), their name in
//   contests reads "Blocked surfer" (contests.js), and they can't invite you. Unblock on their page or your account page.
// - Report: a surfer, a break or a contest, with a reason and a note; saved and emailed to us (the report Edge Function).
// Guests can report and block too (their guest sign-in, made on the spot).
import { initAccount, currentUser, onAccount } from './account.js';

export const BLOCKED_NAME = 'Blocked surfer';
const REASONS = [['name', 'An offensive name'], ['harassment', 'Harassment or abuse'], ['cheating', 'Cheating'], ['other', 'Something else']];

async function session() {
  const c = await initAccount();
  if (currentUser()) return c;
  const { error } = await c.auth.signInAnonymously();
  if (error) throw error;
  return c;
}

// Who you've blocked (user ids), read once per sign-in
let blocks = null, blocksFor = undefined;
onAccount((s) => { if (s?.user?.id !== blocksFor) blocks = null; });
export function myBlocks() {
  const uid = currentUser()?.id;
  if (!uid) return Promise.resolve(new Set());
  if (!blocks || blocksFor !== uid) {
    blocksFor = uid;
    blocks = initAccount().then(async (c) => {
      const { data, error } = await c.from('blocks').select('blocked');
      if (error) throw error;
      return new Set(data.map((r) => r.blocked));
    }).catch(() => { blocks = null; return new Set(); });
  }
  return blocks;
}
// ... and their handles (for "hosted by @...", which comes by handle)
let handles = null, handlesOf = null;
export async function blockedHandles() {
  const ids = await myBlocks();
  if (handles && handlesOf === ids && handles.n === ids.size) return handles.set;
  handlesOf = ids;
  const c = await initAccount();
  const { data } = ids.size ? await c.from('profiles').select('handle').in('id', [...ids]) : { data: [] };
  handles = { set: new Set((data || []).map((p) => p.handle)), n: ids.size };
  return handles.set;
}
export async function block(userId) {
  const c = await session();
  const { error } = await c.from('blocks').insert({ blocked: userId });
  if (error && error.code !== '23505') throw error; // (blocked already: fine)
  (await myBlocks()).add(userId);
}
export async function unblock(userId) {
  const c = await initAccount();
  const { error } = await c.from('blocks').delete().eq('blocked', userId);
  if (error) throw error;
  (await myBlocks()).delete(userId);
}
// The entrants in a contest you've blocked (their names are hidden)
export async function blockedEntrants(contestId) {
  if (!currentUser()) return new Set();
  const c = await initAccount();
  const { data } = await c.rpc('my_blocked_entrants', { contest_id: contestId });
  return new Set(data || []);
}

const WORDS = {
  too_many_reports: "That's a lot of reports for one day. Email howdy@rysradwaves.com instead.",
  your_own: "That's yours.", nothing_to_report: "It's gone already.", too_many_blocks: "That's as many surfers as you can block.",
};
const say = (code) => WORDS[code] || "Couldn't send it. Check your connection and try again.";

// what: { kind: 'surfer'|'break'|'contest', userId?, breakId?, contestId? }
export async function report(what, reason, note) {
  const c = await session();
  const { data, error } = await c.functions.invoke('report', { body: { kind: what.kind, target_user: what.userId, break_id: what.breakId, contest_id: what.contestId, reason, note } });
  if (error) { const b = await error.context?.json?.().catch(() => null); throw new Error(say(b?.error)); }
  return data;
}

// ---- the menus (plain DOM, styled here so they work on the pages and in the game's lobby) ----
const CSS = `
.sf-veil { position: fixed; inset: 0; z-index: 1000; background: rgba(5,15,22,.6); display: grid; place-items: center; padding: 16px; }
.sf-box { background: #0f2c41; color: #eaf6fa; border: 1px solid rgba(255,255,255,.14); border-radius: 16px; padding: 18px; width: min(380px, 100%);
  font: 400 15px Rubik, system-ui, sans-serif; box-shadow: 0 12px 40px rgba(0,0,0,.45); max-height: calc(100% - 32px); overflow: auto; }
.sf-box h3 { margin: 0 0 6px; font: 400 20px Bungee, sans-serif; color: #ffd426; }
.sf-box p { margin: 6px 0 12px; color: #9fc1cf; line-height: 1.45; }
.sf-box label { display: flex; gap: 10px; align-items: center; padding: 7px 0; cursor: pointer; }
.sf-box textarea { width: 100%; box-sizing: border-box; min-height: 70px; margin-top: 8px; font: 400 16px Rubik, sans-serif; color: #0b1a24; border-radius: 10px; border: 0; padding: 8px 10px; }
.sf-row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; flex-wrap: wrap; }
.sf-box button, .sf-menu button { font: 700 14px Rubik, sans-serif; border-radius: 18px; padding: 8px 16px; cursor: pointer; border: 2px solid #fff; background: #00c2c7; color: #0b1a24; }
.sf-box button.sf-quiet { background: rgba(255,255,255,.07); color: #eaf6fa; border-color: rgba(255,255,255,.14); }
.sf-box button.sf-red { background: #ff4b4b; color: #fff; }
.sf-box button:disabled { opacity: .55; }
.sf-msg { min-height: 1.2em; color: #ffd426; font-size: 14px; margin: 8px 0 0; }
.sf-menu { display: grid; gap: 8px; }
.sf-menu button { width: 100%; text-align: left; background: rgba(255,255,255,.07); color: #eaf6fa; border-color: rgba(255,255,255,.14); }
.sf-more { font: 700 16px Rubik, sans-serif; line-height: 1; background: rgba(255,255,255,.07); color: #eaf6fa; border: 1px solid rgba(255,255,255,.2); border-radius: 14px; padding: 4px 10px; cursor: pointer; }
`;
function style() { if (!document.getElementById('sf-css')) document.head.append(Object.assign(document.createElement('style'), { id: 'sf-css', textContent: CSS })); }
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const k of kids) if (k != null) e.append(k); return e; };
// A box over everything; resolves with what `build` hands to done(), or null when it's closed
function modal(build) {
  style();
  return new Promise((resolve) => {
    const box = h('div', { className: 'sf-box', role: 'dialog' }), veil = h('div', { className: 'sf-veil' }, box);
    const done = (v) => { veil.remove(); removeEventListener('keydown', esc, true); resolve(v); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    veil.addEventListener('click', (e) => { if (e.target === veil) done(null); });
    for (const ev of ['keydown', 'keyup', 'pointerdown', 'touchstart']) box.addEventListener(ev, (e) => e.stopPropagation()); // (the game's keys don't see typing)
    addEventListener('keydown', esc, true);
    build(box, done);
    document.body.append(veil);
  });
}

// Report: pick a reason, add a note, send. `label` names it ("@kai", "the break “Big Left”").
export function openReport(what, label) {
  return modal((box, done) => {
    const reasons = REASONS.filter(([id]) => what.kind === 'surfer' || id !== 'cheating' || what.kind === 'contest');
    const radios = reasons.map(([id, words], i) => h('label', {}, h('input', { type: 'radio', name: 'sf-reason', value: id, checked: i === 0 }), words));
    const note = h('textarea', { maxLength: 500, placeholder: 'What happened? (optional)' });
    const msg = h('p', { className: 'sf-msg' });
    const send = h('button', { type: 'button', textContent: 'Send report' });
    send.addEventListener('click', async () => {
      send.disabled = true; msg.textContent = 'Sending…';
      try {
        await report(what, box.querySelector('input[name=sf-reason]:checked').value, note.value.trim());
        box.replaceChildren(h('h3', { textContent: 'Thanks' }), h('p', { textContent: "We've got your report and will look at it within a day." }),
          h('div', { className: 'sf-row' }, h('button', { type: 'button', textContent: 'OK', onclick: () => done(true) })));
      } catch (e) { msg.textContent = e.message; send.disabled = false; }
    });
    box.append(h('h3', { textContent: 'Report' }), h('p', { textContent: `What's wrong with ${label}?` }), ...radios, note, msg,
      h('div', { className: 'sf-row' }, h('button', { type: 'button', className: 'sf-quiet', textContent: 'Cancel', onclick: () => done(null) }), send));
  });
}

// Block (or unblock), after saying what it does. Resolves true when it changed.
export async function confirmBlock(userId, label) {
  const blocked = (await myBlocks()).has(userId);
  return modal((box, done) => {
    const msg = h('p', { className: 'sf-msg' });
    const go = h('button', { type: 'button', className: blocked ? '' : 'sf-red', textContent: blocked ? 'Unblock' : 'Block' });
    go.addEventListener('click', async () => {
      go.disabled = true;
      try { await (blocked ? unblock(userId) : block(userId)); done(true); } catch (e) { msg.textContent = WORDS[e?.hint || e?.message] || "Couldn't do that. Try again."; go.disabled = false; }
    });
    box.append(h('h3', { textContent: blocked ? `Unblock ${label}?` : `Block ${label}?` }),
      h('p', { textContent: blocked ? "You'll see their profile, breaks and results again, and their name in contests."
        : `You won't see their profile, breaks or results, their name in contests will read "${BLOCKED_NAME}", and they can't invite you to contests. They aren't told.` }),
      msg, h('div', { className: 'sf-row' }, h('button', { type: 'button', className: 'sf-quiet', textContent: 'Cancel', onclick: () => done(false) }), go));
  });
}

// The ⋯ menu for a surfer: Report, and Block or Unblock. onChange() after a block or unblock.
export async function surferMenu(userId, label, onChange) {
  const blocked = (await myBlocks()).has(userId);
  const pick = await modal((box, done) => {
    box.append(h('h3', { textContent: label }), h('div', { className: 'sf-menu' },
      h('button', { type: 'button', textContent: `Report ${label}`, onclick: () => done('report') }),
      h('button', { type: 'button', textContent: blocked ? `Unblock ${label}` : `Block ${label}`, onclick: () => done('block') }),
      h('button', { type: 'button', textContent: 'Cancel', onclick: () => done(null) })));
  });
  if (pick === 'report') await openReport({ kind: 'surfer', userId }, label);
  if (pick === 'block' && await confirmBlock(userId, label)) onChange?.();
}
// The ⋯ button itself
export const moreButton = (title, onclick) => { style(); return h('button', { type: 'button', className: 'sf-more', textContent: '⋯', title, ariaLabel: title, onclick }); };
