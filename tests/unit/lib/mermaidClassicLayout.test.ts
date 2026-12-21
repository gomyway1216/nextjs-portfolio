import { describe, expect, it } from 'vitest';
import { withClassicLayout } from '@/lib/mermaidClassicLayout';

const DIRECTIVE = '%%{init: {"layout": "dagre"}}%%\n';

describe('withClassicLayout', () => {
  it('asks for the dagre layout on a flowchart', () => {
    expect(withClassicLayout('flowchart LR\n  A --> B')).toBe(`${DIRECTIVE}flowchart LR\n  A --> B`);
  });

  it('leaves mindmaps on their own default layout', () => {
    const chart = 'mindmap\n  root((Topic))\n    Child';
    expect(withClassicLayout(chart)).toBe(chart);
  });

  it('finds the mindmap keyword after comments, directives and blank lines', () => {
    const chart = '\n%% a comment\n%%{init: {"theme": "forest"}}%%\n  mindmap\n  root';
    expect(withClassicLayout(chart)).toBe(chart);
  });

  it('puts the directive after the frontmatter', () => {
    const chart = '---\ntitle: Flow\n---\nflowchart TD\n  A --> B';
    expect(withClassicLayout(chart)).toBe(`---\ntitle: Flow\n---\n${DIRECTIVE}flowchart TD\n  A --> B`);
  });

  it('keeps a mindmap with frontmatter as it is', () => {
    const chart = '---\ntitle: Map\n---\nmindmap\n  root';
    expect(withClassicLayout(chart)).toBe(chart);
  });

  it('respects a layout the diagram chooses in its frontmatter', () => {
    const chart = '---\nconfig:\n  layout: elk\n---\nflowchart TD\n  A --> B';
    expect(withClassicLayout(chart)).toBe(chart);
  });

  it('respects a layout the diagram chooses in a directive', () => {
    const chart = '%%{init: {"layout": "elk"}}%%\nflowchart TD\n  A --> B';
    expect(withClassicLayout(chart)).toBe(chart);
  });

  it('handles Windows line endings', () => {
    const chart = '---\r\ntitle: Flow\r\n---\r\nsequenceDiagram\r\n  A->>B: hi';
    expect(withClassicLayout(chart)).toBe(`---\r\ntitle: Flow\r\n---\r\n${DIRECTIVE}sequenceDiagram\r\n  A->>B: hi`);
  });
});
