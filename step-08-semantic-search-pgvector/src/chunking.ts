export type TextChunk = { ordinal: number; lineStart: number; lineEnd: number; content: string };

/** Approximate English tokens conservatively; sizing only, not a tokenizer. */
export function approximateTokenCount(text: string): number {
  return Math.ceil(Array.from(text).length / 3);
}

/** Split on Unicode code points and preserve original source line ranges. */
export function chunkText(text: string, options: { maxTokens?: number } = {}): TextChunk[] {
  const maxTokens = options.maxTokens ?? 400;
  if (!Number.isInteger(maxTokens) || maxTokens < 1) throw new RangeError("maxTokens must be a positive integer.");
  if (!text.trim()) return [];
  const maxChars = maxTokens * 3;
  const chunks: TextChunk[] = [];
  let current = "";
  let start = 1;
  let end = 1;
  const flush = () => {
    if (current.trim()) chunks.push({ ordinal: chunks.length + 1, lineStart: start, lineEnd: end, content: current });
    current = "";
  };

  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const lineNumber = index + 1;
    const line = lines[index]!;
    const chars = Array.from(line);
    for (let offset = 0; offset < chars.length; offset += maxChars) {
      const piece = chars.slice(offset, offset + maxChars).join("");
      const separator = current.length === 0 ? "" : (offset === 0 ? "\n" : "");
      if (Array.from(current + separator + piece).length > maxChars) flush();
      if (!current) start = lineNumber;
      current += (current.length && offset === 0 ? "\n" : "") + piece;
      end = lineNumber;
    }
    // Preserve blank source lines inside a chunk without emitting empty chunks.
    if (chars.length === 0 && current && index < lines.length - 1) {
      if (Array.from(current + "\n").length > maxChars) flush();
      if (!current) start = lineNumber;
      current += "\n";
      end = lineNumber;
    }
  }
  flush();
  return chunks;
}
