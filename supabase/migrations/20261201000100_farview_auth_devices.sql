-- FarView: user accounts, homes, devices, and pairing sessions.
--
-- Ownership model
--   auth.users 1─* homes (via owner_id and home_members)
--   homes      1─* devices (cameras and viewers)
--   homes      1─* pairing_sessions
--
-- The client only reads its home's devices (RLS + column grants). All pairing
-- mutations run through the Cloudflare Worker with the service role.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.homes (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'My Home'
    check (char_length(name) between 1 and 64),
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.home_members (
  home_id uuid not null references public.homes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member'
    check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (home_id, user_id)
);

create index if not exists home_members_user_idx
  on public.home_members (user_id);

create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.homes (id) on delete cascade,
  -- Stable per-install id generated on the phone (`dev-...`).
  client_id text not null
    check (client_id ~ '^dev-[a-z0-9]{6,40}$'),
  name text not null
    check (char_length(name) between 1 and 64),
  mode text not null check (mode in ('camera', 'viewer')),
  registered_by uuid references auth.users (id) on delete cascade,
  platform text not null default '',
  -- Signalling room id for cameras (`cam-...`).
  camera_id text unique
    check (camera_id is null or camera_id ~ '^cam-[a-z0-9]{6,40}$'),
  -- SHA-256 hex of the camera device token. Never stores the token itself.
  device_token_hash text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  constraint devices_client_mode_key unique (home_id, client_id, mode),
  constraint devices_mode_fields check (
    (mode = 'camera' and camera_id is not null)
    or (mode = 'viewer' and camera_id is null and device_token_hash is null)
  )
);

create index if not exists devices_home_idx on public.devices (home_id);
create index if not exists devices_camera_idx on public.devices (camera_id);
create index if not exists devices_token_idx
  on public.devices (device_token_hash)
  where device_token_hash is not null;

-- A removed viewer install cannot silently register itself again while its
-- Supabase session is still present. A new install gets a new client id.
create table if not exists public.revoked_viewer_ids (
  home_id uuid not null references public.homes (id) on delete cascade,
  client_id text not null,
  revoked_at timestamptz not null default now(),
  primary key (home_id, client_id)
);

