-- All browser writes use authenticated RPCs. Only explicit summary fields are shared.
create table public.lock_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,28}$'),
  display_name text not null check (length(display_name) between 1 and 80),
  invite_code text unique not null default replace(gen_random_uuid()::text, '-', ''),
  zone text not null default 'UTC',
  alerts_enabled boolean not null default false,
  alert_threshold integer not null default 3 check (alert_threshold between 1 and 30),
  alert_after time not null default '12:00',
  quiet_start time not null default '22:00',
  quiet_end time not null default '08:00'
);
create table public.lock_friends (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references public.lock_profiles(user_id) on delete cascade,
  recipient uuid not null references public.lock_profiles(user_id) on delete cascade,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  check (requester <> recipient)
);
create unique index lock_friends_pair on public.lock_friends(least(requester,recipient), greatest(requester,recipient));
create index lock_friends_recipient on public.lock_friends(recipient);
create table public.lock_blocks (
  owner uuid not null references public.lock_profiles(user_id) on delete cascade,
  target uuid not null references public.lock_profiles(user_id) on delete cascade,
  primary key (owner,target), check (owner <> target)
);
create table public.lock_permissions (
  owner uuid not null references public.lock_profiles(user_id) on delete cascade,
  friend uuid not null references public.lock_profiles(user_id) on delete cascade,
  score boolean not null default false,
  count boolean not null default false,
  goal boolean not null default false,
  activity boolean not null default false,
  partner boolean not null default false,
  intervene boolean not null default false,
  muted boolean not null default false,
  primary key (owner,friend)
);
create table public.lock_summaries (
  owner uuid primary key references public.lock_profiles(user_id) on delete cascade,
  day date not null,
  score numeric check (score between 0 and 100),
  done integer not null check (done between 0 and 10000),
  total integer not null check (total between done and 10000),
  overdue integer not null check (overdue between 0 and 10000),
  resting boolean not null,
  updated_at timestamptz not null default now()
);
create table public.lock_goals (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.lock_profiles(user_id) on delete cascade,
  title text not null check (length(title) between 1 and 150),
  description text not null check (length(description) <= 1000),
  criteria text not null check (length(criteria) between 1 and 1000),
  kind text not null check (kind in ('Collaborative','First to finish','Complete by deadline','Consistency challenge')),
  starts timestamptz not null, deadline timestamptz not null,
  zone text not null, repeats text not null check (repeats in ('none','daily','weekly')),
  created_at timestamptz not null default now(),
  check (starts < deadline)
);
create table public.lock_goal_members (
  goal_id uuid not null references public.lock_goals(id) on delete cascade,
  member uuid not null references public.lock_profiles(user_id) on delete cascade,
  invited_by uuid not null references public.lock_profiles(user_id) on delete cascade,
  accepted_at timestamptz,
  primary key (goal_id,member)
);
create index lock_goal_members_member on public.lock_goal_members(member);
create table public.lock_goal_reports (
  goal_id uuid not null references public.lock_goals(id) on delete cascade,
  member uuid not null references public.lock_profiles(user_id) on delete cascade,
  receipt_id uuid not null,
  period date not null,
  reported_at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (goal_id,member,period), unique (member,receipt_id)
);
create table public.lock_inbox (
  id uuid primary key default gen_random_uuid(),
  recipient uuid not null references public.lock_profiles(user_id) on delete cascade,
  sender uuid not null references public.lock_profiles(user_id) on delete cascade,
  kind text not null check (kind in ('friend request','goal invite','goal finished','intervention','nudge')),
  subject uuid,
  dedupe text not null,
  at timestamptz not null default now(),
  read_at timestamptz,
  unique(recipient, dedupe)
);
create index lock_inbox_recipient on public.lock_inbox(recipient,at desc);
create table public.lock_task_records (
  owner uuid not null references public.lock_profiles(user_id) on delete cascade,
  id uuid not null, version integer not null check (version > 0),
  payload jsonb not null,
  updated_at timestamptz not null default now(), primary key(owner,id)
);
create table public.lock_sync_receipts (
  owner uuid not null references public.lock_profiles(user_id) on delete cascade,
  mutation uuid not null, record uuid not null, version integer not null,
  primary key(owner,mutation)
);
create table public.lock_request_quota (
  actor uuid not null references public.lock_profiles(user_id) on delete cascade,
  action text not null, bucket date not null default current_date, usage integer not null,
  primary key(actor,action,bucket)
);

