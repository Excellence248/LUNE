const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A matcher for the muted words: whole words (or phrases), any case, so "ape" doesn't hide "shape". */
export const mutedMatcher = (list: string[]) => {
  if (!list.length) return null;
  try {
    return new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${list.map(escape).join('|')})(?![\p{L}\p{N}_])`, 'iu');
  } catch { return null; }
};
