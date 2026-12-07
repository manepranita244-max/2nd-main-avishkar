create table if not exists public.authorized_users (
    email text primary key check (email = lower(email)),
    role text not null default 'user' check (role in ('admin', 'user')),
    created_at timestamptz not null default now()
);

create table if not exists public.monitoring_sessions (
    id text primary key,
    owner_id uuid not null references auth.users(id) on delete cascade,
    owner_email text not null,
    source_kind text not null,
    model text not null,
    admin_note text not null default '',
    status text not null default 'running' check (status in ('running', 'completed', 'interrupted')),
    started_at timestamptz not null default now(),
    ended_at timestamptz,
    total_frames bigint not null default 0,
    anomaly_count bigint not null default 0,
    peak_people_count integer not null default 0
);

alter table public.monitoring_sessions
    add column if not exists admin_note text not null default '';

create index if not exists monitoring_sessions_owner_started_idx
    on public.monitoring_sessions (owner_id, started_at desc);

create table if not exists public.admin_audit_log (
    id bigint generated always as identity primary key,
    entity_type text not null check (entity_type in ('authorized_user', 'monitoring_session')),
    entity_id text not null,
    action text not null,
    actor_email text not null,
    changes jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_created_idx
    on public.admin_audit_log (created_at desc);

create or replace function public.audit_monitoring_session_changes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    actor_email text;
    audit_action text;
    audit_entity_id text;
    change_data jsonb;
begin
    if tg_op = 'INSERT' then
        audit_action := 'create';
        audit_entity_id := new.id;
        actor_email := new.owner_email;
        change_data := jsonb_build_object('after', to_jsonb(new));
    elsif tg_op = 'UPDATE' then
        audit_action := case
            when old.admin_note is distinct from new.admin_note then 'update_note'
            else 'update'
        end;
        audit_entity_id := new.id;
        actor_email := coalesce(
            nullif(current_setting('app.admin_actor_email', true), ''),
            new.owner_email
        );
        change_data := jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new));
    else
        audit_action := 'delete';
        audit_entity_id := old.id;
        actor_email := coalesce(
            nullif(current_setting('app.admin_actor_email', true), ''),
            old.owner_email
        );
        change_data := jsonb_build_object('before', to_jsonb(old), 'after', null);
    end if;

    insert into public.admin_audit_log (entity_type, entity_id, action, actor_email, changes)
    values ('monitoring_session', audit_entity_id, audit_action, actor_email, change_data);
    if tg_op = 'DELETE' then
        return old;
    end if;
    return new;
end;
$$;

drop trigger if exists monitoring_sessions_admin_audit on public.monitoring_sessions;
create trigger monitoring_sessions_admin_audit
    after insert or update or delete on public.monitoring_sessions
    for each row execute function public.audit_monitoring_session_changes();

revoke all on function public.audit_monitoring_session_changes() from public, anon, authenticated;
grant execute on function public.audit_monitoring_session_changes() to service_role;

create table if not exists public.frame_metrics (
    id bigint generated always as identity primary key,
    session_id text not null references public.monitoring_sessions(id) on delete cascade,
    frame_idx bigint not null,
    recorded_at timestamptz not null default now(),
    people_count integer not null default 0,
    mean_magnitude double precision not null default 0,
    motion_std double precision not null default 0,
    direction_entropy double precision not null default 0,
    processing_fps double precision not null default 0,
    latency_ms double precision not null default 0
);

create index if not exists frame_metrics_session_frame_idx
    on public.frame_metrics (session_id, frame_idx);

create table if not exists public.anomaly_events (
    id bigint generated always as identity primary key,
    session_id text not null references public.monitoring_sessions(id) on delete cascade,
    owner_id uuid not null references auth.users(id) on delete cascade,
    frame_idx bigint not null,
    detected_at timestamptz not null default now(),
    type text not null,
    label text not null,
    score double precision not null,
    detail text,
    track_ids jsonb,
    region jsonb
);

create index if not exists anomaly_events_session_frame_idx
    on public.anomaly_events (session_id, frame_idx desc);
create index if not exists anomaly_events_owner_detected_idx
    on public.anomaly_events (owner_id, detected_at desc);

alter table public.authorized_users enable row level security;
alter table public.monitoring_sessions enable row level security;
alter table public.admin_audit_log enable row level security;
alter table public.frame_metrics enable row level security;
alter table public.anomaly_events enable row level security;

revoke all on public.authorized_users, public.monitoring_sessions, public.admin_audit_log,
    public.frame_metrics, public.anomaly_events from anon, authenticated;
grant all on public.authorized_users, public.monitoring_sessions, public.admin_audit_log,
    public.frame_metrics, public.anomaly_events to service_role;
grant usage, select on all sequences in schema public to service_role;

