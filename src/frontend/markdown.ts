import createDOMPurify from 'dompurify';
import { Marked } from 'marked';

const ALLOWED_TAGS = [
  'p',
  'br',
  'div',
  'span',
  'center',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'small',
  'sub',
  'sup',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'hr',
  'a',
  'img',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'details',
  'summary',
  'font',
];

const ALLOWED_ATTR = [
  'style',
  'align',
  'color',
  'size',
  'href',
  'src',
  'alt',
  'title',
  'open',
  'colspan',
  'rowspan',
  'width',
  'height',
];

const ALLOWED_TAGS_SET = new Set(ALLOWED_TAGS);
const ALLOWED_ATTR_SET = new Set(ALLOWED_ATTR);

const SAFE_STYLE_PROPS = new Set([
  'color',
  'background',
  'background-color',
  'text-align',
  'font-size',
  'font-weight',
  'font-style',
  'font-family',
  'text-decoration',
  'line-height',
  'letter-spacing',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-color',
  'border-radius',
  'display',
  'opacity',
  'max-width',
  'width',
  'list-style',
  'list-style-type',
]);

const UNSAFE_STYLE_VALUE_RE =
  /(?:url\s*\(|expression\s*\(|@import|javascript:|vbscript:|-moz-binding|behavior\s*:)/i;
const SAFE_HREF_RE = /^(?:https?:|mailto:|#)/i;
const SAFE_IMG_SRC_RE = /^(?:https?:|data:image\/(?:png|jpeg|jpg|gif|webp|avif);base64,)/i;

function sanitizeInlineStyle(rawStyle: string): string {
  const safeParts: string[] = [];
  for (const decl of rawStyle.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;
    if (!SAFE_STYLE_PROPS.has(prop)) continue;
    if (UNSAFE_STYLE_VALUE_RE.test(val)) continue;
    if (prop === 'display' && !/^(?:block|inline|inline-block|flex|inline-flex|none)$/i.test(val)) {
      continue;
    }
    safeParts.push(`${prop}: ${val}`);
  }
  return safeParts.join('; ');
}

/**
 * Character cards frequently pretty-print HTML with 4+ spaces of indentation.
 * CommonMark treats 4-space indented lines as code blocks unless we dedent
 * lines that start with HTML tags outside fenced code blocks.
 */
function preprocessCreatorNotes(raw: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  let inFence = false;
  let fenceChar = '';

  return lines
    .map((line) => {
      const fenceMatch = line.match(/^\s*(```+|~~~+)/);
      if (fenceMatch) {
        const marker = fenceMatch[1]![0]!;
        if (!inFence) {
          inFence = true;
          fenceChar = marker;
        } else if (marker === fenceChar) {
          inFence = false;
          fenceChar = '';
        }
        return line;
      }
      if (inFence) return line;
      if (/^\s{4,}(?:<\/?[a-zA-Z!][^>]*>)/.test(line)) {
        return line.trimStart();
      }
      return line;
    })
    .join('\n');
}

const markedInstance = new Marked({
  gfm: true,
  breaks: true,
});

interface PurifyLike {
  sanitize(dirty: string, cfg: Record<string, unknown>): DocumentFragment;
}

let cachedPurifier: PurifyLike | null = null;

function getPurifier(): PurifyLike {
  if (cachedPurifier) return cachedPurifier;

  const factoryOrInstance = createDOMPurify as unknown as
    | ((win: Window) => PurifyLike)
    | PurifyLike;
  const purifier: PurifyLike =
    typeof factoryOrInstance === 'function'
      ? factoryOrInstance(window as unknown as Window)
      : factoryOrInstance;

  cachedPurifier = purifier;
  return purifier;
}

function sanitizeElementAttributes(el: Element, tagName: string): void {
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (!ALLOWED_ATTR_SET.has(name)) {
      el.removeAttribute(attr.name);
      continue;
    }
    if (name === 'style') {
      const cleaned = sanitizeInlineStyle(attr.value);
      if (cleaned) {
        el.setAttribute('style', cleaned);
      } else {
        el.removeAttribute('style');
      }
    } else if (name === 'href') {
      const val = attr.value.trim();
      if (!SAFE_HREF_RE.test(val)) {
        el.removeAttribute('href');
      }
    } else if (name === 'src') {
      const val = attr.value.trim();
      if (tagName !== 'img' || !SAFE_IMG_SRC_RE.test(val)) {
        el.removeAttribute('src');
      }
    }
  }

  if (tagName === 'a') {
    const href = el.getAttribute('href')?.trim() ?? '';
    if (href && !href.startsWith('#')) {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }
}

function sanitizeDomTree(root: Node): void {
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === 8 /* COMMENT_NODE */) {
      child.parentNode?.removeChild(child);
      continue;
    }
    if (child.nodeType !== 1 /* ELEMENT_NODE */) {
      continue;
    }
    const el = child as Element;
    const tagName = el.tagName.toLowerCase();
    if (!ALLOWED_TAGS_SET.has(tagName)) {
      el.parentNode?.removeChild(el);
      continue;
    }
    sanitizeElementAttributes(el, tagName);
    if (tagName === 'img' && !el.getAttribute('src')) {
      el.parentNode?.removeChild(el);
      continue;
    }
    sanitizeDomTree(el);
  }
}

export function renderMarkdownToContainer(container: HTMLElement, rawNotes: string): void {
  const preprocessed = preprocessCreatorNotes(rawNotes);
  const renderedHtml = markedInstance.parse(preprocessed, { async: false });
  const purifier = getPurifier();
  const fragment = purifier.sanitize(renderedHtml, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });

  sanitizeDomTree(fragment);
  container.appendChild(fragment);
}
