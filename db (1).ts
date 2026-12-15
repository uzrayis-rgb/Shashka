import pg from "pg";
import type { Room } from "./rooms.ts";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
pool.on("error", e => console.error(e)); // Neon bo'sh ulanishni uzsa, server yiqilmasin

export const initDb = () => pool.query(`
  CREATE TABLE IF NOT EXISTS users(
    id bigint PRIMARY KEY, name text NOT NULL, username text, photo text,
    played int NOT NULL DEFAULT 0, wins int NOT NULL DEFAULT 0, losses int NOT NULL DEFAULT 0,
    draws int NOT NULL DEFAULT 0, points int NOT NULL DEFAULT 1000);
  CREATE TABLE IF NOT EXISTS games(
    id text PRIMARY KEY, white bigint NOT NULL, black bigint NOT NULL,
    result text NOT NULL, history text NOT NULL, ended timestamptz NOT NULL DEFAULT now());`);

export const saveUser = (u: any) => pool.query(
  `INSERT INTO users(id,name,username,photo) VALUES($1,$2,$3,$4)
   ON CONFLICT(id) DO UPDATE SET name=$2, username=$3, photo=$4`,
  [u.id, [u.first_name, u.last_name].filter(Boolean).join(" "), u.username ?? null, u.photo_url ?? null]);

// Bitta so'rov: o'yin faqat bir marta yoziladi va ikkala o'yinchi hisobi yangilanadi
export const saveResult = (r: Room) => pool.query(
  `WITH g AS (
     INSERT INTO games(id,white,black,result,history) VALUES($1,$2,$3,$4,$5)
     ON CONFLICT DO NOTHING RETURNING white, black, result)
   UPDATE users u SET
     played = played + 1,
     wins = wins + (o.score = 1)::int,
     losses = losses + (o.score = -1)::int,
     draws = draws + (o.score = 0)::int,
     points = greatest(0, points + CASE o.score WHEN 1 THEN 20 WHEN -1 THEN -10 ELSE 5 END)
   FROM (
     SELECT white AS id, CASE result WHEN 'w' THEN 1 WHEN 'b' THEN -1 ELSE 0 END AS score FROM g
     UNION ALL
     SELECT black, CASE result WHEN 'b' THEN 1 WHEN 'w' THEN -1 ELSE 0 END FROM g) o
   WHERE u.id = o.id`,
  [r.id, r.w, r.b, r.game.result, r.game.history.join(" ")]);

export async function stats(uid: number) {
  const [me, top, last] = await Promise.all([
    pool.query("SELECT name,username,photo,played,wins,losses,draws,points FROM users WHERE id=$1", [uid]),
    pool.query("SELECT name,photo,wins,points,id=$1 AS me FROM users WHERE played>0 ORDER BY wins DESC, points DESC LIMIT 20", [uid]),
    pool.query("SELECT white,result FROM games WHERE white=$1 OR black=$1 ORDER BY ended DESC LIMIT 5", [uid]),
  ]);
  const hist = last.rows.map(g => g.result === "draw" ? "d" : (g.result === "w") === (String(g.white) === String(uid)) ? "w" : "l");
  return { me: me.rows[0], top: top.rows, hist };
}
