create extension if not exists "pgcrypto";

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  email text not null unique,
  avatar text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login timestamptz,
  role text not null default 'Cidadão',
  status text not null default 'active',
  constraint users_role_check check (role in ('Cidadão', 'Servidor', 'Magistrado', 'Administrador')),
  constraint users_status_check check (status in ('active', 'blocked'))
);

create table if not exists public.processos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  autor text not null,
  reu text not null,
  responsavel text not null,
  audiencia timestamptz,
  status text not null,
  resumo text,
  created_by uuid references public.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.alvaras (
  id uuid primary key default gen_random_uuid(),
  empresa text not null,
  atividade text not null,
  responsavel text not null,
  validade date,
  status text not null,
  observacoes text,
  created_by uuid references public.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.portes (
  id uuid primary key default gen_random_uuid(),
  solicitante text not null,
  advogado text not null,
  hospital text not null,
  mp text not null,
  status text not null,
  justificativa text,
  created_by uuid references public.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cartorio (
  id uuid primary key default gen_random_uuid(),
  servico text not null,
  solicitante text not null,
  servidor text not null,
  status text not null,
  detalhes text,
  created_by uuid references public.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.diario (
  id uuid primary key default gen_random_uuid(),
  categoria text not null,
  titulo text not null,
  responsavel text not null,
  texto text not null,
  data timestamptz not null default now(),
  created_by uuid references public.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.phase_tasks (
  id uuid primary key default gen_random_uuid(),
  phase text not null,
  label text not null,
  checked boolean not null default false,
  sort_order integer not null,
  created_by uuid references public.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger users_set_updated_at
before update on public.users
for each row execute function public.set_updated_at();

create trigger processos_set_updated_at
before update on public.processos
for each row execute function public.set_updated_at();

create trigger alvaras_set_updated_at
before update on public.alvaras
for each row execute function public.set_updated_at();

create trigger portes_set_updated_at
before update on public.portes
for each row execute function public.set_updated_at();

create trigger cartorio_set_updated_at
before update on public.cartorio
for each row execute function public.set_updated_at();

create trigger diario_set_updated_at
before update on public.diario
for each row execute function public.set_updated_at();

create trigger phase_tasks_set_updated_at
before update on public.phase_tasks
for each row execute function public.set_updated_at();

create or replace function public.sync_user_profile(
  p_nome text,
  p_email text,
  p_avatar text
)
returns public.users
language plpgsql
security definer
set search_path = public
as $$
declare
  profile public.users;
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado';
  end if;

  insert into public.users (id, nome, email, avatar, role, status, last_login)
  values (auth.uid(), coalesce(nullif(p_nome, ''), p_email), p_email, p_avatar, 'Cidadão', 'active', now())
  on conflict (id) do update
    set last_login = now()
  returning * into profile;

  return profile;
end;
$$;

create or replace function public.current_user_role()
returns text
language sql
security definer
set search_path = public
stable
as $$
  select role from public.users where id = auth.uid();
$$;

create or replace function public.current_user_status()
returns text
language sql
security definer
set search_path = public
stable
as $$
  select status from public.users where id = auth.uid();
$$;

create or replace function public.is_active_user()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select auth.uid() is not null and coalesce(public.current_user_status(), '') = 'active';
$$;

create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_active_user() and public.current_user_role() = 'Administrador';
$$;

alter table public.users enable row level security;
alter table public.processos enable row level security;
alter table public.alvaras enable row level security;
alter table public.portes enable row level security;
alter table public.cartorio enable row level security;
alter table public.diario enable row level security;
alter table public.phase_tasks enable row level security;

create policy users_select_self_or_admin on public.users
for select to authenticated
using (id = auth.uid() or public.is_admin());

create policy users_admin_update on public.users
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy users_admin_delete on public.users
for delete to authenticated
using (public.is_admin());

create policy processos_active_all on public.processos
for all to authenticated
using (public.is_active_user())
with check (public.is_active_user());

create policy alvaras_active_all on public.alvaras
for all to authenticated
using (public.is_active_user())
with check (public.is_active_user());

create policy portes_active_all on public.portes
for all to authenticated
using (public.is_active_user())
with check (public.is_active_user());

create policy cartorio_active_all on public.cartorio
for all to authenticated
using (public.is_active_user())
with check (public.is_active_user());

create policy diario_active_all on public.diario
for all to authenticated
using (public.is_active_user())
with check (public.is_active_user());

create policy phase_tasks_active_all on public.phase_tasks
for all to authenticated
using (public.is_active_user())
with check (public.is_active_user());

insert into public.phase_tasks (phase, label, checked, sort_order)
values
  ('Fase 1', 'Presidência', true, 10),
  ('Fase 1', 'Vice-Presidência', true, 20),
  ('Fase 1', 'Cartório', true, 30),
  ('Fase 1', 'Ministério Público', false, 40),
  ('Fase 1', 'Advocacia', false, 50),
  ('Fase 1', 'Oficiais de Justiça', false, 60),
  ('Fase 1', 'Alvarás', true, 70),
  ('Fase 1', 'Porte de arma', true, 80),
  ('Fase 1', 'Diário Oficial', true, 90),
  ('Fase 2', 'Juízes', false, 100),
  ('Fase 2', 'Audiências', false, 110),
  ('Fase 2', 'Processos criminais', false, 120),
  ('Fase 2', 'Processos cíveis', false, 130),
  ('Fase 3', 'Desembargadores', false, 140),
  ('Fase 3', 'Tribunal do Júri', false, 150),
  ('Fase 3', 'Novas competências', false, 160),
  ('Fase 3', 'Integração com futuros órgãos estaduais', false, 170)
on conflict do nothing;

alter publication supabase_realtime add table public.users;
alter publication supabase_realtime add table public.processos;
alter publication supabase_realtime add table public.alvaras;
alter publication supabase_realtime add table public.portes;
alter publication supabase_realtime add table public.cartorio;
alter publication supabase_realtime add table public.diario;
alter publication supabase_realtime add table public.phase_tasks;
