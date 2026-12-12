-- Agenda Ristorante — menu settimanale degli operai (pagina /ordini)
-- Esegui questo script DOPO schema.sql: Supabase → SQL Editor → New query → incolla → Run.
-- Si può rieseguire senza perdere dati.
--
-- Chi può fare cosa:
--   • operai (nessun login): vedono solo le settimane aperte o chiuse e inviano/modificano
--     la PROPRIA scelta tramite le funzioni qui sotto; non possono leggere le scelte degli altri;
--   • staff dell'agenda (login): prepara le proposte, apre/chiude le scelte, vede e cancella tutto.

-- 1. Settimane con le proposte (id = data del lunedì)
create table if not exists public.menu_settimane (
  id         date primary key,
  status     text not null default 'bozza' check (status in ('bozza', 'aperta', 'chiusa')),
  days       jsonb not null default '{}'::jsonb,   -- { lun: { on, p:[A,B], s:[A,B] }, … }
  subs       jsonb not null default '[]'::jsonb,   -- piatti sostitutivi fissi
  updated_at timestamptz not null default now()
);

-- 2. Scelte degli operai: una per nome per settimana
create table if not exists public.menu_ordini (
  id         uuid primary key default gen_random_uuid(),
  settimana  date not null references public.menu_settimane(id) on delete cascade,
  nome       text not null check (char_length(nome) between 2 and 80),
  nome_key   text not null,
  ditta      text not null check (char_length(ditta) between 1 and 80),
  scelte     jsonb not null default '{}'::jsonb,   -- { lun: { p:'A'|'B'|'-'|'S:…', s:… }, … }
  note       text not null default '' check (char_length(note) <= 500),
  token      uuid not null default gen_random_uuid(),  -- resta sul telefono di chi ha inviato
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (settimana, nome_key)
);
create index if not exists menu_ordini_settimana_idx on public.menu_ordini (settimana);

-- 3. Regole di sicurezza
alter table public.menu_settimane enable row level security;
alter table public.menu_ordini    enable row level security;

drop policy if exists "menu: lettura pubblica settimane" on public.menu_settimane;
drop policy if exists "menu: gestione staff settimane"   on public.menu_settimane;
drop policy if exists "menu: gestione staff ordini"      on public.menu_ordini;

create policy "menu: lettura pubblica settimane" on public.menu_settimane
  for select to anon, authenticated using (status <> 'bozza' or public.is_staff());
create policy "menu: gestione staff settimane" on public.menu_settimane
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "menu: gestione staff ordini" on public.menu_ordini
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
-- nessuna regola per "anon" su menu_ordini: gli operai passano solo dalle funzioni qui sotto

-- 4. Invio / modifica della propria scelta (senza login)
create or replace function public.menu_ordine_salva(
  p_settimana date, p_nome text, p_ditta text, p_scelte jsonb, p_note text, p_token uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_nome text := regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_key  text := lower(v_nome);
  v_week public.menu_settimane;
  v_mine public.menu_ordini;
  v_other uuid;
begin
  select * into v_week from public.menu_settimane where id = p_settimana;
  if not found or v_week.status = 'bozza' then raise exception 'SETTIMANA_NON_TROVATA'; end if;
  if v_week.status <> 'aperta' then raise exception 'SCELTE_CHIUSE'; end if;
  if char_length(v_nome) < 2 then raise exception 'NOME_MANCANTE'; end if;
  if jsonb_typeof(p_scelte) <> 'object' or char_length(p_scelte::text) > 4000 then raise exception 'SCELTE_NON_VALIDE'; end if;

  if p_token is not null then
    select * into v_mine from public.menu_ordini where token = p_token and settimana = p_settimana;
  end if;
  select id into v_other from public.menu_ordini where settimana = p_settimana and nome_key = v_key;

  if v_mine.id is not null then
    if v_other is not null and v_other <> v_mine.id then raise exception 'NOME_GIA_USATO'; end if;
    update public.menu_ordini
       set nome = v_nome, nome_key = v_key, ditta = btrim(p_ditta), scelte = p_scelte,
           note = left(btrim(coalesce(p_note, '')), 500), updated_at = now()
     where id = v_mine.id;
    return v_mine.token;
  end if;
  if v_other is not null then raise exception 'NOME_GIA_USATO'; end if;
  insert into public.menu_ordini (settimana, nome, nome_key, ditta, scelte, note)
  values (p_settimana, v_nome, v_key, btrim(p_ditta), p_scelte, left(btrim(coalesce(p_note, '')), 500))
  returning token into p_token;
  return p_token;
end $$;

-- 5. Rilettura della propria scelta (serve il codice salvato sul telefono)
create or replace function public.menu_ordine_leggi(p_token uuid)
returns table (settimana date, nome text, ditta text, scelte jsonb, note text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select settimana, nome, ditta, scelte, note, updated_at from public.menu_ordini where token = p_token;
$$;

-- 6. Elenco delle ditte già usate (per i suggerimenti nel modulo)
create or replace function public.menu_ditte()
returns setof text
language sql stable security definer set search_path = public as $$
  select distinct ditta from public.menu_ordini where created_at > now() - interval '120 days' order by 1;
$$;

revoke all on function public.menu_ordine_salva(date, text, text, jsonb, text, uuid) from public;
revoke all on function public.menu_ordine_leggi(uuid) from public;
revoke all on function public.menu_ditte() from public;
grant execute on function public.menu_ordine_salva(date, text, text, jsonb, text, uuid) to anon, authenticated;
grant execute on function public.menu_ordine_leggi(uuid) to anon, authenticated;
grant execute on function public.menu_ditte() to anon, authenticated;

-- 7. Riepilogo in tempo reale nel backoffice
do $$ begin
  alter publication supabase_realtime add table public.menu_ordini;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.menu_settimane;
exception when duplicate_object then null; end $$;
