-- Every gift delivered in "이 방의 산타", so counts survive reloads.
-- from_name is null when the sender chose to stay a secret Santa.
create table public.gifts (
  id bigint generated always as identity primary key,
  to_id text not null check (char_length(to_id) <= 64),
  to_name text not null check (char_length(to_name) between 1 and 10),
  from_name text check (from_name is null or char_length(from_name) between 1 and 10),
  gift text not null check (char_length(gift) <= 8),
  message text not null check (char_length(message) between 1 and 40),
  created_at timestamptz not null default now()
);

alter table public.gifts enable row level security;

create policy "anyone can read gifts" on public.gifts
  for select to anon, authenticated using (true);

create policy "anyone can give a gift" on public.gifts
  for insert to anon, authenticated with check (true);

alter publication supabase_realtime add table public.gifts;
