import type { Download } from '../download-state';
import type { Program } from './vm';

/**
 * The menu cells a DVD's page can show from a download: the disc's own menus (VMG) and every title set's (a disc's
 * intro often passes through menus of title sets other than the film's), in every language, each once.
 */
export function menuKeys(program: Program): string[] {
  const languages = [...program.vmg.menus, ...program.titleSets.flatMap((t) => t.menus)];
  const keys = languages.flatMap((l) => l.pgcs.flatMap((m) => m.pgc.cells.map((c) => c.key)));
  return [...new Set(keys.filter((k): k is string => !!k))];
}

/**
 * A downloaded disc's program with where this user left it: this phone's state when the server hasn't got it yet (or
 * can't be reached), else the server's.
 */
export function programOnPhone(
  saved: Program,
  d: Pick<Download, 'discState' | 'resumeAt'>,
  server: Program | null,
): Program {
  const unsent = !!d.discState && !d.discState.sent;
  if (server && !unsent) return { ...saved, state: server.state, position: server.position };
  return { ...saved, state: d.discState?.state ?? saved.state, position: d.resumeAt ?? saved.position };
}
