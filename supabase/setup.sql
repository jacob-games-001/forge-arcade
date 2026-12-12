-- =====================================================================
-- Forge Arcade accounts: paste this whole file into Supabase
-- (Dashboard → SQL Editor → New query → paste → Run). Safe to run again.
-- =====================================================================
-- What it does:
--   * A profile for every player: username, birthday, ForgeBucks, items
--   * Players can only read their own profile (plus anyone's public username/avatar)
--   * ForgeBucks can ONLY change through the server functions below, which check the
--     rules (10 a day from games, real prices, can't buy twice), so nobody can cheat
--     by editing their balance in the browser.

create extension if not exists citext;

-- ---------- Shop prices live on the server ----------
create table if not exists public.shop_items (
  id    text primary key,
  slot  text not null,
  price int  not null check (price >= 0)
);
insert into public.shop_items (id, slot, price) values
  ('avatar-flame', 'avatar', 0), ('avatar-rocket', 'avatar', 60), ('avatar-cat', 'avatar', 90),
  ('avatar-robot', 'avatar', 120), ('avatar-ghost', 'avatar', 180), ('avatar-crown', 'avatar', 500),
  ('theme-ember', 'theme', 0), ('theme-ocean', 'theme', 150), ('theme-forest', 'theme', 150), ('theme-neon', 'theme', 300),
  ('paint-red', 'pixel-highway-paint', 0), ('paint-blue', 'pixel-highway-paint', 80), ('paint-green', 'pixel-highway-paint', 80),
  ('paint-midnight', 'pixel-highway-paint', 200), ('paint-gold', 'pixel-highway-paint', 400)
on conflict (id) do update set slot = excluded.slot, price = excluded.price;
alter table public.shop_items enable row level security;
drop policy if exists "anyone can see shop prices" on public.shop_items;
create policy "anyone can see shop prices" on public.shop_items for select using (true);

-- ---------- Profiles ----------
create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     citext unique not null,
  birthdate    date not null,
  gender       text check (gender in ('girl', 'boy')),   -- optional; null = prefer not to say
  forgebucks   int  not null default 0 check (forgebucks >= 0),
  owned        text[] not null default array['avatar-flame', 'theme-ember', 'paint-red'],
  equipped     jsonb not null default '{"avatar": "avatar-flame", "theme": "theme-ember", "pixel-highway-paint": "paint-red"}',
  earned_day   date not null default current_date,
  earned_today int  not null default 0,
  created_at   timestamptz not null default now()
);
alter table public.profiles add column if not exists gender text check (gender in ('girl', 'boy'));
-- Usernames: 3-20 letters, numbers and - _ . / ! ? @ # $ & * + = ~ ^ (no spaces), with at least one letter or number
alter table public.profiles drop constraint if exists profiles_username_check;
alter table public.profiles add constraint profiles_username_check
  check (username::text ~ '^[A-Za-z0-9_./!?@#$&*+=~^-]{3,20}$' and username::text ~ '[A-Za-z0-9]');
alter table public.profiles enable row level security;
drop policy if exists "players read their own profile" on public.profiles;
create policy "players read their own profile" on public.profiles for select using (auth.uid() = id);
-- No insert/update/delete policies: profiles are only created by the sign-up trigger and
-- only changed by the functions below.

-- ---------- Sign-up: make the profile ----------
-- The website signs players up with their username, password and birthday (no email).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uname text := new.raw_user_meta_data ->> 'username';
  bday  date := (new.raw_user_meta_data ->> 'birthdate')::date;
  gend  text := nullif(new.raw_user_meta_data ->> 'gender', '');
begin
  if uname is null or uname !~ '^[A-Za-z0-9_./!?@#$&*+=~^-]{3,20}$' or uname !~ '[A-Za-z0-9]' then
    raise exception 'Usernames are 3-20 letters, numbers and symbols like - _ . / ! (no spaces)';
  end if;
  if bday is null or bday > current_date or bday < current_date - interval '120 years' then raise exception 'Please enter a real birthday'; end if;
  if gend is not null and gend not in ('girl', 'boy') then gend := null; end if;
  insert into public.profiles (id, username, birthdate, gender) values (new.id, uname, bday, gend);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Is a username free? (for the sign-up form)
create or replace function public.username_available(name text) returns boolean
language sql security definer set search_path = public stable as $$
  select name ~ '^[A-Za-z0-9_./!?@#$&*+=~^-]{3,20}$' and name ~ '[A-Za-z0-9]' and not exists (select 1 from public.profiles where username = name::citext);
$$;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------- ForgeBucks: earning (max 50 a call, 10 a day) ----------
create or replace function public.earn_forgebucks(amount int) returns int
language plpgsql security definer set search_path = public as $$
declare
  p public.profiles;
  add int;
begin
  select * into p from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'Not logged in'; end if;
  if p.earned_day <> current_date then p.earned_today := 0; end if;
  add := greatest(0, least(coalesce(amount, 0), 50, 10 - p.earned_today));
  update public.profiles
     set forgebucks = forgebucks + add, earned_today = p.earned_today + add, earned_day = current_date
   where id = p.id;
  return add;
end $$;

-- ---------- Shop: buy and equip ----------
create or replace function public.buy_item(item text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  p public.profiles;
  s public.shop_items;
begin
  select * into p from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'Not logged in'; end if;
  select * into s from public.shop_items where id = item;
  if not found or item = any(p.owned) or p.forgebucks < s.price then return false; end if;
  update public.profiles
     set forgebucks = forgebucks - s.price,
         owned = array_append(owned, item),
         equipped = jsonb_set(equipped, array[s.slot], to_jsonb(item))
   where id = p.id;
  return true;
end $$;

create or replace function public.equip_item(item text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  p public.profiles;
  s public.shop_items;
begin
  select * into p from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'Not logged in'; end if;
  select * into s from public.shop_items where id = item;
  if not found or not (item = any(p.owned)) then return false; end if;
  update public.profiles set equipped = jsonb_set(equipped, array[s.slot], to_jsonb(item)) where id = p.id;
  return true;
end $$;

-- Only logged-in players can call the ForgeBucks functions
revoke all on function public.earn_forgebucks(int), public.buy_item(text), public.equip_item(text) from public, anon;
grant execute on function public.earn_forgebucks(int), public.buy_item(text), public.equip_item(text) to authenticated;

-- ---------- Delete my account (players, or parents of young players) ----------
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Not logged in'; end if;
  delete from auth.users where id = auth.uid();   -- the profile is removed with it (on delete cascade)
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
