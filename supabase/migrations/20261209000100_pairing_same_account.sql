-- Bind camera pairing to the authenticated account on both phones.
-- Existing registered cameras keep their credentials for normal operation.
-- Apply this migration before deploying the Worker and app.
alter table public.pairing_sessions
  add column camera_owner_id uuid references auth.users(id) on delete cascade,
  add column camera_owner_email text;

-- Establish the owner of legacy cameras from their completed registration.
update public.devices d set registered_by = (
  select s.claimed_by from public.pairing_sessions s
  where s.camera_device_id = d.id and s.status = 'paired'
    and s.claimed_by is not null
  order by s.consumed_at asc nulls last, s.created_at asc limit 1
) where d.mode = 'camera' and d.registered_by is null;

-- Old codes have no authenticated camera account and cannot be reused.
update public.pairing_sessions set status = 'cancelled'
where status in ('waiting', 'pending-approval');

drop function public.pairing_open(text, text, text, text, text, text, timestamptz, uuid, uuid);

create or replace function public.pairing_open(
  p_camera_id text,
  p_camera_client_id text,
  p_camera_name text,
  p_camera_secret_hash text,
  p_token_hash text,
  p_code_hash text,
  p_expires_at timestamptz,
  p_camera_owner_id uuid,
  p_camera_owner_email text,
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
  if p_camera_owner_id is null then
    raise exception 'account-required';
  end if;
  if p_camera_device_id is not null and not exists (
    select 1 from public.devices d where d.id = p_camera_device_id
      and d.registered_by = p_camera_owner_id and d.camera_id = p_camera_id
      and d.home_id = p_home_id and d.mode = 'camera'
  ) then
    raise exception 'account-mismatch';
  end if;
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
    camera_secret_hash, token_hash, code_hash, expires_at, camera_owner_id, camera_owner_email
  ) values (
    p_home_id, p_camera_device_id, p_camera_id, coalesce(p_camera_name, ''),
    p_camera_client_id, p_camera_secret_hash, p_token_hash, p_code_hash,
    p_expires_at, p_camera_owner_id, p_camera_owner_email
  )
  returning * into session;

  return session;
end;
$$;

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

  -- Null owners are legacy sessions: require a newly issued code.
  if found.camera_owner_id is null or found.camera_owner_id <> p_user_id then
    insert into public.pairing_attempts (viewer_user_id, session_id, succeeded)
    values (p_user_id, found.id, false);
    return query select 'account-mismatch'::text, null::public.pairing_sessions;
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

  if found.camera_owner_id is null or found.claimed_by is distinct from found.camera_owner_id then
    return query select 'account-mismatch'::text, found, null::public.devices, false;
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
    if cam.id is null or cam.registered_by is distinct from found.camera_owner_id then
      return query select 'account-mismatch'::text, found, null::public.devices, false;
      return;
    end if;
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
        device_token_hash, last_seen_at, registered_by
      ) values (
        resolved_home, found.camera_client_id,
        coalesce(
          nullif(left(coalesce(p_camera_name, ''), 64), ''),
          nullif(found.camera_name, ''),
          'Camera'
        ),
        'camera', coalesce(p_platform, ''), found.camera_id,
        p_device_token_hash, now(), found.camera_owner_id
      )
      returning * into cam;
      is_new := true;
    else
      if cam.registered_by is distinct from found.camera_owner_id then
        return query select 'account-mismatch'::text, found, null::public.devices, false;
        return;
      end if;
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

revoke execute on function public.pairing_open(text, text, text, text, text, text, timestamptz, uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.pairing_open(text, text, text, text, text, text, timestamptz, uuid, text, uuid, uuid) to service_role;
