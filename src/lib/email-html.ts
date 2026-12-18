/**
 * Turns a mail body written in plain text into a normal formatted email:
 * paragraphs, line breaks, and links you can click, in a standard sans-serif
 * font at full width. The text version is sent alongside it.
 *
 * Two markers can be used in the body, as in the team's mail doc:
 *   [words](https://link)   those words become a hyperlink
 *   **words**               those words are bold
 * A bare https:// link is made clickable as it is.
 */

const LINK_MARKER = /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const LINK_STYLE = "color:#1a56db";

/** Escapes text, then makes bare links clickable and **words** bold. */
function inline(text: string): string {
  const escaped = escapeHtml(text).replace(/https?:\/\/[^\s<]+/g, (match) => {
    // A full stop, bracket or closing quote after the link is not part of it.
    const trail = /(?:&quot;|&gt;|&lt;|[.,;:!?)\]])+$/.exec(match)?.[0] ?? "";
    const url = trail ? match.slice(0, -trail.length) : match;
    return `<a href="${url}" style="${LINK_STYLE}">${url}</a>${trail}`;
  });
  return escaped.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
}

/** One paragraph's HTML: [words](url) markers become links, the rest goes through inline(). */
function paragraphHtml(p: string): string {
  let out = "";
  let last = 0;
  for (const m of p.matchAll(LINK_MARKER)) {
    out += inline(p.slice(last, m.index));
    const label = escapeHtml(m[1]).replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    out += `<a href="${escapeHtml(m[2])}" style="${LINK_STYLE}">${label}</a>`;
    last = (m.index ?? 0) + m[0].length;
  }
  out += inline(p.slice(last));
  return out.replace(/\n/g, "<br>");
}

export function textToHtml(text: string): string {
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px 0">${paragraphHtml(p)}</p>`)
    .join("\n");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222222">\n${paragraphs}\n</div>`;
}

/**
 * The plain-text version of the same body, for mail programs that do not show HTML:
 * "[here](https://x)" reads "here (https://x)" and the ** marks are dropped.
 */
export function markersToPlain(text: string): string {
  return text.replace(LINK_MARKER, "$1 ($2)").replace(/\*\*([^*\n]+)\*\*/g, "$1");
}
