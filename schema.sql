-- STICKMAN MMA – OCTAGON FIGHT
-- Tạo bảng profiles, rooms, match_results, RLS chặt chẽ và RPC chống phòng đầy / người thứ 3.

create extension if not exists pgcrypto;

-- 1. PROFILES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'FIGHTER' check (char_length(display_name) between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. ROOMS
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null references auth.users(id) on delete cascade,
  host_name text not null default 'HOST' check (char_length(host_name) between 1 and 20),
  guest_id uuid references auth.users(id) on delete set null,
  guest_name text check (guest_name is null or char_length(guest_name) between 1 and 20),
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'finished', 'closed')),
  host_ready boolean not null default false,
  guest_ready boolean not null default false,
  settings jsonb not null default '{"rtime": 60, "rounds": 3}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rooms_host_ne_guest check (guest_id is null or guest_id <> host_id)
);

create index if not exists idx_rooms_code on public.rooms(code);

-- 3. MATCH RESULTS
create table if not exists public.match_results (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  room_code text not null,
  match_seq integer not null default 1,
  host_id uuid not null references auth.users(id) on delete cascade,
  guest_id uuid not null references auth.users(id) on delete cascade,
  host_name text not null,
  guest_name text not null,
  winner_id uuid references auth.users(id) on delete set null,
  winner_side text not null check (winner_side in ('host', 'guest', 'draw')),
  method text not null,
  rounds_played integer not null default 1,
  host_hp integer not null default 0,
  guest_hp integer not null default 0,
  created_at timestamptz not null default now(),
  unique (room_id, match_seq)
);

create index if not exists idx_match_results_room on public.match_results(room_id, match_seq);

-- Trigger cập nhật updated_at
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated on public.profiles;
create trigger trg_profiles_updated
  before update on public.profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_rooms_updated on public.rooms;
create trigger trg_rooms_updated
  before update on public.rooms
  for each row execute function public.touch_updated_at();

-- Bảo vệ quyền sửa cột trong bảng rooms (Guest chỉ được sửa guest_ready / guest_name)
create or replace function public.guard_room_update()
returns trigger language plpgsql as $$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if auth.uid() is null then
    return new;
  end if;
  if new.host_id <> old.host_id or new.code <> old.code then
    raise exception 'Không được thay đổi chủ phòng hoặc mã phòng.';
  end if;
  if auth.uid() = old.guest_id then
    if new.host_ready <> old.host_ready
       or new.status <> old.status
       or new.settings <> old.settings
       or new.guest_id is distinct from old.guest_id then
      raise exception 'Guest chỉ được cập nhật trạng thái sẵn sàng của mình.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rooms_guard on public.rooms;
create trigger trg_rooms_guard
  before update on public.rooms
  for each row execute function public.guard_room_update();

-- ============================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.match_results enable row level security;

-- PROFILES: chỉ đọc/ghi hồ sơ của chính mình
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ROOMS: người ngoài phòng KHÔNG thể đọc hay sửa
drop policy if exists "rooms_select_member" on public.rooms;
create policy "rooms_select_member" on public.rooms
  for select to authenticated
  using (auth.uid() = host_id or auth.uid() = guest_id);

drop policy if exists "rooms_insert_host" on public.rooms;
create policy "rooms_insert_host" on public.rooms
  for insert to authenticated
  with check (auth.uid() = host_id and guest_id is null);

drop policy if exists "rooms_update_member" on public.rooms;
create policy "rooms_update_member" on public.rooms
  for update to authenticated
  using (auth.uid() = host_id or auth.uid() = guest_id)
  with check (auth.uid() = host_id or auth.uid() = guest_id);

-- MATCH RESULTS: chỉ thành viên phòng được đọc, chỉ Host được ghi kết quả
drop policy if exists "results_select_member" on public.match_results;
create policy "results_select_member" on public.match_results
  for select to authenticated
  using (auth.uid() = host_id or auth.uid() = guest_id);

drop policy if exists "results_insert_host" on public.match_results;
create policy "results_insert_host" on public.match_results
  for insert to authenticated
  with check (auth.uid() = host_id);

drop policy if exists "results_update_host" on public.match_results;
create policy "results_update_host" on public.match_results
  for update to authenticated
  using (auth.uid() = host_id)
  with check (auth.uid() = host_id);

-- ============================================================
-- RPC: JOIN ROOM & LEAVE ROOM (atomic, khóa hàng chống 2 người cùng vào)
-- ============================================================
create or replace function public.join_room_by_code(
  p_code text,
  p_guest_name text default 'FIGHTER'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := left(coalesce(nullif(trim(p_guest_name), ''), 'FIGHTER'), 20);
  v_room public.rooms%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'UNAUTHENTICATED');
  end if;

  select * into v_room
  from public.rooms
  where code = v_code
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'INVALID_CODE');
  end if;

  if v_room.status = 'closed' then
    return jsonb_build_object('ok', false, 'error', 'ROOM_CLOSED');
  end if;

  -- Reconnect nếu chính Host hoặc Guest quay lại phòng
  if v_room.host_id = v_uid then
    update public.rooms set host_name = v_name where id = v_room.id returning * into v_room;
    return jsonb_build_object('ok', true, 'role', 'host', 'room', to_jsonb(v_room));
  end if;

  if v_room.guest_id = v_uid then
    update public.rooms set guest_name = v_name where id = v_room.id returning * into v_room;
    return jsonb_build_object('ok', true, 'role', 'guest', 'room', to_jsonb(v_room));
  end if;

  -- Chặn người thứ 3 tham gia phòng đang đấu hoặc đã đủ 2 người
  if v_room.status = 'playing' then
    return jsonb_build_object('ok', false, 'error', 'MATCH_IN_PROGRESS');
  end if;

  if v_room.guest_id is not null then
    return jsonb_build_object('ok', false, 'error', 'ROOM_FULL');
  end if;

  update public.rooms
  set guest_id = v_uid,
      guest_name = v_name,
      guest_ready = false,
      status = 'waiting'
  where id = v_room.id
  returning * into v_room;

  return jsonb_build_object('ok', true, 'role', 'guest', 'room', to_jsonb(v_room));
end;
$$;

create or replace function public.leave_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
begin
  if v_uid is null then
    return;
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then
    return;
  end if;

  if v_room.host_id = v_uid then
    update public.rooms
    set status = 'closed', host_ready = false, guest_ready = false
    where id = p_room_id;
  elsif v_room.guest_id = v_uid then
    update public.rooms
    set guest_id = null,
        guest_name = null,
        guest_ready = false,
        status = case when status = 'playing' then 'finished' else 'waiting' end
    where id = p_room_id;
  end if;
end;
$$;

grant execute on function public.join_room_by_code(text, text) to authenticated;
grant execute on function public.leave_room(uuid) to authenticated;