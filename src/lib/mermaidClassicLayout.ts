/**
 * Mermaid 12 lays diagrams out with ELK by default; Mermaid 11 used dagre. Setting `layout: 'dagre'` in
 * `mermaid.initialize` would also count as an explicit choice for mindmaps, which then lose their own
 * `cose-bilkent` default. So the dagre layout is asked for per diagram instead, with an init directive,
 * and left out for mindmaps and for diagrams that already choose a layout themselves.
 */

const FRONTMATTER = /^-{3}[ \t]*\r?\n[\s\S]*?\r?\n-{3}[ \t]*(?:\r?\n|$)/;
const CLASSIC_LAYOUT_DIRECTIVE = '%%{init: {"layout": "dagre"}}%%\n';

/** The diagram's own keyword line: the first line that is not blank, a comment or a directive. */
function diagramKeyword(body: string): string {
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('%%')) continue;
    return trimmed;
  }
  return '';
}

export function withClassicLayout(chart: string): string {
  const frontmatter = chart.match(FRONTMATTER)?.[0] ?? '';
  const body = chart.slice(frontmatter.length);
  if (/^mindmap\b/.test(diagramKeyword(body))) return chart;
  const chosenLayout = /\blayout\s*:/.test(frontmatter) || /%%\{[\s\S]*?["']?layout["']?\s*:[\s\S]*?\}%%/.test(body);
  if (chosenLayout) return chart;
  return frontmatter + CLASSIC_LAYOUT_DIRECTIVE + body;
}