create table if not exists public.pairing_sessions (
  id uuid primary key default gen_random_uuid(),
  -- Set when the session is claimed by a signed-in viewer.
  home_id uuid references public.homes (id) on delete cascade,
  -- Set on approval.
  camera_device_id uuid references public.devices (id) on delete cascade,
  camera_id text not null
    check (camera_id ~ '^cam-[a-z0-9]{6,40}$'),
  camera_name text not null default ''
    check (char_length(camera_name) <= 64),
  camera_client_id text not null
    check (camera_client_id ~ '^dev-[a-z0-9]{6,40}$'),
  -- SHA-256 hex of a camera-generated secret. Only present while the camera
  -- has no device token yet (first registration).
  camera_secret_hash text,
  token_hash text not null,
  code_hash text not null,
  status text not null default 'waiting'
    check (status in (
      'waiting', 'pending-approval', 'paired', 'rejected', 'cancelled', 'expired'
    )),
  claimed_by uuid references auth.users (id) on delete set null,
  claimed_by_name text,
  attempts integer not null default 0 check (attempts >= 0),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists pairing_token_idx
  on public.pairing_sessions (token_hash);
create index if not exists pairing_code_idx
  on public.pairing_sessions (code_hash);
create index if not exists pairing_camera_idx
  on public.pairing_sessions (camera_id, created_at desc);
create index if not exists pairing_expiry_idx
  on public.pairing_sessions (expires_at)
  where status in ('waiting', 'pending-approval');

-- Failed/successful claim attempts. Drives per-user rate limiting.
create table if not exists public.pairing_attempts (
  id bigserial primary key,
  viewer_user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid references public.pairing_sessions (id) on delete cascade,
  succeeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists pairing_attempts_user_idx
  on public.pairing_attempts (viewer_user_id, created_at desc);

-- Generic fixed-window counters (pairing session opens per IP).
create table if not exists public.rate_limits (
  key text primary key,
  window_started_at timestamptz not null default now(),
  count integer not null default 0
);

-- ---------------------------------------------------------------------------
-- Default home for every new account
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_home uuid;
begin
  insert into public.homes (name, owner_id)
  values ('My Home', new.id)
  returning id into new_home;

  insert into public.home_members (home_id, user_id, role)
  values (new_home, new.id, 'owner');

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill accounts that existed before this migration.
insert into public.homes (name, owner_id)
select 'My Home', u.id
from auth.users u
where not exists (
  select 1 from public.home_members m where m.user_id = u.id
);

insert into public.home_members (home_id, user_id, role)
select h.id, h.owner_id, 'owner'
from public.homes h
where not exists (
  select 1 from public.home_members m
  where m.home_id = h.id and m.user_id = h.owner_id
);

-- ---------------------------------------------------------------------------
-- RPCs (service role only)
-- ---------------------------------------------------------------------------

-- Fixed-window rate limiter. Returns true when the caller is still allowed.
create or replace function public.bump_rate_limit(
  p_key text,
  p_window_seconds integer,
  p_limit integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_count integer;
  window_start timestamptz;
begin
  insert into public.rate_limits (key, window_started_at, count)
  values (p_key, now(), 0)
  on conflict (key) do nothing;

  select count, window_started_at into current_count, window_start
  from public.rate_limits
  where key = p_key
  for update;

  if window_start < now() - make_interval(secs => p_window_seconds) then
    update public.rate_limits
      set window_started_at = now(), count = 1
      where key = p_key;
    return true;
  end if;

  if current_count >= p_limit then
    return false;
  end if;

  update public.rate_limits set count = count + 1 where key = p_key;
  return true;
end;
$$;

-- Open a pairing session. The Worker supplies hashes only.
create or replace function public.pairing_open(
  p_camera_id text,
  p_camera_client_id text,
  p_camera_name text,
  p_camera_secret_hash text,
  p_token_hash text,
  p_code_hash text,
  p_expires_at timestamptz,
  p_home_id uuid default null,
  p_camera_device_id uuid default null
)
returns public.pairing_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  session public.pairing_sessions;
begin
  perform pg_advisory_xact_lock(hashtext(p_camera_id));
  -- Public pairing/open cannot replace a registered camera's QR session or
  -- another unregistered camera's active session by guessing its room id.
  if p_camera_device_id is null then
    if exists (select 1 from public.devices where camera_id = p_camera_id) or
       exists (
         select 1 from public.pairing_sessions
         where camera_id = p_camera_id
           and status in ('waiting', 'pending-approval')
           and expires_at > now()
           and camera_secret_hash is distinct from p_camera_secret_hash
       ) then
      raise exception 'camera-id-in-use';
    end if;
  end if;

  -- A new code invalidates older waiting sessions for the same camera.
  update public.pairing_sessions
    set status = 'cancelled'
    where camera_id = p_camera_id
      and status in ('waiting', 'pending-approval');

  insert into public.pairing_sessions (
    home_id, camera_device_id, camera_id, camera_name, camera_client_id,
    camera_secret_hash, token_hash, code_hash, expires_at
  ) values (
    p_home_id, p_camera_device_id, p_camera_id, coalesce(p_camera_name, ''),
    p_camera_client_id, p_camera_secret_hash, p_token_hash, p_code_hash,
    p_expires_at
  )
  returning * into session;

  return session;
end;
$$;

-- Claim a session as a signed-in viewer. Returns the session row plus a
-- machine-readable error via `status` (the Worker maps it to HTTP codes).
create or replace function public.pairing_claim(
  p_token_hash text,
  p_code_hash text,
  p_user_id uuid,
  p_viewer_name text
)
returns table (
  result text,
  session public.pairing_sessions
)
language plpgsql
security definer
set search_path = public
as $$
declare
  found public.pairing_sessions;
  failed_recent integer;
  user_home uuid;
  is_member boolean;
begin
  -- Brute-force protection: 10 failed claims per user in 10 minutes.
  select count(*) into failed_recent
  from public.pairing_attempts a
  where a.viewer_user_id = p_user_id
    and a.succeeded = false
    and a.created_at > now() - interval '10 minutes';

  if failed_recent >= 10 then
    return query select 'rate-limited'::text, null::public.pairing_sessions;
    return;
  end if;

  select * into found
  from public.pairing_sessions s
  where (s.token_hash = p_token_hash or s.code_hash = p_code_hash)
    and s.status in ('waiting', 'pending-approval')
  order by s.created_at desc
  limit 1
  for update;

  if found.id is null then
    insert into public.pairing_attempts (viewer_user_id, succeeded)
    values (p_user_id, false);
    return query select 'not-found'::text, null::public.pairing_sessions;
    return;
  end if;

  if found.expires_at <= now() then
    update public.pairing_sessions set status = 'expired' where id = found.id;
    insert into public.pairing_attempts (viewer_user_id, session_id, succeeded)
    values (p_user_id, found.id, false);
    return query select 'expired'::text, found;
    return;
  end if;

  if found.status = 'pending-approval' then
    if found.claimed_by = p_user_id then
      return query select 'ok'::text, found;
      return;
    end if;
    insert into public.pairing_attempts (viewer_user_id, session_id, succeeded)
    values (p_user_id, found.id, false);
    return query select 'already-claimed'::text, found;
    return;
  end if;

  if found.attempts >= 5 then
    insert into public.pairing_attempts (viewer_user_id, session_id, succeeded)
    values (p_user_id, found.id, false);
    return query select 'max-attempts'::text, found;
    return;
  end if;

  select m.home_id into user_home
  from public.home_members m
  where m.user_id = p_user_id
  order by m.created_at
  limit 1;

  if user_home is null then
    insert into public.pairing_attempts (viewer_user_id, session_id, succeeded)
    values (p_user_id, found.id, false);
    return query select 'no-home'::text, found;
    return;
  end if;

  -- A camera already owned by a home can only be claimed by members.
  if found.home_id is not null then
    select exists (
      select 1 from public.home_members m
      where m.home_id = found.home_id and m.user_id = p_user_id
    ) into is_member;
    if not is_member then
      insert into public.pairing_attempts (viewer_user_id, session_id, succeeded)
      values (p_user_id, found.id, false);
      return query select 'forbidden'::text, found;
      return;
    end if;
  end if;

  update public.pairing_sessions s
  set status = 'pending-approval',
      claimed_by = p_user_id,
      claimed_by_name = left(coalesce(p_viewer_name, ''), 64),
      home_id = coalesce(s.home_id, user_home),
      attempts = s.attempts + 1
  where s.id = found.id
  returning * into found;

  insert into public.pairing_attempts (viewer_user_id, session_id, succeeded)
  values (p_user_id, found.id, true);

  return query select 'ok'::text, found;
end;
$$;

-- Approve a pending session from the camera side. The Worker has already
-- authenticated the camera (secret or device token).
create or replace function public.pairing_approve(
  p_session_id uuid,
  p_device_token_hash text,
  p_platform text,
  p_camera_name text default null
)
returns table (
  result text,
  session public.pairing_sessions,
  device public.devices,
  issued_token boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  found public.pairing_sessions;
  cam public.devices;
  resolved_home uuid;
  is_member boolean;
  is_new boolean := false;
begin
  select * into found
  from public.pairing_sessions s
  where s.id = p_session_id
  for update;

  if found.id is null then
    return query select 'not-found'::text, null::public.pairing_sessions,
      null::public.devices, false;
    return;
  end if;

  if found.status = 'paired' and found.camera_device_id is not null then
    select * into cam from public.devices where id = found.camera_device_id;
    return query select 'ok'::text, found, cam, false;
    return;
  end if;

  if found.status <> 'pending-approval' then
    return query select 'invalid-state'::text, found, null::public.devices, false;
    return;
  end if;

  if found.expires_at <= now() then
    update public.pairing_sessions set status = 'expired' where id = found.id;
    return query select 'expired'::text, found, null::public.devices, false;
    return;
  end if;

  resolved_home := found.home_id;
  if resolved_home is null or found.claimed_by is null then
    return query select 'invalid-state'::text, found, null::public.devices, false;
    return;
  end if;

  select exists (
    select 1 from public.home_members m
    where m.home_id = resolved_home and m.user_id = found.claimed_by
  ) into is_member;
  if not is_member then
    return query select 'forbidden'::text, found, null::public.devices, false;
    return;
  end if;

  if found.camera_device_id is not null then
    select * into cam from public.devices where id = found.camera_device_id;
    update public.devices d
    set name = coalesce(
          nullif(left(coalesce(p_camera_name, ''), 64), ''),
          nullif(found.camera_name, ''),
          d.name
        ),
        platform = coalesce(nullif(p_platform, ''), d.platform),
        last_seen_at = now()
    where d.id = cam.id
    returning * into cam;
  else
    select * into cam
    from public.devices d
    where d.home_id = resolved_home
      and d.client_id = found.camera_client_id
      and d.mode = 'camera'
    limit 1
    for update;

    if cam.id is null then
      insert into public.devices (
        home_id, client_id, name, mode, platform, camera_id,
        device_token_hash, last_seen_at
      ) values (
        resolved_home, found.camera_client_id,
        coalesce(
          nullif(left(coalesce(p_camera_name, ''), 64), ''),
          nullif(found.camera_name, ''),
          'Camera'
        ),
        'camera', coalesce(p_platform, ''), found.camera_id,
        p_device_token_hash, now()
      )
      returning * into cam;
      is_new := true;
    else
      update public.devices d
      set last_seen_at = now(),
          platform = coalesce(nullif(p_platform, ''), d.platform)
      where d.id = cam.id
      returning * into cam;
    end if;
  end if;

  update public.pairing_sessions s
  set status = 'paired',
      camera_device_id = cam.id,
      consumed_at = now()
  where s.id = found.id
  returning * into found;

  return query select 'ok'::text, found, cam, is_new;
end;
$$;

-- Reject / cancel a session (camera or claiming viewer).
create or replace function public.pairing_reject(
  p_session_id uuid,
  p_status text
)
returns public.pairing_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  found public.pairing_sessions;
begin
  if p_status not in ('rejected', 'cancelled') then
    raise exception 'invalid status %', p_status;
  end if;

  update public.pairing_sessions s
  set status = p_status
  where s.id = p_session_id
    and s.status in ('waiting', 'pending-approval')
  returning * into found;

  return found;
end;
$$;

-- WebSocket/room authorization for viewers (user) and cameras (device).
create or replace function public.can_view(
  p_camera_id text,
  p_user_id uuid
)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.devices d
    join public.home_members m on m.home_id = d.home_id
    where d.camera_id = p_camera_id
      and d.mode = 'camera'
      and m.user_id = p_user_id
  );
$$;

create or replace function public.can_view_from_device(
  p_camera_id text,
  p_user_id uuid,
  p_client_id text
)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.devices camera
    join public.home_members member on member.home_id = camera.home_id
    join public.devices viewer on viewer.home_id = camera.home_id
    where camera.camera_id = p_camera_id
      and camera.mode = 'camera'
      and member.user_id = p_user_id
      and viewer.mode = 'viewer'
      and viewer.client_id = p_client_id
      and viewer.registered_by = p_user_id
      and not exists (
        select 1 from public.revoked_viewer_ids revoked
        where revoked.home_id = viewer.home_id
          and revoked.client_id = viewer.client_id
      )
  );
$$;

create or replace function public.camera_device_for_token(
  p_device_id uuid,
  p_token_hash text
)
returns public.devices
language sql
security definer
set search_path = public
stable
as $$
  select d
  from public.devices d
  where d.id = p_device_id
    and d.mode = 'camera'
    and d.device_token_hash is not null
    and d.device_token_hash = p_token_hash
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Privileges + RLS
-- ---------------------------------------------------------------------------

-- RLS helper. SECURITY DEFINER avoids recursive policies on home_members.
create or replace function public.is_home_member(p_home_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.home_members m
    where m.home_id = p_home_id and m.user_id = auth.uid()
  );
$$;

revoke execute on function public.is_home_member(uuid) from public, anon;
grant execute on function public.is_home_member(uuid) to authenticated;

alter table public.homes enable row level security;
alter table public.home_members enable row level security;
alter table public.devices enable row level security;
alter table public.pairing_sessions enable row level security;
alter table public.pairing_attempts enable row level security;
alter table public.rate_limits enable row level security;
alter table public.revoked_viewer_ids enable row level security;

-- Start from deny-all, then grant exactly what the app needs.
revoke all on public.homes from anon, authenticated;
revoke all on public.home_members from anon, authenticated;
revoke all on public.devices from anon, authenticated;
revoke all on public.pairing_sessions from anon, authenticated;
revoke all on public.pairing_attempts from anon, authenticated;
revoke all on public.rate_limits from anon, authenticated;
revoke all on public.revoked_viewer_ids from anon, authenticated;

grant select on public.homes to authenticated;
grant update (name) on public.homes to authenticated;

grant select on public.home_members to authenticated;

grant select on public.devices to authenticated;
grant update (name) on public.devices to authenticated;

drop policy if exists homes_select on public.homes;
create policy homes_select on public.homes
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or public.is_home_member(homes.id)
  );

drop policy if exists homes_update on public.homes;
create policy homes_update on public.homes
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists home_members_select on public.home_members;
create policy home_members_select on public.home_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_home_member(home_members.home_id)
  );

