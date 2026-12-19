-- Contests on every wave on the game's list (the user, 2026-12-18: "all waves listed in the dropdown for contests"): Haleiwa,
-- Tunas and Hazards join. They're Wave Pass waves; a contest's wave is open to everyone in it (the contest pass, src/account.js
-- allowWave). The older names stay so contests made on them still read.
create or replace function private.contest_wave(w text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select w in ('point', 'raglanPlus', 'reef', 'queens', 'trestles', 'dynamic', 'haleiwa', 'tunas', 'hazards') $$;
