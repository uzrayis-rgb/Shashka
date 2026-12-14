// Rus shashkasi qoidalari. Faqat serverda ishonchli hisoblanadi.
export type Color = "w" | "b";
export type Piece = { c: Color; k: boolean };
export type Board = (Piece | null)[]; // indeks = qator*8 + ustun, 0-qator: qora tomon
export type Move = { path: number[]; captured: number[] }; // path[0] = boshlanish
export type Game = {
  board: Board; turn: Color; result: Color | "draw" | null;
  history: string[]; quiet: number; seen: Record<string, number>;
};

const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const on = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;
const crowns = (i: number, c: Color) => i >> 3 === (c === "w" ? 0 : 7);
export const name = (i: number) => "abcdefgh"[i & 7] + (8 - (i >> 3));
const key = (b: Board, t: Color) =>
  b.map(p => (p ? (p.k ? p.c.toUpperCase() : p.c) : ".")).join("") + t;

export function initialBoard(): Board {
  return Array.from({ length: 64 }, (_, i): Piece | null => {
    const r = i >> 3;
    if ((r + (i & 7)) % 2 === 0 || r === 3 || r === 4) return null;
    return { c: r < 3 ? "b" : "w", k: false };
  });
}

export function newGame(board = initialBoard(), turn: Color = "w"): Game {
  return { board, turn, result: null, history: [], quiet: 0, seen: { [key(board, turn)]: 1 } };
}

// Urilgan donalar yurish tugaguncha taxtada qoladi va qayta urilmaydi.
function jumps(b: Board, at: number, color: Color, king: boolean, taken: number[]): Move[] {
  const out: Move[] = [];
  for (const [dr, dc] of DIRS) {
    let r = (at >> 3) + dr, c = (at & 7) + dc;
    while (king && on(r, c) && !b[r * 8 + c]) { r += dr; c += dc; }
    const v = r * 8 + c;
    if (!on(r, c) || !b[v] || b[v]!.c === color || taken.includes(v)) continue;
    const lands: { to: number; tail: Move[] }[] = [];
    for (r += dr, c += dc; on(r, c) && !b[r * 8 + c]; r += dr, c += dc) {
      const to = r * 8 + c;
      lands.push({ to, tail: jumps(b, to, color, king || crowns(to, color), [...taken, v]) });
      if (!king) break;
    }
    // Damka davom ettirib urish mumkin bo'lgan katakka tushishi shart
    const must = lands.some(l => l.tail.length);
    for (const { to, tail } of lands) {
      for (const t of tail) out.push({ path: [to, ...t.path], captured: [v, ...t.captured] });
      if (!must) out.push({ path: [to], captured: [v] });
    }
  }
  return out;
}

export function legalMoves(g: Game): Move[] {
  if (g.result) return [];
  const caps: Move[] = [], simple: Move[] = [];
  g.board.forEach((p, from) => {
    if (p?.c !== g.turn) return;
    const lifted = g.board.slice();
    lifted[from] = null;
    for (const j of jumps(lifted, from, p.c, p.k, []))
      caps.push({ path: [from, ...j.path], captured: j.captured });
    for (const [dr, dc] of DIRS) {
      if (!p.k && dr !== (p.c === "w" ? -1 : 1)) continue;
      let r = (from >> 3) + dr, c = (from & 7) + dc;
      while (on(r, c) && !g.board[r * 8 + c]) {
        simple.push({ path: [from, r * 8 + c], captured: [] });
        if (!p.k) break;
        r += dr; c += dc;
      }
    }
  });
  return caps.length ? caps : simple; // urish majburiy
}

export function play(g: Game, by: Color, path: number[]): Game {
  if (by !== g.turn) throw new Error("Sizning navbatingiz emas");
  const m = legalMoves(g).find(x => x.path.join() === path.join());
  if (!m) throw new Error("Noto'g'ri yurish");
  const from = m.path[0], to = m.path[m.path.length - 1];
  const p = g.board[from]!;
  const board = g.board.slice();
  board[from] = null;
  for (const i of m.captured) board[i] = null;
  board[to] = { c: p.c, k: p.k || m.path.slice(1).some(i => crowns(i, p.c)) };
  const turn: Color = by === "w" ? "b" : "w";
  const quiet = p.k && !m.captured.length ? g.quiet + 1 : 0;
  const k = key(board, turn);
  const seen = { ...g.seen, [k]: (g.seen[k] ?? 0) + 1 };
  const history = [...g.history, m.path.map(name).join(m.captured.length ? ":" : "-")];
  const next: Game = { board, turn, result: null, history, quiet, seen };
  if (!legalMoves(next).length) next.result = by;
  else if (quiet >= 30 || seen[k] >= 3) next.result = "draw";
  return next;
}
