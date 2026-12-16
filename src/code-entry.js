// "Or enter the code from the email": shown wherever the game sends a sign-in email (title screen, paywall, lobby,
// "Keep your scores"). The email has both a link and a code; the iOS app needs the code, since its link opens Safari,
// and it helps on a computer when the email is on your phone. A right code signs you in here at once (onAccount).
import { verifyEmailCode, reviewSignIn, describeAuthError } from './account.js';

const CSS = `.code-form { display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; margin-top: 8px; }
.code-form input { font: 700 16px Rubik, sans-serif; letter-spacing: 3px; text-align: center; color: #0b2233; background: #fff; border: 2px solid #fff; border-radius: 18px; padding: 6px 12px; width: 9em; }
.code-form button { font: 700 13px Rubik, sans-serif; color: #0b2233; background: #ffd23f; border: 2px solid #fff; border-radius: 18px; padding: 6px 12px; cursor: pointer; }
.code-form button:disabled { opacity: .6; cursor: default; }
.code-form .code-msg { flex-basis: 100%; font-weight: 700; }
.code-form .code-msg:empty { display: none; }`;

// A form for `email`'s code. type: 'email' (sign in) or 'email_change' (a guest adding an email). onDone after it works.
export function codeForm(email, { type = 'email', onDone } = {}) {
  if (!document.getElementById('code-form-css')) document.head.append(Object.assign(document.createElement('style'), { id: 'code-form-css', textContent: CSS }));
  const form = document.createElement('form');
  form.className = 'code-form';
  form.innerHTML = `<input inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="12" placeholder="Code" aria-label="Code from the email" required>
    <button type="submit">Sign in</button><div class="code-msg" role="status"></div>`;
  const [input, button, msg] = form.children;
  for (const ev of ['pointerdown', 'keydown', 'click']) form.addEventListener(ev, (e) => e.stopPropagation()); // (not the game's tap to surf)
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    button.disabled = true; msg.textContent = '';
    try { await verifyEmailCode(email, input.value, type); form.remove(); onDone?.(); }
    catch (err) {
      // (App Review's account takes a fixed code, checked on the server: reviewSignIn)
      if (type === 'email' && await reviewSignIn(email, input.value).catch(() => false)) { form.remove(); onDone?.(); return; }
      msg.textContent = describeAuthError(err); button.disabled = false;
    }
  });
  return form;
}