alter table public.lock_profiles enable row level security;
alter table public.lock_friends enable row level security;
alter table public.lock_blocks enable row level security;
alter table public.lock_permissions enable row level security;
alter table public.lock_summaries enable row level security;
alter table public.lock_goals enable row level security;
alter table public.lock_goal_members enable row level security;
alter table public.lock_goal_reports enable row level security;
alter table public.lock_inbox enable row level security;
alter table public.lock_task_records enable row level security;
alter table public.lock_sync_receipts enable row level security;
alter table public.lock_request_quota enable row level security;
revoke all on public.lock_profiles, public.lock_friends, public.lock_blocks, public.lock_permissions, public.lock_summaries,
  public.lock_goals, public.lock_goal_members, public.lock_goal_reports, public.lock_inbox, public.lock_task_records,
  public.lock_sync_receipts, public.lock_request_quota from public, anon, authenticated;
grant select on public.lock_inbox, public.lock_task_records to authenticated;
create policy lock_inbox_owner on public.lock_inbox for select to authenticated using (recipient = (select auth.uid()));
create policy lock_task_owner on public.lock_task_records for select to authenticated using (owner = (select auth.uid()));
alter publication supabase_realtime add table public.lock_inbox, public.lock_task_records;

create schema if not exists lock_internal;
revoke all on schema lock_internal from public, anon, authenticated;

create function lock_internal.blocked(a uuid,b uuid) returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.lock_blocks where (owner=a and target=b) or (owner=b and target=a)) $$;

create function lock_internal.is_friend(a uuid,b uuid) returns boolean language sql stable security definer set search_path = ''
as $$
 select not lock_internal.blocked(a,b) and exists(
   select 1 from public.lock_friends where accepted_at is not null
   and least(requester,recipient)=least(a,b) and greatest(requester,recipient)=greatest(a,b))
$$;

create function lock_internal.quota(a uuid, action_name text, maximum integer) returns void language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
 insert into public.lock_request_quota(actor,action,usage) values(a,action_name,1)
 on conflict(actor,action,bucket) do update set usage=public.lock_request_quota.usage+1
 returning usage into n;
 if n>maximum then raise exception 'Daily action limit reached'; end if;
end
$$;

create function public.lock_profile(handle text, name text, timezone_name text) returns void language plpgsql security definer set search_path = ''
as $$
begin
 if auth.uid() is null then raise exception 'Sign in to continue'; end if;
 if not exists (select 1 from pg_timezone_names tz where tz.name=timezone_name) then raise exception 'Invalid timezone'; end if;
 insert into public.lock_profiles(user_id,username,display_name,zone) values(auth.uid(),lower(trim(handle)),trim(name),timezone_name)
 on conflict(user_id) do update set username=excluded.username,display_name=excluded.display_name,zone=excluded.zone;
end
$$;

create function public.lock_find(query text) returns table(user_id uuid,username text,display_name text) language plpgsql security definer set search_path = ''
as $$
begin
 perform lock_internal.quota(auth.uid(),'search',120);
 return query select p.user_id,p.username,p.display_name from public.lock_profiles p
 where (p.username=lower(trim(query)) or p.invite_code=lower(trim(query))) and p.user_id<>auth.uid()
 and not lock_internal.blocked(auth.uid(),p.user_id);
end
$$;

