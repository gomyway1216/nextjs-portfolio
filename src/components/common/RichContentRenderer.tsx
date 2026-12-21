'use client';

/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { htmlWrappedMarkdownToMarkdown, isHtmlContent } from '@/lib/markdownHtml';
import { sanitizeRichHtml } from '@/lib/sanitizeHtml';
import { safeRedirectPath } from '@/lib/safeRedirect';
import MermaidDiagram from './MermaidDiagram';
import styles from './rich-content-renderer.module.css';

interface RichContentRendererProps {
  content: string;
  className?: string;
}

const SAFE_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const SAFE_IMAGE_PROTOCOLS = new Set(['http:', 'https:']);

type HtmlRenderState = { mode: 'html' | 'markdown'; content: string };

function wrapHtmlTables(content: string): string {
  if (typeof document === 'undefined') return content;

  const container = document.createElement('div');
  container.innerHTML = content;

  // Images embedded in the article body are always below the title and cover.
  // Keep them off the critical loading path, including legacy HTML-authored
  // posts that bypass ReactMarkdown's component mapping.
  container.querySelectorAll('img').forEach((image) => {
    image.setAttribute('loading', 'lazy');
    image.setAttribute('decoding', 'async');
  });

  container.querySelectorAll('table').forEach((table) => {
    if (table.parentElement?.hasAttribute('data-rich-table-scroll')) return;

    const wrapper = document.createElement('div');
    wrapper.className = styles.tableScroll;
    wrapper.dataset.richTableScroll = '';
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', 'Scrollable table');
    table.classList.add(styles.table);
    table.before(wrapper);
    wrapper.appendChild(table);
  });

  return container.innerHTML;
}

/**
 * A root-relative path that the browser resolves on this site. A plain
 * `startsWith('/')` check also passes `/\evil.example` (the URL parser reads
 * `\` as `/`) and `/.//evil.example`, which lead off-site or to a
 * protocol-relative path.
 */
export function isSafeRelativeUrl(url: string): boolean {
  return safeRedirectPath(url, '') !== '';
}

function isSafeMarkdownUrl(
  url: string,
  safeProtocols: Set<string>,
  { allowAnchor = false, allowRelative = false } = {},
): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (allowAnchor && trimmed.startsWith('#')) return true;
  if (isSafeRelativeUrl(trimmed)) return true;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    // A path-relative link (`other-post`) is fine; anything starting with a
    // slash or backslash that failed the check above is not.
    return allowRelative && !/^[/\\]/.test(trimmed);
  }

  try {
    return safeProtocols.has(new URL(trimmed).protocol);
  } catch {
    return false;
  }
}

type MarkdownNode = { type: string; tagName?: string; value?: string; children?: MarkdownNode[] };

/** Whether a Markdown node is an image or contains one (for example a linked image). */
function containsImage(node: MarkdownNode): boolean {
  if (node.type === 'element' && node.tagName === 'img') return true;
  return (node.children ?? []).some(containsImage);
}

