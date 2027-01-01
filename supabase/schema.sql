-- Shared storage for clubs. Run once in a new Supabase project's SQL editor.
-- Roles: admin (everything), coach (coaches and scorers: all matches and players), player (team stats and their own).
-- Every rule is enforced here. The screens only hide what these rules already refuse.

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  ground text not null default '' check (char_length(ground) <= 60),
  colour text not null default 'Claret' check (char_length(colour) <= 20),
  split boolean not null default false,
  impeded boolean not null default false,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create table public.players (
  club_id uuid not null references public.clubs on delete cascade,
  id text not null check (id ~ '^[a-z0-9]{1,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  position text not null default '' check (char_length(position) <= 30),
  number int check (number between 1 and 99),
  archived boolean not null default false,
  primary key (club_id, id)
);
create table public.matches (
  club_id uuid not null references public.clubs on delete cascade,
  id text not null check (id ~ '^[a-z0-9]{1,40}$'),
  version int not null default 1,
  data jsonb not null,
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  primary key (club_id, id)
);
create table public.members (
  club_id uuid not null references public.clubs on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('admin', 'coach', 'player')),
  player_id text,
  email text not null,
  primary key (club_id, user_id),
  foreign key (club_id, player_id) references public.players (club_id, id) on delete set null (player_id)
);
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs on delete cascade,
  email text not null check (email = lower(btrim(email)) and email like '%_@_%' and char_length(email) <= 254),
  role text not null check (role in ('admin', 'coach', 'player')),
  player_id text,
  expires_at timestamptz not null default now() + interval '30 days',
  unique (club_id, email),
  check (role <> 'player' or player_id is not null),
  foreign key (club_id, player_id) references public.players (club_id, id) on delete cascade
);
create index on public.members (user_id);
create index on public.invites (email);

-- ---------- who is asking ----------
create function public.my_role(p_club uuid) returns text language sql stable security definer set search_path = '' as
$$ select role from public.members where club_id = p_club and user_id = auth.uid() $$;
create function public.my_player(p_club uuid) returns text language sql stable security definer set search_path = '' as
$$ select player_id from public.members where club_id = p_club and user_id = auth.uid() $$;
create function public.is_staff(p_club uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce(public.my_role(p_club) in ('admin', 'coach'), false) $$;
create function public.is_admin(p_club uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce(public.my_role(p_club) = 'admin', false) $$;

alter table public.clubs enable row level security;
alter table public.players enable row level security;
alter table public.matches enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;

create policy "members see their club" on public.clubs for select to authenticated using (public.my_role(id) is not null);
create policy "admins edit the club" on public.clubs for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));
create policy "staff see the squad, players see themselves" on public.players for select to authenticated using (public.is_staff(club_id) or id = public.my_player(club_id));
create policy "staff add players" on public.players for insert to authenticated with check (public.is_staff(club_id));
create policy "staff edit players" on public.players for update to authenticated using (public.is_staff(club_id)) with check (public.is_staff(club_id));
create policy "admins see members, others see themselves" on public.members for select to authenticated using (user_id = (select auth.uid()) or public.is_admin(club_id));
create policy "admins manage invites" on public.invites for all to authenticated using (public.is_admin(club_id)) with check (public.is_admin(club_id));
-- matches has no policies: it is only reachable through the functions below.

-- ---------- matches ----------
-- What a player may see: team events without names, plus their own.
create function public.redact_match(d jsonb, p_player text) returns jsonb language sql immutable set search_path = '' as $$
  with mine as (select coalesce(array_agg(p->'no'), '{}') as shirts from jsonb_array_elements(d->'players') p where p->>'pid' = p_player)
  select d || jsonb_build_object(
    'players', (select coalesce(jsonb_agg(case when p->>'pid' = p_player then p else jsonb_build_object('no', p->'no', 'pid', null, 'name', '') end order by o), '[]') from jsonb_array_elements(d->'players') with ordinality x(p, o)),
    'events', (select coalesce(jsonb_agg(e - case when e->'player' = any (mine.shirts) then '' else 'player' end - case when e->'on' = any (mine.shirts) then '' else 'on' end order by o), '[]') from jsonb_array_elements(d->'events') with ordinality x(e, o)))
  from mine $$;
create function public.list_matches(p_club uuid) returns table (id text, version int) language sql stable security definer set search_path = '' as
$$ select m.id, m.version from public.matches m where m.club_id = p_club and public.my_role(p_club) is not null $$;
create function public.get_matches(p_club uuid, p_ids text[]) returns table (id text, version int, data jsonb) language sql stable security definer set search_path = '' as
$$ select m.id, m.version, case when public.is_staff(p_club) then m.data else public.redact_match(m.data, public.my_player(p_club)) end
   from public.matches m where m.club_id = p_club and m.id = any (p_ids) and public.my_role(p_club) is not null $$;
