export type Disposer = () => void;

export class DisposerStack {
  private readonly items: Disposer[] = [];
  private disposed = false;

  add(fn: Disposer | null | undefined): Disposer {
    if (!fn) return () => {};
    if (this.disposed) {
      try {
        fn();
      } catch {
        // Ignore late cleanup errors
      }
      return () => {};
    }
    this.items.push(fn);
    return fn;
  }

  disposeAll(): void {
    if (this.disposed) return;
    this.disposed = true;
    while (this.items.length > 0) {
      const fn = this.items.pop();
      if (!fn) continue;
      try {
        fn();
      } catch {
        // Continue disposing remaining resources
      }
    }
  }

  get isDisposed(): boolean {
    return this.disposed;
  }
}

export type ChildInput = Node | string | number | null | undefined | false;

export interface ElementProps {
  className?: string;
  id?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  title?: string;
  ariaLabel?: string;
  ariaPressed?: string;
  disabled?: boolean;
  href?: string;
  target?: string;
  rel?: string;
  src?: string;
  alt?: string;
  role?: string;
  tabIndex?: number;
  dataset?: Record<string, string>;
  style?: Partial<CSSStyleDeclaration>;
  onClick?: (event: MouseEvent) => void;
  onInput?: (event: Event) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: ElementProps | null,
  ...children: ChildInput[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props) {
    if (props.className !== undefined) node.className = props.className;
    if (props.id !== undefined) node.id = props.id;
    if (props.title !== undefined) node.title = props.title;
    if (props.ariaLabel !== undefined) node.setAttribute('aria-label', props.ariaLabel);
    if (props.ariaPressed !== undefined) node.setAttribute('aria-pressed', props.ariaPressed);
    if (props.role !== undefined) node.setAttribute('role', props.role);
    if (props.tabIndex !== undefined) node.tabIndex = props.tabIndex;

    if (
      node instanceof HTMLInputElement ||
      node instanceof HTMLButtonElement ||
      node instanceof HTMLSelectElement ||
      node instanceof HTMLTextAreaElement
    ) {
      if (props.disabled !== undefined) node.disabled = props.disabled;
    }
    if (node instanceof HTMLInputElement || node instanceof HTMLButtonElement) {
      if (props.type !== undefined) node.type = props.type;
    }
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      if (props.placeholder !== undefined) node.placeholder = props.placeholder;
    }
    if (node instanceof HTMLAnchorElement) {
      if (props.href !== undefined) node.href = props.href;
      if (props.target !== undefined) node.target = props.target;
      if (props.rel !== undefined) node.rel = props.rel;
    }
    if (node instanceof HTMLImageElement) {
      if (props.src !== undefined) node.src = props.src;
      if (props.alt !== undefined) node.alt = props.alt;
    }
    if (props.dataset) {
      for (const [k, v] of Object.entries(props.dataset)) {
        node.dataset[k] = v;
      }
    }
    if (props.style) {
      Object.assign(node.style, props.style);
    }
    if (props.onClick) {
      const handler = props.onClick;
      node.addEventListener('click', (e) => handler(e as MouseEvent));
    }
    if (props.onInput) node.addEventListener('input', props.onInput);
    if (props.onKeyDown) {
      const handler = props.onKeyDown;
      node.addEventListener('keydown', (e) => handler(e as KeyboardEvent));
    }
  }

  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }

  if (props) {
    if (
      node instanceof HTMLInputElement ||
      node instanceof HTMLSelectElement ||
      node instanceof HTMLOptionElement ||
      node instanceof HTMLTextAreaElement
    ) {
      if (props.value !== undefined) node.value = props.value;
    }
  }
  return node;
}

export function clearChildren(node: Element): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function createSvgIcon(paths: Array<{ tag: 'path' | 'line' | 'polyline' | 'rect' | 'circle'; attrs: Record<string, string> }>, size = 14): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (const item of paths) {
    const child = document.createElementNS(ns, item.tag);
    for (const [k, v] of Object.entries(item.attrs)) {
      child.setAttribute(k, v);
    }
    svg.appendChild(child);
  }
  return svg;
}

export const NOTES_TAB_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>';

export function createNotesCardIcon(size = 13): SVGSVGElement {
  return createSvgIcon(
    [
      { tag: 'path', attrs: { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' } },
      { tag: 'path', attrs: { d: 'M14 2v4a2 2 0 0 0 2 2h4' } },
      { tag: 'path', attrs: { d: 'M10 9H8' } },
      { tag: 'path', attrs: { d: 'M16 13H8' } },
      { tag: 'path', attrs: { d: 'M16 17H8' } },
    ],
    size,
  );
}