const components: Components = {
  // Markdown wraps every image in a paragraph, and an image renders as a
  // <figure>, which HTML does not allow inside a <p>: the browser closes the
  // paragraph early, so the page it builds from the server HTML no longer
  // matches what React renders, and hydration fails (#418). A paragraph that
  // holds only images is therefore dropped, and one that mixes an image with
  // text or a link becomes a <div>.
  p: ({ node, children }) => {
    const kids = (node?.children ?? []) as MarkdownNode[];
    if (!kids.some(containsImage)) return <p>{children}</p>;

    const onlyImages = kids.every((child) => (
      (child.type === 'element' && child.tagName === 'img')
      || (child.type === 'text' && (child.value ?? '').trim() === '')
    ));
    return onlyImages ? <>{children}</> : <div className={styles.paragraph}>{children}</div>;
  },
  a: ({ href, children, ...props }) => {
    if (!href || !isSafeMarkdownUrl(href, SAFE_LINK_PROTOCOLS, {
      allowAnchor: true,
      allowRelative: true,
    })) {
      return <>{children}</>;
    }

    // Same-site links (e.g. /blog/... cross-references between posts) stay
    // in the current tab; only external destinations open a new one.
    const isInternal = href.startsWith('#') || isSafeRelativeUrl(href.trim());
    if (isInternal) {
      return (
        <a href={href} {...props}>
          {children}
        </a>
      );
    }

    return (
      <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
        {children}
      </a>
    );
  },
  img: ({ src, alt }) => {
    if (!src || typeof src !== 'string' || !isSafeMarkdownUrl(src, SAFE_IMAGE_PROTOCOLS)) {
      return null;
    }

    return (
      <figure style={{ margin: '24px 0' }}>
        <img
          src={src}
          alt={alt ?? ''}
          loading="lazy"
          decoding="async"
          style={{
            display: 'block',
            width: '100%',
            maxWidth: '100%',
            height: 'auto',
            borderRadius: '8px',
          }}
        />
        {alt && (
          <figcaption style={{ marginTop: '8px', color: '#6b7280', fontSize: '13px' }}>
            {alt}
          </figcaption>
        )}
      </figure>
    );
  },
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children, ...props }) => {
    const code = String(children).replace(/\n$/, '');
    const language = /language-(\w+)/.exec(className || '')?.[1];

    if (language === 'mermaid') {
      return <MermaidDiagram chart={code} />;
    }

    const isBlock = Boolean(className) || code.includes('\n');
    if (isBlock) {
      return (
        <pre style={{
          overflowX: 'auto',
          borderRadius: '8px',
          backgroundColor: '#1f2937',
          color: '#f9fafb',
          padding: '16px',
          margin: '20px 0',
        }}>
          <code
            className={className}
            {...props}
            style={{
              backgroundColor: 'transparent',
              color: 'inherit',
            }}
          >
            {code}
          </code>
        </pre>
      );
    }

    return (
      <code
        style={{
          borderRadius: '4px',
          backgroundColor: '#f3f4f6',
          color: '#111827',
          padding: '2px 6px',
          fontSize: '0.9em',
        }}
        {...props}
      >
        {code}
      </code>
    );
  },
  table: ({ children }) => (
    <div
      className={styles.tableScroll}
      data-rich-table-scroll=""
      tabIndex={0}
      role="region"
      aria-label="Scrollable table"
    >
      <table className={styles.table}>{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th style={{
      border: '1px solid #e5e7eb',
      backgroundColor: '#f9fafb',
      padding: '10px 12px',
      textAlign: 'left',
    }}>
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td style={{ border: '1px solid #e5e7eb', padding: '10px 12px' }}>
      {children}
    </td>
  ),
};

export default function RichContentRenderer({ content, className }: RichContentRendererProps) {
  const [htmlRenderState, setHtmlRenderState] = useState<HtmlRenderState>({ mode: 'html', content: '' });
  const isHtml = isHtmlContent(content);

  useEffect(() => {
    if (!content || !isHtml) {
      setHtmlRenderState({ mode: 'html', content: '' });
      return;
    }

    const sanitizedHtml = wrapHtmlTables(sanitizeRichHtml(content));
    const markdownContent = htmlWrappedMarkdownToMarkdown(sanitizedHtml);
    setHtmlRenderState(markdownContent
      ? { mode: 'markdown', content: markdownContent }
      : { mode: 'html', content: sanitizedHtml });
  }, [content, isHtml]);

  if (!content) return null;

  if (isHtml) {
    if (htmlRenderState.mode === 'markdown') {
      return (
        <div className={className}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
            {htmlRenderState.content}
          </ReactMarkdown>
        </div>
      );
    }

    return (
      <div
        className={className}
        dangerouslySetInnerHTML={{ __html: htmlRenderState.content }}
      />
    );
  }

  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