-- Returns the new version, or null if someone else changed the match first. Sending the same save twice is harmless.
create function public.save_match(p_club uuid, p_id text, p_version int, p_data jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  if not public.is_staff(p_club) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or jsonb_typeof(p_data->'players') is distinct from 'array' or jsonb_typeof(p_data->'events') is distinct from 'array' or octet_length(p_data::text) > 2000000 then raise exception 'not a match' using errcode = '22023'; end if;
  if p_version = 0 then
    insert into public.matches (club_id, id, data, updated_by) values (p_club, p_id, p_data, auth.uid()) on conflict do nothing returning version into v;
  else
    update public.matches set data = p_data, version = version + 1, updated_by = auth.uid(), updated_at = now() where club_id = p_club and id = p_id and version = p_version returning version into v;
  end if;
  if v is null then select version into v from public.matches where club_id = p_club and id = p_id and data = p_data; end if;
  return v;
end $$;
create function public.delete_match(p_club uuid, p_id text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff(p_club) then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.matches where club_id = p_club and id = p_id;
end $$;
-- Removes a person everywhere, including their sign-in to the club. Team totals stay right.
create function public.erase_player(p_club uuid, p_id text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff(p_club) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.matches m set version = version + 1, updated_at = now(), data = jsonb_set(data, '{players}', (select jsonb_agg(case when p->>'pid' = p_id then jsonb_build_object('no', p->'no', 'pid', null, 'name', '') else p end order by o) from jsonb_array_elements(data->'players') with ordinality x(p, o)))
    where club_id = p_club and data->'players' @> jsonb_build_array(jsonb_build_object('pid', p_id));
  delete from public.members where club_id = p_club and player_id = p_id and role = 'player';
  delete from public.players where club_id = p_club and id = p_id;
end $$;

-- ---------- clubs and people ----------
create function public.create_club(p_name text, p_ground text, p_colour text, p_split boolean, p_impeded boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid; u auth.users;
begin
  select * into u from auth.users where id = auth.uid();
  if u.id is null or u.email is null or u.email_confirmed_at is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if (select count(*) from public.clubs where created_by = u.id) >= 5 then raise exception 'too many clubs' using errcode = '54000'; end if;
  insert into public.clubs (name, ground, colour, split, impeded, created_by) values (p_name, p_ground, p_colour, p_split, p_impeded, u.id) returning id into c;
  insert into public.members (club_id, user_id, role, email) values (c, u.id, 'admin', lower(u.email));
  return c;
end $$;
-- Turns invitations for the signed-in person's confirmed email address into memberships.
create function public.claim_invites() returns int language plpgsql security definer set search_path = '' as $$
declare u auth.users; n int;
begin
  select * into u from auth.users where id = auth.uid();
  if u.email is null or u.email_confirmed_at is null then return 0; end if;
  with gone as (delete from public.invites where email = lower(u.email) returning *),
  added as (insert into public.members (club_id, user_id, role, player_id, email) select club_id, u.id, role, player_id, lower(u.email) from gone where expires_at > now() on conflict do nothing returning 1)
  select count(*) into n from added;
  return n;
end $$;
-- Changes or (with a null role) removes a member. A club always keeps at least one admin.
create function public.set_member(p_club uuid, p_user uuid, p_role text, p_player text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.clubs where id = p_club for update;
  if not public.is_admin(p_club) and not (p_role is null and p_user = auth.uid()) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_role = 'player' and p_player is null then raise exception 'choose a player' using errcode = '22023'; end if;
  if p_role is null then delete from public.members where club_id = p_club and user_id = p_user;
  else update public.members set role = p_role, player_id = p_player where club_id = p_club and user_id = p_user; end if;
  if not exists (select 1 from public.members where club_id = p_club and role = 'admin') then raise exception 'last admin' using errcode = '23514'; end if;
end $$;

-- ---------- grants: nothing for visitors who aren't signed in ----------
revoke all on public.clubs, public.players, public.matches, public.members, public.invites from public, anon, authenticated;
grant select on public.clubs, public.members, public.players to authenticated;
grant update (name, ground, colour, split, impeded) on public.clubs to authenticated;
grant insert, update on public.players to authenticated;
grant select, insert, delete on public.invites to authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.my_role, public.my_player, public.is_staff, public.is_admin, public.list_matches, public.get_matches, public.save_match, public.delete_match, public.erase_player, public.create_club, public.claim_invites, public.set_member to authenticated;
