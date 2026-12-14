import { randomBytes } from "node:crypto";
import { newGame, play, type Game } from "./engine.ts";

export type Room = {
  id: string; w: number; b: number | null; invite: string | null;
  game: Game; drawBy: number | null;
};
const code = () => randomBytes(9).toString("base64url");

export class Rooms {
  private list = new Map<string, Room>();
  private waiting: number | null = null;

  active(uid: number) {
    return [...this.list.values()].find(r => r.b !== null && !r.game.result && (r.w === uid || r.b === uid));
  }
  private leaveQueue(uid: number) {
    if (this.waiting === uid) this.waiting = null;
    for (const r of this.list.values()) if (r.w === uid && r.b === null) this.list.delete(r.id);
  }
  private add(w: number, b: number | null, invite: string | null): Room {
    const r = { id: code(), w, b, invite, game: newGame(), drawBy: null };
    this.list.set(r.id, r);
    return r;
  }
  quickMatch(uid: number): Room | null {
    const mine = this.active(uid);
    if (mine) return mine;
    this.leaveQueue(uid);
    const rival = this.waiting;
    if (rival === null) { this.waiting = uid; return null; }
    this.leaveQueue(rival);
    return this.add(rival, uid, null);
  }
  createInvite(uid: number) {
    if (this.active(uid)) throw new Error("Avval joriy o'yinni tugating");
    this.leaveQueue(uid);
    return this.add(uid, null, code());
  }
  join(uid: number, invite: string) {
    const r = [...this.list.values()].find(x => x.invite !== null && x.invite === invite);
    if (!r) throw new Error("Taklif topilmadi yoki ishlatilgan");
    if (r.w === uid) return r;
    if (this.active(uid)) throw new Error("Avval joriy o'yinni tugating");
    r.b = uid;
    r.invite = null;
    this.leaveQueue(uid);
    this.leaveQueue(r.w);
    return r;
  }
  private seat(uid: number, id: string) {
    const r = this.list.get(id);
    if (!r || (r.w !== uid && r.b !== uid)) throw new Error("Bu xonaga ruxsat yo'q");
    if (r.b === null) throw new Error("Raqib hali kirmagan");
    if (r.game.result) throw new Error("O'yin tugagan");
    return { r, color: r.w === uid ? ("w" as const) : ("b" as const) };
  }
  move(uid: number, id: string, path: number[]) {
    const { r, color } = this.seat(uid, id);
    r.game = play(r.game, color, path);
    r.drawBy = null;
    return r;
  }
  resign(uid: number, id: string) {
    const { r, color } = this.seat(uid, id);
    r.game = { ...r.game, result: color === "w" ? "b" : "w" };
    return r;
  }
  draw(uid: number, id: string) {
    const { r } = this.seat(uid, id);
    if (r.drawBy !== null && r.drawBy !== uid) r.game = { ...r.game, result: "draw" };
    else r.drawBy = uid;
    return r;
  }
}
