import { createServer } from "node:http";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { Server } from "socket.io";
import { legalMoves, play, type Game } from "./engine.ts";
import { Rooms, type Room } from "./rooms.ts";
import { initDb, saveUser, saveResult, stats } from "./db.ts";

const env = process.env;
const TOKEN = env.BOT_TOKEN ?? "";
const CHANNELS = (env.CHANNELS ?? "").split(",").map(s => s.trim()).filter(Boolean);
if (!TOKEN || !CHANNELS.length) throw new Error("BOT_TOKEN va CHANNELS kiritilmagan");
const WEBAPP = env.WEBAPP_URL ?? env.RENDER_EXTERNAL_URL;
const page = readFileSync(new URL("./index.html", import.meta.url));
const SECRET = createHash("sha256").update(TOKEN).digest("hex");
const rooms = new Rooms();
const botName: string = (await tg("getMe")).username;

async function tg(method: string, body: object = {}): Promise<any> {
  const res = await fetch(`${env.TG_API ?? "https://api.telegram.org"}/bot${TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const data: any = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

async function subscribed(user_id: number) {
  for (const chat_id of CHANNELS) {
    try {
      const m = await tg("getChatMember", { chat_id, user_id });
      if (!["creator", "administrator", "member"].includes(m.status) && !m.is_member) return false;
    } catch (e) { console.error(e); return false; }
  }
  return true;
}

const pending = new Map<number, string>();

async function welcome(chat_id: number, user_id: number, code = "", name = "") {
  const say = (text: string, buttons?: object[][]) =>
    tg("sendMessage", { chat_id, text, reply_markup: buttons && { inline_keyboard: buttons } });
  if (!(await subscribed(user_id))) {
    pending.set(user_id, code);
    return say(
      `👋 Salom, ${name || "do‘st"}!\n\n🎮 AHET Game — o‘yinlar olamiga xush kelibsiz!\n\n♟ Hozir mavjud: Shashka. Raqib bilan onlayn, do‘st bilan yoki bot bilan o‘ynang. Yangi o‘yinlar tez orada qo‘shiladi.\n\n👇 O‘ynash uchun pastdagi kanallarga obuna bo‘ling. Obuna bo‘lishingiz bilan o‘yin shu yerda ochiladi (chiqmasa /start yuboring).`,
      CHANNELS.map(c => [{ text: `📢 ${c}`, url: `https://t.me/${c.slice(1)}` }]));
  }
  pending.delete(user_id);
  const url = code ? `${WEBAPP}?code=${encodeURIComponent(code)}` : WEBAPP;
  return say("✅ Obuna tasdiqlandi!\n\n🎮 AHET Game tayyor. Pastdagi tugmani bosing 👇", [[{ text: "🎮 O‘ynash", web_app: { url } }]]);
}

async function onUpdate(u: any) {
  const cm = u.chat_member; // kanalga qo'shilganda o'yin avtomatik ochiladi
  if (cm) {
    const id = cm.new_chat_member.user.id;
    if (cm.new_chat_member.status === "member" && ["left", "kicked"].includes(cm.old_chat_member.status) && (await subscribed(id)))
      return welcome(id, id, pending.get(id) ?? "", cm.new_chat_member.user.first_name);
    return;
  }
  const q = u.callback_query;
  if (q?.data?.startsWith("check:")) {
    await tg("answerCallbackQuery", { callback_query_id: q.id }).catch(() => {});
    return welcome(q.from.id, q.from.id, q.data.slice(6), q.from.first_name);
  }
  const m = u.message;
  if (m?.chat.type === "private" && m.text?.startsWith("/start"))
    return welcome(m.chat.id, m.from.id, m.text.split(" ")[1]?.slice(0, 32), m.from.first_name);
}

// Telegram Mini App foydalanuvchisini tekshirish
function verify(initData: string): any {
  const p = new URLSearchParams(initData);
  const hash = Buffer.from(p.get("hash") ?? "", "hex");
  p.delete("hash");
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  const good = createHmac("sha256", key).update(check).digest();
  if (hash.length !== good.length || !timingSafeEqual(hash, good)) throw new Error("Ruxsat yo‘q");
  if (Date.now() / 1000 - Number(p.get("auth_date")) > 86400) throw new Error("Sessiya eskirgan");
  return JSON.parse(p.get("user")!);
}

const http = createServer((req, res) => {
  if (req.method === "GET" && req.url?.split("?")[0] === "/")
    return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  if (req.method !== "POST" || req.url !== "/tg") return void res.end("Shashka server ishlayapti");
  if (req.headers["x-telegram-bot-api-secret-token"] !== SECRET) return void res.writeHead(401).end();
  let body = "";
  req.on("data", d => { body += d; if (body.length > 1e6) req.destroy(); });
  req.on("end", () => {
    res.end("ok");
    Promise.resolve().then(() => onUpdate(JSON.parse(body))).catch(console.error);
  });
});

