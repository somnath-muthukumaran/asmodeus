create table people (
  id bigint generated always as identity primary key,
  email text not null unique,
  password text not null,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  person_id bigint not null references people (id) on delete cascade,
  ends_at timestamptz not null
);

create index sessions_person on sessions (person_id);
