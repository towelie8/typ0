import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync

/**
 * Öffnet die SQLite-Datei und legt fehlende Tabellen an. `:memory:` ergibt eine leere Datenbank
 * für Tests. `records` hält je Person und Lektion nur die Bestleistung; daraus entsteht die Rangliste.
 */
export function openDb(path: string): Db {
  const db = new DatabaseSync(path)
  db.exec(`
    pragma journal_mode = wal;
    pragma foreign_keys = on;
    pragma busy_timeout = 5000;

    create table if not exists users (
      id integer primary key,
      name text not null,
      name_key text not null unique,
      password_hash text not null,
      created_at integer not null
    ) strict;

    create table if not exists sessions (
      token_hash text primary key,
      user_id integer not null references users(id) on delete cascade,
      expires_at integer not null
    ) strict;

    create table if not exists progress (
      user_id integer not null references users(id) on delete cascade,
      lesson_id text not null,
      attempts integer not null,
      best_accuracy real not null,
      best_cpm integer not null,
      passed integer not null,
      primary key (user_id, lesson_id)
    ) strict;

    create table if not exists records (
      user_id integer not null references users(id) on delete cascade,
      lesson_id text not null,
      cpm integer not null,
      accuracy real not null,
      achieved_at integer not null,
      primary key (user_id, lesson_id)
    ) strict;

    create index if not exists records_by_lesson on records (lesson_id, cpm desc);
  `)
  return db
}