create function public.lock_friend(target_id uuid, operation text) returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); request_id uuid;
begin
 if actor is null or actor=target_id then raise exception 'Invalid friend'; end if;
 -- Serialize changes to one relationship, including blocks and revocations.
 perform pg_advisory_xact_lock(hashtextextended(least(actor,target_id)::text || greatest(actor,target_id)::text,0));
 if operation='request' then
   perform lock_internal.quota(actor,'request',25);
   if lock_internal.blocked(actor,target_id) then raise exception 'This user is unavailable'; end if;
   insert into public.lock_friends(requester,recipient) values(actor,target_id) on conflict do nothing returning id into request_id;
   if request_id is not null then
     insert into public.lock_inbox(recipient,sender,kind,subject,dedupe)
       values(target_id,actor,'friend request',request_id,'friend:' || request_id);
   end if;
 elsif operation='accept' then
   if lock_internal.blocked(actor,target_id) then raise exception 'This user is unavailable'; end if;
   update public.lock_friends set accepted_at=now() where requester=target_id and recipient=actor and accepted_at is null;
   if not found then raise exception 'No pending request'; end if;
 elsif operation in ('decline','remove','block') then
   if operation='block' then insert into public.lock_blocks(owner,target) values(actor,target_id) on conflict do nothing; end if;
   delete from public.lock_friends where least(requester,recipient)=least(actor,target_id)
     and greatest(requester,recipient)=greatest(actor,target_id)
     and (operation <> 'decline' or (recipient=actor and accepted_at is null));
   if found or operation='block' then
     delete from public.lock_permissions where (owner=actor and friend=target_id) or (owner=target_id and friend=actor);
     delete from public.lock_inbox where (recipient=actor and sender=target_id) or (recipient=target_id and sender=actor);
   end if;
 elsif operation='unblock' then
   delete from public.lock_blocks where owner=actor and target=target_id;
 else raise exception 'Unsupported friend action';
 end if;
end
$$;

create function public.lock_permission(target_id uuid, setting text, enabled boolean) returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
 perform pg_advisory_xact_lock(hashtextextended(least(actor,target_id)::text || greatest(actor,target_id)::text,0));
 if actor is null or not lock_internal.is_friend(actor,target_id) then raise exception 'An accepted friendship is required'; end if;
 if setting not in ('score','count','goal','activity','partner','intervene','muted') then raise exception 'Invalid permission'; end if;
 insert into public.lock_permissions(owner,friend) values(actor,target_id) on conflict do nothing;
 execute format('update public.lock_permissions set %I=$1 where owner=$2 and friend=$3', setting) using enabled,actor,target_id;
 if not enabled and setting in ('partner','intervene') then
   delete from public.lock_inbox where kind in ('intervention','nudge') and
     ((recipient=actor and sender=target_id) or (recipient=target_id and sender=actor));
 end if;
end
$$;

create function public.lock_alert_settings(enabled boolean, threshold integer, earliest time, quiet_from time, quiet_to time)
returns void language sql security definer set search_path = ''
as $$
 update public.lock_profiles set alerts_enabled=enabled, alert_threshold=threshold, alert_after=earliest,
 quiet_start=quiet_from, quiet_end=quiet_to where user_id=auth.uid();
 delete from public.lock_inbox where not enabled and sender=auth.uid() and kind='intervention';
$$;

create function lock_internal.awake(p public.lock_profiles) returns boolean language sql stable set search_path = ''
as $$
 select case when p.quiet_start < p.quiet_end then (now() at time zone p.zone)::time not between p.quiet_start and p.quiet_end
 when p.quiet_start > p.quiet_end then (now() at time zone p.zone)::time between p.quiet_end and p.quiet_start
 else false end
$$;

create function public.lock_publish(local_day date, daily_score numeric, completed integer, committed integer, missed integer, rest_day boolean, observed_at timestamptz)
returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); self public.lock_profiles; other uuid;
begin
 select * into self from public.lock_profiles where user_id=actor;
 if not found then raise exception 'Create a profile first'; end if;
 if observed_at < now()-interval '5 minutes' or observed_at > now()+interval '2 minutes' or local_day<>(now() at time zone self.zone)::date then
   raise exception 'Only current local data can be shared';
 end if;
 if not exists (select 1 from public.lock_permissions p where p.owner=actor and (p.score or p.count or p.activity or (p.intervene and p.partner))) then return; end if;
 if exists (select 1 from public.lock_summaries where owner=actor and updated_at > now()-interval '45 seconds'
   and day=local_day and score is not distinct from daily_score and done=completed and total=committed and overdue=missed and resting=rest_day) then return; end if;
 perform lock_internal.quota(actor,'publish',2500);
 insert into public.lock_summaries(owner,day,score,done,total,overdue,resting) values(actor,local_day,daily_score,completed,committed,missed,rest_day)
 on conflict(owner) do update set day=excluded.day,score=excluded.score,done=excluded.done,total=excluded.total,
     overdue=excluded.overdue,resting=excluded.resting,updated_at=now();
 if self.alerts_enabled and not rest_day and daily_score is not null and missed>=self.alert_threshold
   and (now() at time zone self.zone)::time>=self.alert_after and lock_internal.awake(self) then
   for other in select p.friend from public.lock_permissions p
     join public.lock_permissions r on r.owner=p.friend and r.friend=actor
     join public.lock_profiles profile on profile.user_id=p.friend
     where p.owner=actor and p.partner and p.intervene and r.partner and r.intervene and not r.muted and lock_internal.awake(profile)
       and lock_internal.is_friend(actor,p.friend)
   loop
     insert into public.lock_inbox(recipient,sender,kind,dedupe)
       values(other,actor,'intervention','intervention:' || actor || ':' || local_day) on conflict do nothing;
   end loop;
 end if;
