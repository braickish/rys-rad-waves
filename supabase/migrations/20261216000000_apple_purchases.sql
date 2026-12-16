-- In-app purchases in the iOS app (app/README.md): the same Wave Pass and Pro, bought through the App Store, land in
-- the same entitlements, source 'apple', external_id Apple's originalTransactionId (one per Wave Pass, and one per Pro
-- subscription, across its renewals). A Wave Pass brings its free month of Pro as from Stripe (source 'bonus', the same
-- external_id: stripe_put_bonus). The apple-purchase Edge Function writes them as the app buys or restores, and
-- apple-notifications as Apple reports renewals, lapses and refunds; both only through these functions.

-- Puts (or updates) an App Store purchase for `uid`. A purchase that's already someone else's stays theirs: null then,
-- as for a user that isn't here.
create function public.apple_put_entitlement(uid uuid, want text, external text, new_status text, until timestamptz)
returns public.entitlements
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.entitlements;
begin
  if not exists (select 1 from auth.users u where u.id = uid) then
    return null;
  end if;
  insert into public.entitlements as e (user_id, kind, source, status, expires_at, external_id)
  values (uid, want, 'apple', new_status, until, external)
  on conflict (source, external_id) where external_id is not null do update
    set status = case
          -- (a refund sticks until a later period is paid)
          when e.status = 'refunded' and (excluded.expires_at is null or excluded.expires_at <= e.expires_at) then 'refunded'
          else excluded.status
        end,
        expires_at = excluded.expires_at
    where e.user_id = excluded.user_id
  returning * into row;
  return row;
end;
$$;

-- Whose App Store purchase this is (Apple's notifications name the purchase, not the person).
create function public.apple_user_of(external text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select e.user_id from public.entitlements e where e.source = 'apple' and e.external_id = external $$;

-- A refund or a revoked purchase: it stops counting, and a Wave Pass's free month with it.
create function public.apple_refund(external text)
returns int
language sql
security definer
set search_path = ''
as $$
  with r as (
    update public.entitlements set status = 'refunded'
    where source in ('apple', 'bonus') and external_id = external
    returning 1
  )
  select count(*)::int from r
$$;

do $$
declare f text;
begin
  foreach f in array array['public.apple_put_entitlement(uuid, text, text, text, timestamptz)', 'public.apple_user_of(text)', 'public.apple_refund(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

-- Free Pro (a Wave Pass's month, or given by hand) is anything but paid Pro: paid in the App Store isn't free either.
create or replace function private.user_free_pro_until(uid uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(e.expires_at) from public.entitlements e
  where e.user_id = uid and e.kind = 'pro' and e.source not in ('stripe', 'apple') and private.entitlement_counts(e)
$$;
revoke all on function private.user_free_pro_until(uuid) from public, anon, authenticated;

-- Stripe Checkout refuses Pro to someone already paying for it in the App Store (and the app's store the other way).
create or replace function public.stripe_already_has(uid uuid, want text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.entitlements e
    where e.user_id = uid and e.kind = want and private.entitlement_counts(e)
      and (want = 'wave_pass' or e.source in ('stripe', 'apple'))
  )
$$;

-- Your plan: pro_paid now counts Pro paid in the App Store too, and pro_store says where it's paid ('stripe' or
-- 'apple'), so Manage billing opens the right place.
create or replace function public.my_plan()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'wave_pass', public.has_entitlement('wave_pass'),
    'pro', public.has_entitlement('pro'),
    'pro_until', (select max(e.expires_at) from public.entitlements e
                  where e.user_id = auth.uid() and e.kind = 'pro' and private.entitlement_counts(e)),
    'grace', exists (select 1 from public.entitlements e
                     where e.user_id = auth.uid() and e.kind = 'pro' and private.entitlement_counts(e)
                       and e.expires_at < now()),
    'pro_paid', exists (select 1 from public.entitlements e
                        where e.user_id = auth.uid() and e.kind = 'pro' and e.source in ('stripe', 'apple') and private.entitlement_counts(e)),
    'pro_store', (select e.source from public.entitlements e
                  where e.user_id = auth.uid() and e.kind = 'pro' and e.source in ('stripe', 'apple') and private.entitlement_counts(e)
                  order by e.expires_at desc limit 1),
    'free_pro_until', private.user_free_pro_until(auth.uid())
  )
$$;
revoke all on function public.my_plan() from public;
grant execute on function public.my_plan() to anon, authenticated;
