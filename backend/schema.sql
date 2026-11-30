create table profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null unique,
  display_name text,
  -- adding themes gator as default, forest, and ocean
  theme text not null default 'gator' check (theme in ('gator', 'forest', 'ocean')),
  created_at timestamptz not null default now()
);

-- every signup gets a profile
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, new.raw_user_meta_data ->> 'display_name');
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into profiles (id, email) select id, email from auth.users on conflict do nothing;

alter table profiles enable row level security;

create type member_role as enum ('owner', 'member');

create table projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  due_date date,
  owner_id uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now()
);

create table members (
  project_id uuid references projects on delete cascade,
  user_id uuid references profiles on delete cascade,
  role member_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create index on members (user_id);

create function public.add_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.members (project_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end $$;

create trigger project_owner
  after insert on projects
  for each row execute function public.add_owner();

alter table projects enable row level security;
alter table members enable row level security;

create type task_status as enum ('todo', 'in_progress', 'done');

create table tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  title text not null,
  description text not null default '',
  status task_status not null default 'todo',
  due_date date,
  assignee_id uuid references profiles on delete set null,
  created_by uuid references profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on tasks (project_id);

alter table tasks enable row level security;

create table public.project_messages (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    sender_id uuid not null references public.profiles(id) on delete cascade,
    content text not null check (char_length(content) between 1 and 2000),
    is_ai boolean not null default false,
    created_at timestamptz not null default now()
);

create index project_messages_project_created_idx
on public.project_messages (project_id, created_at);

alter table public.project_messages enable row level security;