end
$$;

create function public.lock_nudge(target_id uuid) returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); target public.lock_profiles;
begin
 if not lock_internal.is_friend(actor,target_id) then raise exception 'An accepted friendship is required'; end if;
 select * into target from public.lock_profiles where user_id=target_id;
 if not target.alerts_enabled or not lock_internal.awake(target)
 or not exists(select 1 from public.lock_permissions p join public.lock_permissions r on r.owner=p.friend and r.friend=p.owner
 where p.owner=actor and p.friend=target_id and p.partner and p.intervene and r.partner and r.intervene and not r.muted)
 then raise exception 'This friend has not enabled nudges right now'; end if;
 if not exists(select 1 from public.lock_summaries s where s.owner=target_id and not s.resting and s.updated_at > now()-interval '15 minutes'
   and s.day=(now() at time zone target.zone)::date)
 then raise exception 'This friend does not have a current check-in status'; end if;
 perform lock_internal.quota(actor,'nudge',10);
 insert into public.lock_inbox(recipient,sender,kind,dedupe) values(target_id,actor,'nudge','nudge:' || actor || ':' || current_date) on conflict do nothing;
end
$$;

create function public.lock_create_goal(title_value text, description_value text, criteria_value text, kind_value text,
  starts_value timestamptz, deadline_value timestamptz, zone_value text, repeats_value text, invitees uuid[])
returns uuid language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); goal uuid; invitee uuid;
begin
 if actor is null or coalesce(cardinality(invitees),0) not between 1 and 12 then raise exception 'Choose one to twelve friends'; end if;
 if not exists(select 1 from pg_timezone_names where name=zone_value) then raise exception 'Invalid timezone'; end if;
 if kind_value<>'Collaborative' and concat_ws(' ',title_value,description_value,criteria_value) ~*
   '(weight[ -]loss|lose (more )?weight|lose [0-9]+ ?(lbs?|kg|pounds?)|under [0-9]+ calories|fewest calories|least (food|calories)|longest fast|exercise without (rest|breaks))'
 then raise exception 'Choose a competition that avoids weight loss, food restriction, and exercise without rest'; end if;
 perform lock_internal.quota(actor,'goals',12);
 insert into public.lock_goals(owner,title,description,criteria,kind,starts,deadline,zone,repeats)
 values(actor,trim(title_value),trim(description_value),trim(criteria_value),kind_value,starts_value,deadline_value,zone_value,repeats_value) returning id into goal;
 insert into public.lock_goal_members(goal_id,member,invited_by,accepted_at) values(goal,actor,actor,now());
 for invitee in select distinct unnest(invitees) loop
   if not lock_internal.is_friend(actor,invitee) then raise exception 'Only accepted friends can be invited'; end if;
   insert into public.lock_goal_members(goal_id,member,invited_by) values(goal,invitee,actor);
   if not exists(select 1 from public.lock_permissions where owner=invitee and friend=actor and muted) then
     insert into public.lock_inbox(recipient,sender,kind,subject,dedupe) values(invitee,actor,'goal invite',goal,'goal:' || goal);
   end if;
 end loop;
 return goal;
end
$$;

create function public.lock_goal_invite(goal_key uuid, accept boolean) returns void language plpgsql security definer set search_path = ''
as $$
begin
 if accept then
   update public.lock_goal_members m set accepted_at=now()
   where m.goal_id=goal_key and m.member=auth.uid() and m.accepted_at is null and lock_internal.is_friend(auth.uid(),m.invited_by);
 else
   delete from public.lock_goal_members m where m.goal_id=goal_key and m.member=auth.uid() and m.member<>m.invited_by;
 end if;
 if not found then raise exception 'This invitation or membership is unavailable'; end if;
