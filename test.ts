import { test } from "node:test";
import assert from "node:assert/strict";
import { newGame, legalMoves, play, name, type Board, type Color } from "./engine.ts";
import { Rooms } from "./rooms.ts";

const sq = (s: string) => (8 - Number(s[1])) * 8 + "abcdefgh".indexOf(s[0]);
const path = (s: string) => s.split(" ").map(sq);
function pos(pieces: string) { // "wc3 bd4 Wa1" (katta harf = damka)
  const board: Board = Array(64).fill(null);
  for (const p of pieces.split(" "))
    board[sq(p.slice(1))] = { c: p[0].toLowerCase() as Color, k: p[0] !== p[0].toLowerCase() };
  return newGame(board);
}
const moves = (p: string) => legalMoves(pos(p)).map(m => m.path.map(name).join(" ")).sort();

test("boshlang'ich holatda 7 ta yurish", () => assert.equal(legalMoves(newGame()).length, 7));
test("urish majburiy", () => assert.deepEqual(moves("wc3 wg3 bd4"), ["c3 e5"]));
test("oddiy dona orqaga uradi", () => assert.deepEqual(moves("we5 bd4"), ["e5 c3"]));
test("ketma-ket urish oxirigacha, g'olib aniqlanadi", () => {
  const g = pos("wa1 bb2 bd4");
  assert.throws(() => play(g, "w", path("a1 c3")));
  assert.equal(play(g, "w", path("a1 c3 e5")).result, "w");
});
test("urish paytida damka bo'lib davom etadi", () => {
  assert.deepEqual(moves("wb6 bc7 be7"), ["b6 d8 f6", "b6 d8 g5", "b6 d8 h4"]);
  assert.equal(play(pos("wb6 bc7 be7"), "w", path("b6 d8 h4")).board[sq("h4")]?.k, true);
});
test("damka davom etadigan katakka tushadi", () =>
  assert.deepEqual(moves("Wa1 bc3 bf4"), ["a1 e5 g3", "a1 e5 h2"]));
test("soxta yurish va begona navbat rad etiladi", () => {
  assert.throws(() => play(newGame(), "w", path("c3 c4")));
  assert.throws(() => play(newGame(), "b", path("b6 a5")));
});
test("holat 3 marta takrorlansa durang", () => {
  let g = pos("Wc1 Bb8");
  for (const m of ["c1 d2", "b8 a7", "d2 c1", "a7 b8", "c1 d2", "b8 a7", "d2 c1", "a7 b8"])
    g = play(g, g.turn, path(m));
  assert.equal(g.result, "draw");
});
test("xonalar: raqib topish, bir martalik taklif, durang, taslim", () => {
  const rooms = new Rooms();
  assert.equal(rooms.quickMatch(1), null);
  const quick = rooms.quickMatch(2)!;
  assert.deepEqual([quick.w, quick.b], [1, 2]);
  const inv = rooms.createInvite(3);
  const c = inv.invite!;
  rooms.join(4, c);
  assert.throws(() => rooms.join(5, c));
  assert.throws(() => rooms.move(5, inv.id, path("c3 d4")));
  rooms.draw(3, inv.id);
  assert.equal(inv.game.result, null);
  rooms.draw(4, inv.id);
  assert.equal(inv.game.result, "draw");
  assert.equal(rooms.resign(1, quick.id).game.result, "b");
});
