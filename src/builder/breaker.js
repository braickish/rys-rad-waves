// (its own module: the game reads it too (built.js), without the builder's models)
// How much taller a wave stands before it breaks on a steep bottom (plan step 1b; the user, 2026-11-30: the height a little up
// or down, as in reality). Both of the builder's models break a wave at a fixed height for the depth (rays.js gamma 0.78, the
// height model's Hs / h 0.47), a flat beach's; on a steeper bottom it shoals further before it goes: Weggel's (1972) breaker
// index, gamma = b(m) - a(m) Hb / (g T^2) on slope m (from xi: m = xi sqrt(H0 / L0)). Breaking in shallower water, the wave has
// shoaled more: with H ~ h^-1/4 (Green's law) and Hb = gamma h, Hb goes as gamma^(1/5). Never lower than the model's (gamma
// at least 0.78), at most BREAKER_MAX. Haleiwa: x1.13 at its hollow takeoff, x1.10 along the wall, x1.06 on the crumbly inside.
export const BREAKER_MAX = 1.15;
export function breakerK(xi, H, swell) {
  if (!(xi > 0) || !(H > 0) || !(swell?.H > 0) || !(swell?.T > 0)) return 1;
  const g = 9.81, L0 = g * swell.T ** 2 / (2 * Math.PI), m = xi * Math.sqrt(swell.H / L0);
  const A = 43.8 * (1 - Math.exp(-19 * m)), B = 1.56 / (1 + Math.exp(-19.5 * m)), gamma = Math.max(0.78, B - A * H / (g * swell.T ** 2));
  return Math.min(BREAKER_MAX, (gamma / 0.78) ** 0.2);
}