end
$$;

create function public.lock_goal_report(goal_key uuid, mutation_key uuid, reported timestamptz) returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); goal public.lock_goals; slot date; inserted integer;
begin
 select g.* into goal from public.lock_goals g join public.lock_goal_members m on m.goal_id=g.id
 where g.id=goal_key and m.member=actor and m.accepted_at is not null and not lock_internal.blocked(actor,g.owner);
 if not found then raise exception 'Accepted goal membership is required'; end if;
 if exists(select 1 from public.lock_goal_reports where member=actor and receipt_id=mutation_key) then return; end if;
 if reported < goal.starts or reported > goal.deadline or reported > now()+interval '2 minutes' or now()>goal.deadline+interval '7 days'
 then raise exception 'Completion time is outside the accepted reporting window'; end if;
 slot := case goal.repeats when 'daily' then (reported at time zone goal.zone)::date
 when 'weekly' then date_trunc('week',reported at time zone goal.zone)::date else (goal.starts at time zone goal.zone)::date end;
 insert into public.lock_goal_reports(goal_id,member,receipt_id,period,reported_at)
 values(goal_key,actor,mutation_key,slot,reported) on conflict do nothing;
 get diagnostics inserted = row_count;
 if inserted>0 then
   insert into public.lock_inbox(recipient,sender,kind,subject,dedupe)
   select m.member,actor,'goal finished',goal_key,'finish:' || goal_key || ':' || actor || ':' || slot
   from public.lock_goal_members m join public.lock_permissions p on p.owner=actor and p.friend=m.member and p.goal
   where m.goal_id=goal_key and m.accepted_at is not null and lock_internal.is_friend(actor,m.member)
     and not exists(select 1 from public.lock_permissions where owner=m.member and friend=actor and muted)
   on conflict do nothing;
 end if;
end
$$;

create function public.lock_social() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
 if actor is null then raise exception 'Sign in to continue'; end if;
 return jsonb_build_object(
 'profile',(select to_jsonb(p) from public.lock_profiles p where p.user_id=actor),
 'blocked',coalesce((select jsonb_agg(jsonb_build_object('id',p.user_id,'name',p.display_name)) from public.lock_blocks b
   join public.lock_profiles p on p.user_id=b.target where b.owner=actor),'[]'::jsonb),
 'friends',coalesce((select jsonb_agg(jsonb_build_object(
   'id',p.user_id,'name',p.display_name,'username',p.username,
   'state',case when f.accepted_at is not null then 'accepted' when f.recipient=actor then 'incoming' else 'outgoing' end,
   'permissions',coalesce(to_jsonb(own)-'owner'-'friend','{}'::jsonb),
   'score',case when permitted.score and not s.resting then s.score end,
   'done',case when permitted.count and not s.resting then s.done end,
   'total',case when permitted.count and not s.resting then s.total end,
   'updated_at',case when permitted.score or permitted.count or permitted.activity then s.updated_at end
 )) from public.lock_friends f join public.lock_profiles p on p.user_id=case when f.requester=actor then f.recipient else f.requester end
 left join public.lock_permissions own on own.owner=actor and own.friend=p.user_id and f.accepted_at is not null
 left join public.lock_permissions permitted on permitted.owner=p.user_id and permitted.friend=actor and f.accepted_at is not null
 left join public.lock_summaries s on s.owner=p.user_id
 where actor in (f.requester,f.recipient) and not lock_internal.blocked(actor,p.user_id)),'[]'::jsonb),
 'goals',coalesce((select jsonb_agg((to_jsonb(g)-'created_at') || jsonb_build_object(
   'accepted',own.accepted_at is not null,
   'participants',case when own.accepted_at is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
     'id',p.user_id,'name',p.display_name,'accepted',m.accepted_at is not null))
     from public.lock_goal_members m join public.lock_profiles p on p.user_id=m.member
     where m.goal_id=g.id and not lock_internal.blocked(actor,m.member)),'[]'::jsonb) end,
   'reports',case when own.accepted_at is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(r)-'receipt_id' order by r.received_at)
     from public.lock_goal_reports r where r.goal_id=g.id and (r.member=actor or
       (lock_internal.is_friend(actor,r.member) and exists(select 1 from public.lock_permissions where owner=r.member and friend=actor and goal)))),'[]'::jsonb) end
 )) from public.lock_goals g join public.lock_goal_members own on own.goal_id=g.id and own.member=actor
 where not lock_internal.blocked(actor,g.owner)),'[]'::jsonb),
 'inbox',coalesce((select jsonb_agg(to_jsonb(i) order by at desc) from (
   select n.id,n.kind,n.subject,n.at,n.read_at,p.display_name as sender
   from public.lock_inbox n join public.lock_profiles p on p.user_id=n.sender
   where n.recipient=actor and not lock_internal.blocked(actor,n.sender) order by n.at desc limit 50
 ) i),'[]'::jsonb)
 );