create or replace function public.admin_manage_authorized_user(
    p_action text,
    p_email text,
    p_role text,
    p_actor_email text,
    p_bootstrap_email text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    target public.authorized_users%rowtype;
    updated public.authorized_users%rowtype;
    remaining_admins integer;
begin
    if p_action not in ('create', 'update_role', 'revoke') then
        return jsonb_build_object('error', 'invalid_action');
    end if;
    if p_action in ('create', 'update_role') and p_role not in ('admin', 'user') then
        return jsonb_build_object('error', 'invalid_role');
    end if;
    if p_email = nullif(p_bootstrap_email, '') then
        return jsonb_build_object('error', 'protected_account');
    end if;
    if p_action in ('update_role', 'revoke') and p_email = p_actor_email then
        return jsonb_build_object('error', 'self_change_not_allowed');
    end if;
    perform pg_advisory_xact_lock(hashtext('authorized-user-admin-change'));

    if p_action = 'create' then
        insert into public.authorized_users (email, role)
        values (p_email, p_role)
        on conflict (email) do nothing
        returning * into target;
        if not found then
            return jsonb_build_object('error', 'already_authorized');
        end if;
        insert into public.admin_audit_log (entity_type, entity_id, action, actor_email, changes)
        values (
            'authorized_user', p_email, 'create', p_actor_email,
            jsonb_build_object('before', null, 'after', to_jsonb(target))
        );
        return jsonb_build_object('user', to_jsonb(target));
    end if;

    select * into target
    from public.authorized_users
    where email = p_email
    for update;
    if not found then
        return jsonb_build_object('error', 'not_found');
    end if;

    if p_action = 'revoke' then
        if target.role = 'admin' then
            select count(*) into remaining_admins
            from public.authorized_users
            where role = 'admin' and email <> p_email;
            if remaining_admins = 0 then
                return jsonb_build_object('error', 'last_admin');
            end if;
        end if;
        insert into public.admin_audit_log (entity_type, entity_id, action, actor_email, changes)
        values (
            'authorized_user', p_email, 'revoke', p_actor_email,
            jsonb_build_object('before', to_jsonb(target), 'after', null)
        );
        delete from public.authorized_users where email = p_email;
        return jsonb_build_object('email', p_email, 'authorized', false);
    end if;

    if target.role = p_role then
        return jsonb_build_object('user', to_jsonb(target), 'unchanged', true);
    end if;
    if target.role = 'admin' and p_role = 'user' then
        select count(*) into remaining_admins
        from public.authorized_users
        where role = 'admin' and email <> p_email;
        if remaining_admins = 0 then
            return jsonb_build_object('error', 'last_admin');
        end if;
    end if;
    update public.authorized_users set role = p_role
    where email = p_email
    returning * into updated;
    insert into public.admin_audit_log (entity_type, entity_id, action, actor_email, changes)
    values (
        'authorized_user', p_email, 'update_role', p_actor_email,
        jsonb_build_object(
            'before', jsonb_build_object('role', target.role),
            'after', jsonb_build_object('role', updated.role)
        )
    );
    return jsonb_build_object('user', to_jsonb(updated));
end;
$$;

create or replace function public.admin_update_session_note(
    p_session_id text,
    p_note text,
    p_actor_email text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    target public.monitoring_sessions%rowtype;
    updated public.monitoring_sessions%rowtype;
begin
    if length(p_note) > 2000 then
        return jsonb_build_object('error', 'note_too_long');
    end if;
    select * into target
    from public.monitoring_sessions
    where id = p_session_id
    for update;
    if not found then
        return jsonb_build_object('error', 'not_found');
    end if;
    if target.admin_note = p_note then
        return jsonb_build_object('session', to_jsonb(target), 'unchanged', true);
    end if;
    perform set_config('app.admin_actor_email', p_actor_email, true);
    update public.monitoring_sessions set admin_note = p_note
    where id = p_session_id
    returning * into updated;
    return jsonb_build_object('session', to_jsonb(updated));
end;
$$;

create or replace function public.admin_delete_monitoring_session(
    p_session_id text,
    p_actor_email text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    target public.monitoring_sessions%rowtype;
begin
    select * into target
    from public.monitoring_sessions
    where id = p_session_id
    for update;
    if not found then
        return jsonb_build_object('error', 'not_found');
    end if;
    if target.status = 'running' then
        return jsonb_build_object('error', 'active_session');
    end if;
    perform set_config('app.admin_actor_email', p_actor_email, true);
    delete from public.monitoring_sessions where id = p_session_id;
    return jsonb_build_object('id', p_session_id, 'deleted', true);
end;
$$;

revoke all on function public.admin_manage_authorized_user(text, text, text, text, text)
    from public, anon, authenticated;
revoke all on function public.admin_update_session_note(text, text, text)
    from public, anon, authenticated;
revoke all on function public.admin_delete_monitoring_session(text, text)
    from public, anon, authenticated;
grant execute on function public.admin_manage_authorized_user(text, text, text, text, text)
    to service_role;
grant execute on function public.admin_update_session_note(text, text, text)
    to service_role;
grant execute on function public.admin_delete_monitoring_session(text, text)
    to service_role;
