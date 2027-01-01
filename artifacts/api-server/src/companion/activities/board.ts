import { no, type Activity, type Move } from "./engine";

/** Lines on a board of 1600 by 1000. They arrive in pieces while they are being drawn. */
interface Piece { line: string; by: string; color: string; size: number; points: number[]; mark: number }
export interface Board { page: number; mark: number; pieces: Piece[]; undone: { line: string; mark: number }[]; points: number }
const MOST = 400_000;

export const emptyBoard = (page = 1): Board => ({ page, mark: 0, pieces: [], undone: [], points: 0 });
export function wipe(board: Board) { Object.assign(board, emptyBoard(board.page + 1)); }
/** Draws, undoes or wipes. Says false when the move is about something else. */
export function draw(board: Board, who: string, move: Move): boolean {
  if (move.do === "draw") {
    const { line, color, size, points } = move;
    if (typeof line !== "string" || !/^[\w-]{1,40}$/.test(line) || typeof color !== "string" || !/^#[0-9a-f]{6}$/.test(color) || typeof size !== "number" || !(size >= 1 && size <= 120)
      || !Array.isArray(points) || points.length < 2 || points.length > 2000 || points.length % 2 || !points.every((one) => typeof one === "number" && Number.isFinite(one))) return no("That line can't be drawn.");
    if (board.points + points.length > MOST) return no("The board is full. Clear it to go on.", 409);
    const own = who + "/" + line;
    board.points += points.length;
    board.pieces.push({ line: own, by: who, color, size, points: points.map((one: number) => Math.round(Math.min(2000, Math.max(-400, one)))), mark: ++board.mark });
    return true;
  }
  if (move.do === "undo") {
    const last = board.pieces.filter((one) => one.by === who).pop()?.line;
    if (!last) return true;
    board.pieces = board.pieces.filter((one) => one.line !== last || (board.points -= one.points.length, false));
    board.undone.push({ line: last, mark: ++board.mark });
    return true;
  }
  if (move.do === "wipe") { wipe(board); return true; }
  return false;
}
/** What came after `seen` ("page:mark"), or everything. */
export function ink(board: Board, seen: string) {
  const [page, mark] = seen.split(":").map(Number), since = page === board.page && mark <= board.mark ? mark : 0;
  return { page: board.page, since, seen: `${board.page}:${board.mark}`, undone: since ? board.undone.filter((one) => one.mark > since).map((one) => one.line) : [],
    pieces: board.pieces.filter((one) => one.mark > since).map(({ line, color, size, points }) => ({ line, color, size, points })) };
}

export const whiteboard: Activity<Board> = {
  least: 1,
  start: () => emptyBoard(),
  act: (board, who, move) => { if (!draw(board, who, move)) no("Unknown move."); },
  view: (board, _who, _now, seen) => ({ ink: ink(board, seen) }),
  tick: () => false,
};
