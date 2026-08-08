/**
 * Marker-delimited block editing for files Etch does not own.
 *
 * `~/.zshrc` and `~/.codex/config.toml` belong to the user. Etch appends a
 * block to them, and must be able to rewrite or remove exactly that block on
 * the next run without touching a single byte around it. Hence the markers:
 * they are the only reliable way to find our own text again in a file somebody
 * else has been editing in the meantime.
 *
 * Everything here is pure string work — no filesystem — so the splice logic is
 * testable without a home directory to wreck.
 */

export const BEGIN = '# >>> etch >>>';
export const END = '# <<< etch <<<';

export interface Block {
  begin: string;
  end: string;
}

export const SHELL_BLOCK: Block = { begin: BEGIN, end: END };

/**
 * TOML comments use `#` too, so the same markers work — but the block has to
 * end with a blank line, otherwise the next `[section]` in the file would be
 * swallowed into ours on the following read.
 */
export const TOML_BLOCK: Block = { begin: BEGIN, end: END };

function locate(content: string, block: Block): { start: number; end: number } | null {
  const start = content.indexOf(block.begin);
  if (start === -1) return null;
  const endMarker = content.indexOf(block.end, start);
  if (endMarker === -1) return null;
  let end = endMarker + block.end.length;
  // Absorb the newline that follows the end marker so repeated splices do not
  // accumulate blank lines.
  if (content[end] === '\n') end += 1;
  return { start, end };
}

/** True when the file already carries an Etch block. */
export function hasBlock(content: string, block: Block = SHELL_BLOCK): boolean {
  return locate(content, block) !== null;
}

/** The body currently inside the block, or null when there is none. */
export function readBlock(content: string, block: Block = SHELL_BLOCK): string | null {
  const found = locate(content, block);
  if (!found) return null;
  const inner = content.slice(found.start + block.begin.length, content.indexOf(block.end, found.start));
  return inner.replace(/^\n/, '').replace(/\n$/, '');
}

/**
 * Insert or replace the Etch block. Idempotent: splicing the same body twice
 * produces the same file, which is what makes `etch setup` safe to re-run.
 */
export function spliceBlock(content: string, body: string, block: Block = SHELL_BLOCK): string {
  const rendered = `${block.begin}\n${body.replace(/\n+$/, '')}\n${block.end}\n`;
  const found = locate(content, block);

  if (found) {
    return content.slice(0, found.start) + rendered + content.slice(found.end);
  }

  if (content.length === 0) return rendered;
  // Guarantee exactly one blank line between whatever was there and our block.
  return `${content.replace(/\n*$/, '')}\n\n${rendered}`;
}

/** Remove the Etch block, leaving the rest byte-identical. */
export function removeBlock(content: string, block: Block = SHELL_BLOCK): string {
  const found = locate(content, block);
  if (!found) return content;
  const without = content.slice(0, found.start) + content.slice(found.end);
  // Collapse the blank line `spliceBlock` introduced when it appended, so a
  // setup/uninstall cycle leaves the file byte-identical instead of slowly
  // growing a run of empty lines at the end.
  return without.replace(/\n{2,}$/, '\n');
}