end
$$;

create function public.lock_read_inbox() returns void language sql security definer set search_path = ''
as $$ update public.lock_inbox set read_at=now() where recipient=auth.uid() and read_at is null $$;

create function public.lock_push_task(mutation_id uuid, task_id uuid, base_version integer, record_payload jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); actual public.lock_task_records; used integer;
begin
 if actor is null then raise exception 'Sign in to continue'; end if;
 if record_payload->>'id' is distinct from task_id::text or octet_length(record_payload::text)>16000 or base_version<0
 or jsonb_typeof(record_payload) is distinct from 'object'
 or not (record_payload ?& array['title','description','criteria','category','priority','day','start','due','estimate','scored',
     'checkpoint','deadlineCheck','subtasks','recurrence','status','completedAt','completionNotes','deletedAt','order','seriesId'])
 or length(trim(record_payload->>'title')) not between 1 and 150
 or length(trim(record_payload->>'category')) not between 1 and 150
 or jsonb_typeof(record_payload->'scored') is distinct from 'boolean'
 or jsonb_typeof(record_payload->'estimate') is distinct from 'number'
 or jsonb_typeof(record_payload->'subtasks') is distinct from 'array'
 or (record_payload->>'priority') not in ('Low','Normal','High')
 or (record_payload->>'status') not in ('Planned','In progress','Completed','Rescheduled','Excused','Cancelled')
 or (record_payload->>'recurrence') not in ('none','daily','weekdays','weekly')
 or (record_payload->>'day') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 or exists(select 1 from jsonb_object_keys(record_payload) k where k not in
 ('id','title','description','criteria','category','priority','day','start','due','estimate','scored','checkpoint','deadlineCheck','subtasks','recurrence','status','completedAt','completionNotes','deletedAt','order','seriesId'))
 then raise exception 'Invalid task record'; end if;
 if jsonb_array_length(record_payload->'subtasks')>40 or (record_payload->>'estimate')::numeric not between 1 and 1440 then
   raise exception 'Invalid task estimate or subtasks';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text || task_id::text,1));
 select version into used from public.lock_sync_receipts where owner=actor and mutation=mutation_id and record=task_id;
 if found then return jsonb_build_object('state','accepted','version',used); end if;
 select * into actual from public.lock_task_records where owner=actor and id=task_id;
 if coalesce(actual.version,0)<>base_version then
   return jsonb_build_object('state','conflict','version',coalesce(actual.version,0),'payload',actual.payload);
 end if;
 perform lock_internal.quota(actor,'task_sync',10000);
 insert into public.lock_task_records(owner,id,version,payload) values(actor,task_id,base_version+1,record_payload)
 on conflict(owner,id) do update set version=excluded.version,payload=excluded.payload,updated_at=now();
 insert into public.lock_sync_receipts(owner,mutation,record,version) values(actor,mutation_id,task_id,base_version+1);
 return jsonb_build_object('state','accepted','version',base_version+1);
end
$$;

create function public.lock_delete_account() returns void language plpgsql security definer set search_path = ''
as $$
begin
 if auth.uid() is null then raise exception 'Sign in to continue'; end if;
 delete from auth.users where id=auth.uid();
end
$$;

revoke all on all functions in schema lock_internal from public, anon, authenticated;
do $$
declare entry record;
begin
 for entry in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
              where n.nspname='public' and left(p.proname,5)='lock_' loop
   execute format('revoke all on function %s from public, anon, authenticated', entry.signature);
   execute format('grant execute on function %s to authenticated', entry.signature);
 end loop;
end
$$;
