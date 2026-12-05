-- =====================================================================
-- Calendário de Grupo: schema do Supabase
-- Execute este arquivo inteiro no SQL Editor do Supabase.
-- É idempotente: pode ser executado novamente sem perder dados.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
--
--   auth.users 1───1 profiles 1───N group_members N───1 groups
--                       │                                  │
--                       │ created_by / updated_by          │ group_id
--                       └──────────────N events N──────────┘
--
--  * profiles.id      = auth.users.id  (apagar a conta apaga o perfil)
--  * group_members    = tabela de ligação usuário ↔ grupo (PK composta)
--  * events.group_id  → groups.id      (apagar o grupo apaga os eventos)
--  * events.created_by/updated_by → profiles.id (se a conta for apagada,
--    o evento continua no grupo, só perde o autor → por isso aceita null)

-- Perfil público do usuário (nome exibido no app). Criado por trigger.
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  created_at  timestamptz not null default now()
);

create table if not exists public.groups (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  invite_code  text not null unique
               default encode(extensions.gen_random_bytes(6), 'hex'),
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  role       text not null default 'member' check (role in ('admin', 'member')),
  joined_at  timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists group_members_user_idx on public.group_members (user_id);

create table if not exists public.events (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 120),
  description  text check (description is null or char_length(description) <= 2000),
  location     text check (location is null or char_length(location) <= 200),
  event_date   date not null,
  start_time   time not null,
  end_time     time,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_by   uuid,
  updated_at   timestamptz,
  deleted_at   timestamptz,
  constraint events_created_by_fkey foreign key (created_by)
    references public.profiles (id) on delete set null,
  constraint events_updated_by_fkey foreign key (updated_by)
    references public.profiles (id) on delete set null,
  constraint events_end_after_start check (end_time is null or end_time >= start_time)
);

create index if not exists events_group_date_idx
  on public.events (group_id, event_date, start_time)
  where deleted_at is null;

-- ---------------------------------------------------------------------
-- Funções auxiliares (security definer: evitam recursão nas policies)
-- ---------------------------------------------------------------------

create or replace function public.is_group_member(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid()
  );
$$;

