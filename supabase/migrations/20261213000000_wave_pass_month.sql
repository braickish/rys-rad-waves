-- The Wave Pass comes with a free month of Pro (the user, 2026-12-13), and Pro can be paid by the year ($20) as well as
-- by the month ($3; the yearly price is on the same Stripe product, so these rows don't change for it).
--
-- The free month is its own row: kind 'pro', source 'bonus', external_id the Wave Pass's PaymentIntent (the same as the
-- Wave Pass's own row, source 'stripe'), running a month from the purchase. The webhook writes it with the Wave Pass;
-- a refund of the Wave Pass ends both. Subscribing to Pro during the free month starts the subscription's billing when
-- the month ends (checkout: Stripe's trial_end), so nobody pays for days they already have.

alter table public.entitlements drop constraint entitlements_source_check;
alter table public.entitlements add constraint entitlements_source_check check (source in ('stripe', 'apple', 'grant', 'bonus'));

-- The free month for a Wave Pass bought `since` (its Checkout's time: retried webhooks land on the same month, never a
-- later one). A user that isn't here answers null, as stripe_put_entitlement does.
create function public.stripe_put_bonus(uid uuid, external text, since timestamptz)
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
  insert into public.entitlements (user_id, kind, source, status, expires_at, external_id, note)
  values (uid, 'pro', 'bonus', 'active', since + interval '1 month', external, 'a free month of Pro with the Wave Pass')
  on conflict (source, external_id) where external_id is not null do nothing;
  select * into row from public.entitlements e where e.source = 'bonus' and e.external_id = external;
  return row;
end;
$$;

-- A full refund: the row for this payment or subscription stops counting, and a Wave Pass's free month with it.
create or replace function public.stripe_refund(external text)
returns int
language sql
security definer
set search_path = ''
as $$
  with r as (
    update public.entitlements set status = 'refunded'
    where source in ('stripe', 'bonus') and external_id = external
    returning 1
  )
  select count(*)::int from r
$$;

-- Pro that's free (a Wave Pass's month, or given by hand) and still running: when it ends. Checkout starts a new
-- subscription's billing then.
create function private.user_free_pro_until(uid uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(e.expires_at) from public.entitlements e
  where e.user_id = uid and e.kind = 'pro' and e.source <> 'stripe' and private.entitlement_counts(e)
$$;

create function public.stripe_free_pro_until(uid uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$ select private.user_free_pro_until(uid) $$;

do $$
declare f text;
begin
  foreach f in array array['public.stripe_put_bonus(uuid, text, timestamptz)', 'public.stripe_refund(text)', 'public.stripe_free_pro_until(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
revoke all on function private.user_free_pro_until(uuid) from public, anon, authenticated;

-- Your plan, for the game, now also: pro_paid (a Stripe Pro that still counts: there's nothing more to buy) and
-- free_pro_until (when free Pro ends, if you have it: the game offers to keep Pro after it).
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
                        where e.user_id = auth.uid() and e.kind = 'pro' and e.source = 'stripe' and private.entitlement_counts(e)),
    'free_pro_until', private.user_free_pro_until(auth.uid())
  )
$$;

revoke all on function public.my_plan() from public;
grant execute on function public.my_plan() to anon, authenticated;
