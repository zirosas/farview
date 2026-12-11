-- Run after both migrations against a disposable Supabase-compatible database.
-- All test data is rolled back.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  home uuid;
  s public.pairing_sessions;
  cam public.devices;
  outcome text;
  approved record;
begin
  insert into auth.users (id) values (owner_id), (other_id);
  select home_id into home from public.home_members where user_id = owner_id;
  -- Even another member of the same home must not pair as the owner.
  insert into public.home_members (home_id, user_id) values (home, other_id);

  select * into s from public.pairing_open(
    'cam-accounttest', 'dev-accounttest', 'Test camera', 'local-secret-hash',
    'test-token-hash', 'test-code-hash', now() + interval '5 minutes',
    owner_id, 'owner@example.test'
  );
  select result into outcome from public.pairing_claim('test-token-hash', 'unused', other_id, 'Owner');
  if outcome <> 'account-mismatch' then raise exception 'Cross-account claim accepted: %', outcome; end if;
  if (select status from public.pairing_sessions where id = s.id) <> 'waiting' then
    raise exception 'Rejected claim changed the session';
  end if;

  select result into outcome from public.pairing_claim('test-token-hash', 'unused', owner_id, 'My viewer');
  if outcome <> 'ok' then raise exception 'Same-account claim rejected: %', outcome; end if;

  -- Approval must independently reject a mismatched claimant (defense in depth).
  update public.pairing_sessions set claimed_by = other_id where id = s.id;
  select result into outcome from public.pairing_approve(s.id, 'device-token-hash', 'android');
  if outcome <> 'account-mismatch' then raise exception 'Cross-account approval accepted'; end if;
  update public.pairing_sessions set claimed_by = owner_id where id = s.id;
  select * into approved from public.pairing_approve(s.id, 'device-token-hash', 'android');
  cam := approved.device;
  if approved.result <> 'ok' or not approved.issued_token or cam.registered_by <> owner_id then
    raise exception 'Camera owner/credential not recorded correctly';
  end if;
  if (select id from public.camera_device_for_token(cam.id, 'device-token-hash')) is distinct from cam.id then
    raise exception 'Registered camera cannot authenticate';
  end if;

  begin
    perform public.pairing_open(
      cam.camera_id, cam.client_id, cam.name, null, 'new-token', 'new-code',
      now() + interval '5 minutes', other_id, 'other@example.test', home, cam.id
    );
    raise exception 'Wrong owner opened registered-camera session';
  exception when raise_exception then
    if sqlerrm <> 'account-mismatch' then raise; end if;
  end;

  -- Deleting registration revokes the old device token.
  delete from public.devices where id = cam.id;
  if (select id from public.camera_device_for_token(cam.id, 'device-token-hash')) is not null then
    raise exception 'Removed camera token is still valid';
  end if;

  -- A transfer requires a fresh signed-in registration under the new account.
  select * into s from public.pairing_open(
    'cam-accounttest', 'dev-accounttest', 'Transferred camera', 'local-secret-hash',
    'transfer-token', 'transfer-code', now() + interval '5 minutes', other_id, 'other@example.test'
  );
  select result into outcome from public.pairing_claim('transfer-token', 'unused', owner_id, 'Previous owner');
  if outcome <> 'account-mismatch' then raise exception 'Previous owner claimed transferred camera'; end if;
  select result into outcome from public.pairing_claim('transfer-token', 'unused', other_id, 'New owner');
  if outcome <> 'ok' then raise exception 'New owner could not claim transferred camera'; end if;
  select * into approved from public.pairing_approve(s.id, 'new-device-hash', 'android');
  cam := approved.device;
  if approved.result <> 'ok' or cam.registered_by <> other_id then raise exception 'Transfer failed'; end if;

  select * into s from public.pairing_open(
    'cam-expirytest', 'dev-expirytest', 'Expired camera', 'secret',
    'expired-token', 'expired-code', now() - interval '1 second', owner_id, 'owner@example.test'
  );
  select result into outcome from public.pairing_claim('expired-token', 'unused', owner_id, 'Owner');
  if outcome <> 'expired' then raise exception 'Expired code accepted'; end if;

  -- Legacy/unbound codes cannot be claimed even if manually left waiting.
  update public.pairing_sessions set camera_owner_id = null, status = 'waiting', expires_at = now() + interval '5 minutes' where id = s.id;
  select result into outcome from public.pairing_claim('expired-token', 'unused', owner_id, 'Owner');
  if outcome <> 'account-mismatch' then raise exception 'Unbound legacy code accepted'; end if;

  if has_function_privilege('authenticated', 'public.pairing_open(text,text,text,text,text,text,timestamptz,uuid,text,uuid,uuid)', 'execute') then
    raise exception 'Client can call pairing_open directly';
  end if;
end;
$$;
rollback;