create or replace function public.shares_group_with(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.group_members a
    join public.group_members b on b.group_id = a.group_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------

-- Cria o perfil quando um usuário se cadastra (nome vem do metadata).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
             split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Na criação: o autor é sempre o usuário autenticado.
create or replace function public.events_before_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_by := null;
  new.updated_at := null;
  new.deleted_at := null;
  return new;
end;
$$;

drop trigger if exists events_before_insert on public.events;
create trigger events_before_insert
  before insert on public.events
  for each row execute function public.events_before_insert();

-- Na edição: campos imutáveis são preservados e quem editou fica registrado
-- (só quando o conteúdo muda: apagar e restaurar não contam como edição).
create or replace function public.events_before_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.id         := old.id;
  new.group_id   := old.group_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;

  if (new.title, new.description, new.location, new.event_date, new.start_time, new.end_time)
     is distinct from
     (old.title, old.description, old.location, old.event_date, old.start_time, old.end_time)
  then
    new.updated_by := auth.uid();
    new.updated_at := now();
  else
    new.updated_by := old.updated_by;
    new.updated_at := old.updated_at;
  end if;

  return new;
end;
$$;

drop trigger if exists events_before_update on public.events;
create trigger events_before_update
  before update on public.events
  for each row execute function public.events_before_update();

-- ---------------------------------------------------------------------
-- RPCs (operações que precisam passar por cima do RLS de forma controlada)
-- ---------------------------------------------------------------------

-- Cria um grupo e torna o criador admin.
create or replace function public.create_group(p_name text)
returns public.groups
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.groups;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = '28000';
  end if;
  if p_name is null or char_length(btrim(p_name)) = 0 then
    raise exception 'INVALID_GROUP_NAME' using errcode = '22023';
  end if;

  insert into public.groups (name, created_by)
  values (btrim(p_name), auth.uid())
  returning * into g;

  insert into public.group_members (group_id, user_id, role)
  values (g.id, auth.uid(), 'admin');

  return g;
end;
$$;

-- Entra em um grupo pelo código de convite.
create or replace function public.join_group_by_code(p_code text)
returns public.groups
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.groups;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = '28000';
  end if;

  select * into g
  from public.groups
  where invite_code = lower(btrim(coalesce(p_code, '')));

  if not found then
    raise exception 'INVALID_INVITE' using errcode = 'P0002';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (g.id, auth.uid(), 'member')
  on conflict (group_id, user_id) do nothing;

  return g;
end;
$$;

-- Gera um novo código de convite (o anterior deixa de funcionar).
create or replace function public.regenerate_invite(p_group_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  new_code text;
begin
  if not public.is_group_member(p_group_id) then
    raise exception 'NOT_MEMBER' using errcode = '42501';
  end if;

  update public.groups
  set invite_code = encode(extensions.gen_random_bytes(6), 'hex')
  where id = p_group_id
  returning invite_code into new_code;

  return new_code;
end;
$$;

revoke all on function public.create_group(text)        from public, anon;
revoke all on function public.join_group_by_code(text)  from public, anon;
revoke all on function public.regenerate_invite(uuid)   from public, anon;
grant execute on function public.create_group(text)       to authenticated;
grant execute on function public.join_group_by_code(text) to authenticated;
grant execute on function public.regenerate_invite(uuid)  to authenticated;

-- ---------------------------------------------------------------------
-- Permissões (1ª camada): o que cada papel pode fazer em cada tabela/coluna
-- ---------------------------------------------------------------------
-- O Supabase concede tudo a anon/authenticated por padrão. Aqui isso é
-- substituído pelo mínimo necessário:
--   * anon (não logado): nenhum acesso às tabelas.
--   * authenticated: só as operações que o app usa e, na escrita, só as
--     colunas editáveis (id, group_id, created_by etc. nunca podem ser
--     alterados diretamente pela API do Supabase).
--   * Não existe DELETE físico: apagar um evento = preencher deleted_at.
-- O service_role (usado só no script de teste) não é afetado.

revoke all on table public.profiles, public.groups, public.group_members, public.events
  from anon, authenticated;

grant select                on table public.profiles      to authenticated;
grant update (name)         on table public.profiles      to authenticated;

grant select                on table public.groups        to authenticated;
grant select                on table public.group_members to authenticated;

grant select                on table public.events        to authenticated;
grant insert (group_id, title, description, location, event_date, start_time, end_time)
                            on table public.events        to authenticated;
grant update (title, description, location, event_date, start_time, end_time, deleted_at)
                            on table public.events        to authenticated;

-- ---------------------------------------------------------------------
-- Row Level Security (2ª camada): quais LINHAS cada usuário enxerga/altera
-- ---------------------------------------------------------------------
-- "Os próprios dados" de um usuário são:
--   * o próprio perfil (só ele altera o nome);
--   * os grupos dos quais é membro, os membros desses grupos e seus eventos.
-- Tudo o que pertence a grupos dos quais o usuário NÃO participa é
-- invisível: SELECT não retorna, UPDATE afeta 0 linhas e INSERT é negado.
-- Entrar/criar grupo e gerar convite passam pelas funções RPC acima, que
-- validam o usuário antes de escrever.

alter table public.profiles      enable row level security;
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.events        enable row level security;

-- profiles: vejo o meu e o de quem está em algum grupo comigo.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.shares_group_with(id));

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- groups: só membros enxergam. Escrita apenas via RPC.
drop policy if exists groups_select on public.groups;
create policy groups_select on public.groups
  for select to authenticated
  using (public.is_group_member(id));

-- group_members: só membros do grupo enxergam a lista. Escrita apenas via RPC.
drop policy if exists group_members_select on public.group_members;
create policy group_members_select on public.group_members
  for select to authenticated
  using (public.is_group_member(group_id));

-- events: qualquer membro do grupo pode ler, criar e editar (inclusive
-- apagar logicamente via deleted_at). Não há policy de DELETE físico.
drop policy if exists events_select on public.events;
create policy events_select on public.events
  for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists events_insert on public.events;
create policy events_insert on public.events
  for insert to authenticated
  with check (public.is_group_member(group_id) and created_by = auth.uid());

drop policy if exists events_update on public.events;
create policy events_update on public.events
  for update to authenticated
  using (public.is_group_member(group_id))
  with check (public.is_group_member(group_id));

-- ---------------------------------------------------------------------
-- Realtime (US-09)
-- ---------------------------------------------------------------------

do $$
begin
  alter publication supabase_realtime add table public.events;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;
