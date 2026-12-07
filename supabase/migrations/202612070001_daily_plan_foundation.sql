-- The v0.2 application does not call this API. It is a private foundation
-- for an explicitly enabled canonical daily plan migration.
create table public.lock_daily_plans (
  owner uuid not null references public.lock_profiles(user_id) on delete cascade,
  day date not null,
  revision integer not null check (revision > 0),
  manifest jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (owner,day)
);
create table public.lock_daily_plan_receipts (
  owner uuid not null references public.lock_profiles(user_id) on delete cascade,
  mutation uuid not null,
  day date not null,
  manifest jsonb not null,
  revision integer not null check (revision > 0),
  received_at timestamptz not null default now(),
  primary key(owner,mutation)
);
alter table public.lock_daily_plans enable row level security;
alter table public.lock_daily_plan_receipts enable row level security;
revoke all on public.lock_daily_plans,public.lock_daily_plan_receipts from public,anon,authenticated;
grant select on public.lock_daily_plans to authenticated;
create policy lock_daily_plan_owner on public.lock_daily_plans for select to authenticated using (owner=(select auth.uid()));

create function public.lock_push_daily_plan(mutation_key uuid, base_revision integer, manifest_value jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  actor uuid := auth.uid();
  slot date;
  present public.lock_daily_plans;
  receipt public.lock_daily_plan_receipts;
  next_revision integer;
  policy jsonb;
  item jsonb;
  task_ids uuid[] := '{}'::uuid[];
  task_key uuid;
  committed timestamptz;
  closed timestamptz;
begin
  if actor is null or mutation_key is null or base_revision is null or base_revision < 0 then
    raise exception 'Authenticated daily plan mutation required';
  end if;
  if jsonb_typeof(manifest_value) is distinct from 'object'
     or octet_length(manifest_value::text)>125000
     or not (manifest_value ?& array['v','day','zone','committedAt','closedAt','kind','policy','commitments'])
     or manifest_value - array['v','day','zone','committedAt','closedAt','kind','policy','commitments'] <> '{}'::jsonb
     or manifest_value->'v' is distinct from '1'::jsonb
     or coalesce(manifest_value->>'day','') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(manifest_value->>'kind','') not in ('committed','rest')
     or not exists(select 1 from pg_timezone_names z where z.name=manifest_value->>'zone')
     or jsonb_typeof(manifest_value->'commitments') is distinct from 'array'
     or jsonb_typeof(manifest_value->'policy') is distinct from 'object' then
    raise exception 'Invalid daily plan manifest';
  end if;
  slot := (manifest_value->>'day')::date;
  if coalesce(manifest_value->>'committedAt','') !~ 'T.*Z$' or coalesce(manifest_value->>'closedAt','') !~ 'T.*Z$' then
    raise exception 'Daily plan boundaries must use UTC';
  end if;
  committed := (manifest_value->>'committedAt')::timestamptz;
  closed := (manifest_value->>'closedAt')::timestamptz;
  if committed>=closed or (closed at time zone (manifest_value->>'zone'))::date <> slot+1 then
    raise exception 'Invalid daily plan boundaries';
  end if;
  policy := manifest_value->'policy';
  if not (policy ?& array['version','penalty','cap','grace'])
     or policy - array['version','penalty','cap','grace'] <> '{}'::jsonb
     or policy->'version' is distinct from '1'::jsonb
     or coalesce(policy->>'penalty','') !~ '^\d{1,3}$'
     or coalesce(policy->>'cap','') !~ '^\d{1,3}$'
     or coalesce(policy->>'grace','') !~ '^\d{1,3}$' then
    raise exception 'Invalid daily plan policy';
  end if;
  if (policy->>'penalty')::int>100 or (policy->>'cap')::int>100
     or (policy->>'grace')::int not between 5 and 720 or jsonb_array_length(manifest_value->'commitments')>500 then
    raise exception 'Invalid daily plan limits';
  end if;
  for item in select value from jsonb_array_elements(manifest_value->'commitments') loop
    if jsonb_typeof(item) is distinct from 'object' or not (item ?& array['taskId','dueAt','checkTimes'])
       or item - array['taskId','dueAt','checkTimes'] <> '{}'::jsonb
       or coalesce(item->>'dueAt','') !~ 'T.*Z$' or jsonb_typeof(item->'checkTimes') is distinct from 'array' then
      raise exception 'Invalid commitment';
    end if;
    task_key := (item->>'taskId')::uuid;
    if task_key is null or task_key=any(task_ids) or (item->>'dueAt')::timestamptz>=closed
       or jsonb_array_length(item->'checkTimes')>2
       or exists(select 1 from jsonb_array_elements_text(item->'checkTimes') t(value)
           where value is null or value !~ 'T.*Z$' or value::timestamptz>=closed) then
      raise exception 'Invalid commitment bounds or duplicated task';
    end if;
    task_ids := array_append(task_ids,task_key);
  end loop;

  -- Lock both the idempotency key across different dates and the date between different clients.
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':daily-receipt:' || mutation_key::text,2));
  select * into receipt from public.lock_daily_plan_receipts where owner=actor and mutation=mutation_key;
  if found then
    if receipt.manifest<>manifest_value then raise exception 'Mutation already used for a different daily plan'; end if;
    return jsonb_build_object('state','accepted','revision',receipt.revision);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':daily-plan:' || slot::text,2));
  select * into present from public.lock_daily_plans where owner=actor and day=slot;
  if coalesce(present.revision,0)<>base_revision then
    return jsonb_build_object('state','conflict','revision',coalesce(present.revision,0),'manifest',present.manifest);
  end if;
  if present.revision is not null and present.manifest<>manifest_value
     and (present.manifest - 'kind' <> manifest_value - 'kind'
       or present.manifest->>'kind'<>'committed' or manifest_value->>'kind'<>'rest' or now()>=closed) then
    return jsonb_build_object('state','locked','revision',present.revision,'manifest',present.manifest);
  end if;
  perform lock_internal.quota(actor,'daily_plan_sync',128);
  next_revision := coalesce(present.revision,0)+1;
  insert into public.lock_daily_plans(owner,day,revision,manifest) values(actor,slot,next_revision,manifest_value)
    on conflict(owner,day) do update set revision=excluded.revision,manifest=excluded.manifest,updated_at=now();
  insert into public.lock_daily_plan_receipts(owner,mutation,day,manifest,revision) values(actor,mutation_key,slot,manifest_value,next_revision);
  return jsonb_build_object('state','accepted','revision',next_revision);
end
$$;
revoke all on function public.lock_push_daily_plan(uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.lock_push_daily_plan(uuid,integer,jsonb) to authenticated;
