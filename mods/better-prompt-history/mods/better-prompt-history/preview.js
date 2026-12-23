const WIDTH = 64, LINES = 10;

// Herdr's tooltip never wraps, so a long prompt would span the whole window.
export function preview(text, width = WIDTH, lines = LINES) {
  const out = [];
  for (const paragraph of text.split("\n")) {
    let line = [];
    for (const word of paragraph.trim().split(/\s+/).filter(Boolean)) {
      let rest = Array.from(word);
      if (line.length && line.length + 1 + rest.length > width) { out.push(line.join("")); line = []; }
      if (line.length) line.push(" ");
      // Paths and links can be longer than a line.
      while (rest.length > width) { out.push(rest.slice(0, width).join("")); rest = rest.slice(width); }
      line.push(...rest);
    }
    if (line.length) out.push(line.join(""));
    if (out.length > lines) return `${out.slice(0, lines).join("\n")}…`;
  }
  return out.join("\n");
}