drop policy if exists devices_select on public.devices;
create policy devices_select on public.devices
  for select to authenticated
  using (public.is_home_member(devices.home_id));

drop policy if exists devices_update on public.devices;
create policy devices_update on public.devices
  for update to authenticated
  using (public.is_home_member(devices.home_id))
  with check (public.is_home_member(devices.home_id));

-- Pairing state is Worker-only.
drop policy if exists pairing_sessions_deny on public.pairing_sessions;
drop policy if exists pairing_attempts_deny on public.pairing_attempts;
drop policy if exists rate_limits_deny on public.rate_limits;

-- Function execution: service role only.
revoke execute on function public.bump_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke execute on function public.pairing_open(text, text, text, text, text, text, timestamptz, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.pairing_claim(text, text, uuid, text) from public, anon, authenticated;
revoke execute on function public.pairing_approve(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.pairing_reject(uuid, text) from public, anon, authenticated;
revoke execute on function public.can_view(text, uuid) from public, anon, authenticated;
revoke execute on function public.can_view_from_device(text, uuid, text) from public, anon, authenticated;
revoke execute on function public.camera_device_for_token(uuid, text) from public, anon, authenticated;

grant execute on function public.bump_rate_limit(text, integer, integer) to service_role;
grant execute on function public.pairing_open(text, text, text, text, text, text, timestamptz, uuid, uuid) to service_role;
grant execute on function public.pairing_claim(text, text, uuid, text) to service_role;
grant execute on function public.pairing_approve(uuid, text, text, text) to service_role;
grant execute on function public.pairing_reject(uuid, text) to service_role;
grant execute on function public.can_view(text, uuid) to service_role;
grant execute on function public.can_view_from_device(text, uuid, text) to service_role;
grant execute on function public.camera_device_for_token(uuid, text) to service_role;