const io = new Server(http, { cors: { origin: WEBAPP ? new URL(WEBAPP).origin : false } });
io.use((s, next) => {
  try { s.data.user = verify(String(s.handshake.auth.initData)); s.data.uid = s.data.user.id; next(); }
  catch { next(new Error("Ruxsat yo‘q")); }
});

const people = new Map<number, { name: string; photo?: string }>();

// Bot: 4 qadam oldinni materialga qarab hisoblaydi
function score(g: Game, depth: number): number {
  if (g.result) return g.result === "draw" ? 0 : -1000 - depth;
  if (!depth) return g.board.reduce((n, p) => p ? n + (p.c === g.turn ? 1 : -1) * (p.k ? 3 : 1) : n, 0);
  return Math.max(...legalMoves(g).map(m => -score(play(g, g.turn, m.path), depth - 1)));
}
function botMove(r: Room) {
  if (r.game.turn !== "b" || r.game.result) return;
  const best = legalMoves(r.game)
    .map(m => ({ path: m.path, v: -score(play(r.game, "b", m.path), 3) + Math.random() / 2 }))
    .sort((a, b) => b.v - a.v)[0];
  r.game = play(r.game, "b", best.path);
  send(r);
}

function send(r: Room) {
  if (r.b === 0 && r.game.turn === "b" && !r.game.result) setTimeout(() => botMove(r), 700);
  const { board, turn, result, history } = r.game;
  const to = [`u:${r.w}`, ...(r.b ? [`u:${r.b}`] : [])];
  if (r.game.result && r.b) saveResult(r).catch(console.error);
  io.to(to).emit("state", { id: r.id, w: r.w, b: r.b, board, turn, result, history, drawBy: r.drawBy, players: [people.get(r.w), r.b === 0 ? { name: "🤖 Bot" } : people.get(r.b!)], moves: legalMoves(r.game).map(m => m.path) });
}

io.on("connection", s => {
  const uid: number = s.data.uid;
  s.join(`u:${uid}`);
  saveUser(s.data.user).catch(console.error);
  const u = s.data.user;
  people.set(uid, { name: [u.first_name, u.last_name].filter(Boolean).join(" "), photo: u.photo_url });
  s.on("stats", async (_: unknown, ack: unknown) => {
    if (typeof ack !== "function") return;
    try { ack({ ...(await stats(uid)), channels: CHANNELS }); } catch (e) { console.error(e); ack({ error: "Baza ishlamayapti" }); }
  });
  const current = rooms.active(uid);
  if (current) send(current); // qayta ulanish
  const on = (event: string, fn: (a: any) => Room | null | Promise<Room | null>) =>
    s.on(event, async (arg: any, ack: any) => {
      const reply = typeof ack === "function" ? ack : () => {};
      try {
        const r = await fn(arg);
        if (r) send(r);
        const link = r?.invite && r.w === uid ? `https://t.me/${botName}?start=${r.invite}` : undefined;
        reply({ ok: true, waiting: !r, link });
      } catch (e) { reply({ error: (e as Error).message }); }
    });
  const gate = async () => {
    if (!(await subscribed(uid))) throw new Error("Avval kanallarga obuna bo‘ling");
  };
  on("quick", async () => { await gate(); dropBot(); return rooms.quickMatch(uid); });
  on("invite", async () => { await gate(); dropBot(); return rooms.createInvite(uid); });
  on("join", async code => { await gate(); dropBot(); return rooms.join(uid, String(code)); });
  on("move", a => rooms.move(uid, String(a?.id), Array.isArray(a?.path) ? a.path : []));
  on("resign", id => rooms.resign(uid, String(id)));
  on("draw", id => rooms.draw(uid, String(id)));
  const dropBot = () => { const r = rooms.active(uid); if (r?.b === 0) r.game = { ...r.game, result: "b" }; };
  on("bot", async () => {
    await gate();
    return rooms.active(uid) ?? (rooms["leaveQueue"](uid), rooms["add"](uid, 0, null));
  });
  on("cancel", () => { rooms["leaveQueue"](uid); return null; });
  s.on("disconnect", () => {
    if (io.sockets.adapter.rooms.has(`u:${uid}`)) return;
    if (rooms["waiting"] === uid) rooms["waiting"] = null;
    const r = rooms.active(uid);
    if (r) io.to(`u:${r.w === uid ? r.b : r.w}`).emit("left");
  });
});

await initDb();
http.listen(Number(env.PORT ?? 3000), async () => {
  if (env.RENDER_EXTERNAL_URL)
    await tg("setWebhook", {
      url: `${env.RENDER_EXTERNAL_URL}/tg`, secret_token: SECRET,
      allowed_updates: ["message", "callback_query", "chat_member"],
    });
  console.log("Bot tayyor:", botName);
});
