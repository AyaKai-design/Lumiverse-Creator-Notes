import type { SpindleDomDecoratorHandle, SpindleFrontendContext } from 'lumiverse-spindle-types';
import type { CharacterNoteIndexItem } from '../shared/protocol.js';
import { createNotesCardIcon } from './dom-utils.js';

export interface CardOpenTarget {
  characterId: string | null;
  imageId: string | null;
  nameHint: string | null;
  creatorHint: string | null;
}

export interface CardInjectorOptions {
  onOpenNotes: (target: CardOpenTarget) => void;
}

export interface CardInjectorController {
  updateIndex(items: readonly CharacterNoteIndexItem[]): void;
  scanNow(): void;
  destroy(): void;
}

const BUTTON_CLASS = 'lcn-card-btn';
const CARD_ATTR = 'data-lcn-card';
const TOUCH_REVEALED_ATTR = 'data-lcn-touch-revealed';
const CARD_LAYOUT_GRID = 'grid';
const CARD_LAYOUT_LIST = 'list';
const CARD_LAYOUT_SLOT = 'slot';
const LONG_PRESS_MS = 650;
const TOUCH_MOVE_TOLERANCE_PX = 10;

const EDIT_BUTTON_SELECTOR = 'button[title="Edit character"]';
const FAV_BUTTON_SELECTOR = 'button[title="Add to favorites"], button[title="Remove from favorites"]';
const HOST_ACTION_SLOT_SELECTOR = '[data-spindle-mount="character_browser_card_actions"]';

interface ExtractedHints {
  name: string | null;
  creator: string | null;
}

function getExplicitCharacterId(el: Element | null, cardEl?: Element | null): string | null {
  const candidates: Element[] = [];
  if (el) candidates.push(el);
  if (cardEl) {
    const slotInside = cardEl.querySelector(HOST_ACTION_SLOT_SELECTOR);
    if (slotInside) candidates.push(slotInside);
    candidates.push(cardEl);
  }

  for (const start of candidates) {
    let curr: Element | null = start;
    for (let depth = 0; curr && depth < 5; depth += 1) {
      const id =
        curr.getAttribute('data-character-id') ??
        curr.getAttribute('data-spindle-character-id') ??
        curr.getAttribute('data-entity-id');
      if (id && id.trim()) {
        return id.trim();
      }
      curr = curr.parentElement;
    }
  }
  return null;
}

function extractImageRef(cardEl: Element): { characterId: string | null; imageId: string | null } {
  const imgs = cardEl.querySelectorAll('img');
  for (const img of Array.from(imgs)) {
    const src = img.getAttribute('src') ?? (img as HTMLImageElement).src ?? '';
    if (!src) continue;
    const charMatch = src.match(/\/characters\/([^/?#]+)\/avatar/i);
    if (charMatch?.[1]) {
      try {
        return { characterId: decodeURIComponent(charMatch[1]), imageId: null };
      } catch {
        return { characterId: charMatch[1], imageId: null };
      }
    }
    const imgMatch = src.match(/\/images\/([^/?#]+)/i);
    if (imgMatch?.[1]) {
      try {
        return { characterId: null, imageId: decodeURIComponent(imgMatch[1]) };
      } catch {
        return { characterId: null, imageId: imgMatch[1] };
      }
    }
  }
  return { characterId: null, imageId: null };
}

function extractTextHints(cardEl: Element, layout: 'grid' | 'list' | 'slot'): ExtractedHints {
  const explicitName = cardEl.getAttribute('data-character-name');
  if (explicitName) {
    return {
      name: explicitName.trim() || null,
      creator: cardEl.getAttribute('data-character-creator')?.trim() || null,
    };
  }

  const directDivs = Array.from(cardEl.children).filter((c) => c.tagName === 'DIV');
  let infoEl: Element | null = null;

  if (layout === 'list') {
    infoEl =
      directDivs.find((div) => div.querySelector('span') !== null && !div.querySelector('img')) ??
      directDivs[1] ??
      null;
  } else {
    infoEl =
      directDivs.find((div) => !div.querySelector('button') && div.querySelector('span')) ??
      directDivs[directDivs.length - 1] ??
      null;
  }

  const imgAlt = cardEl.querySelector('img')?.getAttribute('alt')?.trim() || null;

  if (!infoEl) return { name: imgAlt, creator: null };

  const spans = Array.from(infoEl.children).filter((c) => c.tagName === 'SPAN');
  const rawName = spans[0]?.textContent?.trim() || imgAlt || null;
  let rawCreator = spans[1]?.textContent?.trim() || null;
  if (rawCreator && rawCreator.startsWith('by ')) {
    rawCreator = rawCreator.slice(3).trim() || null;
  }

  return { name: rawName, creator: rawCreator };
}

function scoreCandidate(item: CharacterNoteIndexItem, hints: ExtractedHints): number {
  let score = 0;
  if (hints.name) {
    if (item.name === hints.name) score += 10;
    else if (item.name.toLowerCase() === hints.name.toLowerCase()) score += 6;
  }
  if (hints.creator) {
    if (item.creator === hints.creator) score += 5;
    else if (item.creator.toLowerCase() === hints.creator.toLowerCase()) score += 3;
  }
  return score;
}

export function createCardInjector(
  ctx: SpindleFrontendContext,
  options: CardInjectorOptions,
): CardInjectorController {
  let disposed = false;
  let items: readonly CharacterNoteIndexItem[] = [];
  let byId = new Map<string, CharacterNoteIndexItem>();
  let byImageId = new Map<string, CharacterNoteIndexItem[]>();
  let scheduledHandle: number | null = null;
  let scheduledKind: 'raf' | 'timeout' | null = null;
  let observer: MutationObserver | null = null;
  let slotDecorator: SpindleDomDecoratorHandle | null = null;

  const injectedButtons = new Set<HTMLButtonElement>();
  const markedCards = new Set<Element>();
  const touchListenerCleanups = new Map<Element, () => void>();
  let activeRevealedCard: Element | null = null;
  let activeHoldTimer: ReturnType<typeof setTimeout> | null = null;
  let documentDismissCleanup: (() => void) | null = null;

  const clearHoldTimer = (): void => {
    if (activeHoldTimer !== null) {
      clearTimeout(activeHoldTimer);
      activeHoldTimer = null;
    }
  };

  const clearRevealedCard = (): void => {
    if (activeRevealedCard) {
      try {
        activeRevealedCard.removeAttribute(TOUCH_REVEALED_ATTR);
      } catch {
        // Ignore attribute cleanup errors
      }
      activeRevealedCard = null;
    }
  };

  const revealCardForTouch = (cardEl: Element): void => {
    if (disposed || !cardEl.isConnected) return;
    if (activeRevealedCard && activeRevealedCard !== cardEl) {
      clearRevealedCard();
    }
    cardEl.setAttribute(TOUCH_REVEALED_ATTR, 'true');
    activeRevealedCard = cardEl;
  };

  const attachTouchLongPress = (cardEl: Element): void => {
    if (touchListenerCleanups.has(cardEl)) return;

    let startX = 0;
    let startY = 0;
    let holdFired = false;
    let suppressNextClick = false;
    let suppressResetTimer: ReturnType<typeof setTimeout> | null = null;

    const cancelPendingHold = (): void => {
      clearHoldTimer();
    };

    const onTouchStart = (e: Event): void => {
      if (disposed) return;
      const target = e.target;
      if (target instanceof Element && target.closest(`.${BUTTON_CLASS}`)) {
        return;
      }
      const touchEvent = e as TouchEvent;
      if (touchEvent.touches && touchEvent.touches.length > 1) {
        cancelPendingHold();
        return;
      }
      const touch = touchEvent.touches?.[0];
      if (!touch) return;

      startX = touch.clientX;
      startY = touch.clientY;
      holdFired = false;
      clearHoldTimer();
      activeHoldTimer = setTimeout(() => {
        activeHoldTimer = null;
        holdFired = true;
        suppressNextClick = true;
        if (suppressResetTimer !== null) clearTimeout(suppressResetTimer);
        suppressResetTimer = setTimeout(() => {
          suppressNextClick = false;
          suppressResetTimer = null;
        }, 600);
        try {
          navigator.vibrate?.(25);
        } catch {
          // Ignore vibration errors
        }
        revealCardForTouch(cardEl);
      }, LONG_PRESS_MS);
    };

    const onTouchMove = (e: Event): void => {
      if (activeHoldTimer === null) return;
      const touchEvent = e as TouchEvent;
      const touch = touchEvent.touches?.[0];
      if (!touch) return;
      const dx = Math.abs(touch.clientX - startX);
      const dy = Math.abs(touch.clientY - startY);
      if (dx > TOUCH_MOVE_TOLERANCE_PX || dy > TOUCH_MOVE_TOLERANCE_PX) {
        cancelPendingHold();
      }
    };

    const onTouchEnd = (): void => {
      cancelPendingHold();
    };

    const onCardClickCapture = (e: Event): void => {
      if (!suppressNextClick) return;
      suppressNextClick = false;
      if (suppressResetTimer !== null) {
        clearTimeout(suppressResetTimer);
        suppressResetTimer = null;
      }
      const target = e.target;
      if (target instanceof Element && target.closest(`.${BUTTON_CLASS}`)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };

    const onContextMenu = (e: Event): void => {
      if (holdFired) {
        holdFired = false;
        e.preventDefault();
      }
    };

    cardEl.addEventListener('touchstart', onTouchStart, { passive: true });
    cardEl.addEventListener('touchmove', onTouchMove, { passive: true });
    cardEl.addEventListener('touchend', onTouchEnd, { passive: true });
    cardEl.addEventListener('touchcancel', onTouchEnd, { passive: true });
    cardEl.addEventListener('click', onCardClickCapture, true);
    cardEl.addEventListener('contextmenu', onContextMenu);

    touchListenerCleanups.set(cardEl, () => {
      if (suppressResetTimer !== null) {
        clearTimeout(suppressResetTimer);
        suppressResetTimer = null;
      }
      cardEl.removeEventListener('touchstart', onTouchStart);
      cardEl.removeEventListener('touchmove', onTouchMove);
      cardEl.removeEventListener('touchend', onTouchEnd);
      cardEl.removeEventListener('touchcancel', onTouchEnd);
      cardEl.removeEventListener('click', onCardClickCapture, true);
      cardEl.removeEventListener('contextmenu', onContextMenu);
      cardEl.removeAttribute(TOUCH_REVEALED_ATTR);
    });
  };

  const findDirectChildButton = (container: Element): HTMLButtonElement | null => {
    for (const child of Array.from(container.children)) {
      if (child instanceof HTMLButtonElement && child.classList.contains(BUTTON_CLASS)) {
        return child;
      }
    }
    return null;
  };

  const resolveForCard = (
    cardEl: Element,
    layout: 'grid' | 'list' | 'slot',
    slotEl?: Element | null,
  ): { item: CharacterNoteIndexItem | null; target: CardOpenTarget } => {
    const hints = extractTextHints(cardEl, layout);
    const imgRef = extractImageRef(cardEl);
    const explicitId = getExplicitCharacterId(slotEl ?? cardEl, cardEl);
    if (explicitId) {
      const item = byId.get(explicitId) ?? null;
      return {
        item,
        target: {
          characterId: explicitId,
          imageId: imgRef.imageId,
          nameHint: item?.name ?? hints.name,
          creatorHint: item?.creator ?? hints.creator,
        },
      };
    }

    if (imgRef.characterId) {
      const item = byId.get(imgRef.characterId) ?? null;
      return {
        item,
        target: {
          characterId: imgRef.characterId,
          imageId: null,
          nameHint: item?.name ?? hints.name,
          creatorHint: item?.creator ?? hints.creator,
        },
      };
    }

    if (imgRef.imageId) {
      const candidates = byImageId.get(imgRef.imageId) ?? [];
      if (candidates.length === 1) {
        const item = candidates[0]!;
        return {
          item,
          target: {
            characterId: item.id,
            imageId: imgRef.imageId,
            nameHint: item.name,
            creatorHint: item.creator,
          },
        };
      }
      if (candidates.length > 1) {
        let best = candidates[0]!;
        let bestScore = scoreCandidate(best, hints);
        for (const candidate of candidates.slice(1)) {
          const s = scoreCandidate(candidate, hints);
          if (s > bestScore) {
            best = candidate;
            bestScore = s;
          }
        }
        return {
          item: best,
          target: {
            characterId: best.id,
            imageId: imgRef.imageId,
            nameHint: best.name,
            creatorHint: best.creator,
          },
        };
      }
    }

    if (hints.name && items.length > 0) {
      const exactMatches = items.filter((item) => {
        if (item.name !== hints.name) return false;
        if (hints.creator && item.creator) {
          return item.creator === hints.creator;
        }
        return true;
      });
      if (exactMatches.length === 1) {
        const item = exactMatches[0]!;
        return {
          item,
          target: {
            characterId: item.id,
            imageId: imgRef.imageId,
            nameHint: item.name,
            creatorHint: item.creator,
          },
        };
      }
      const ciMatches = items.filter((item) => {
        if (item.name.toLowerCase() !== hints.name!.toLowerCase()) return false;
        if (hints.creator && item.creator) {
          return item.creator.toLowerCase() === hints.creator.toLowerCase();
        }
        return true;
      });
      if (ciMatches.length === 1) {
        const item = ciMatches[0]!;
        return {
          item,
          target: {
            characterId: item.id,
            imageId: imgRef.imageId,
            nameHint: item.name,
            creatorHint: item.creator,
          },
        };
      }
    }

    return {
      item: null,
      target: {
        characterId: null,
        imageId: imgRef.imageId,
        nameHint: hints.name,
        creatorHint: hints.creator,
      },
    };
  };

  const buildButton = (
    cardEl: Element,
    layout: 'grid' | 'list' | 'slot',
    slotEl?: Element | null,
    hasFavBtn = true,
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';

    const layoutClass =
      layout === 'list'
        ? 'lcn-card-btn--list'
        : layout === 'slot'
          ? 'lcn-card-btn--slot'
          : hasFavBtn
            ? 'lcn-card-btn--grid'
            : 'lcn-card-btn--grid-edge';

    btn.className = `${BUTTON_CLASS} ${layoutClass}`;
    btn.setAttribute('aria-label', 'View creator notes');
    btn.appendChild(createNotesCardIcon(layout === 'list' ? 12 : 13));

    const stopOnly = (e: Event) => {
      e.stopPropagation();
    };
    btn.addEventListener('pointerdown', stopOnly);
    btn.addEventListener('mousedown', stopOnly);
    btn.addEventListener('touchstart', stopOnly, { passive: true });
    btn.addEventListener('keydown', (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const resolved = resolveForCard(cardEl, layout, slotEl);
        options.onOpenNotes(resolved.target);
      }
    });
    btn.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      clearRevealedCard();
      const resolved = resolveForCard(cardEl, layout, slotEl);
      options.onOpenNotes(resolved.target);
    });

    injectedButtons.add(btn);
    return btn;
  };

  const syncButtonMeta = (
    btn: HTMLButtonElement,
    cardEl: Element,
    layout: 'grid' | 'list' | 'slot',
    slotEl?: Element | null,
  ): void => {
    const { item } = resolveForCard(cardEl, layout, slotEl);
    if (item) {
      btn.dataset.lcnCharacterId = item.id;
      btn.classList.toggle('is-has-notes', item.hasNotes);
      btn.classList.toggle('is-empty-notes', !item.hasNotes);
      btn.title = item.hasNotes
        ? `View creator notes for ${item.name}`
        : `No creator notes for ${item.name}`;
    } else {
      delete btn.dataset.lcnCharacterId;
      btn.classList.remove('is-has-notes', 'is-empty-notes');
      btn.title = 'View creator notes';
    }
  };

  const decorateCardWithEditButton = (editBtn: Element): void => {
    if (disposed || !editBtn.isConnected) return;
    const cardEl = editBtn.closest('[role="button"]');
    if (!cardEl) return;

    const parent = editBtn.parentElement;
    if (!parent) return;

    const isListRow = parent === cardEl;
    const layout: 'grid' | 'list' = isListRow ? 'list' : 'grid';
    const hasFavBtn = parent.querySelector(FAV_BUTTON_SELECTOR) !== null;
    const slotEl = cardEl.querySelector(HOST_ACTION_SLOT_SELECTOR);

    // Ensure any flex action slot on the card stays empty so it never adds a side column/line
    if (slotEl && slotEl !== parent) {
      const staleSlotBtn = findDirectChildButton(slotEl);
      if (staleSlotBtn) {
        staleSlotBtn.remove();
        injectedButtons.delete(staleSlotBtn);
      }
    }

    const attrValue = isListRow ? CARD_LAYOUT_LIST : CARD_LAYOUT_GRID;
    if (cardEl.getAttribute(CARD_ATTR) !== attrValue) {
      cardEl.setAttribute(CARD_ATTR, attrValue);
      markedCards.add(cardEl);
    }
    attachTouchLongPress(cardEl);

    let btn = findDirectChildButton(parent);
    if (!btn) {
      btn = buildButton(cardEl, layout, slotEl, hasFavBtn);
      if (isListRow) {
        parent.insertBefore(btn, editBtn);
      } else {
        parent.appendChild(btn);
      }
    } else if (!isListRow) {
      btn.classList.toggle('lcn-card-btn--grid', hasFavBtn);
      btn.classList.toggle('lcn-card-btn--grid-edge', !hasFavBtn);
    }

    syncButtonMeta(btn, cardEl, layout, slotEl);
  };

  const decorateSlotFallback = (slotEl: Element): void => {
    if (disposed || !slotEl.isConnected) return;
    const cardEl = slotEl.closest('[role="button"]') ?? slotEl.parentElement ?? slotEl;

    // If this card has an Edit button, decorateCardWithEditButton places the button directly
    // alongside Edit/Favorite inside the image overlay (grid/single) or row (list), keeping
    // the external action slot empty so it doesn't reserve a side strip.
    if (cardEl.querySelector(EDIT_BUTTON_SELECTOR)) {
      return;
    }

    // Skip compact favorite pills that lack an Edit button
    if (cardEl.querySelector(FAV_BUTTON_SELECTOR) && !cardEl.getAttribute('data-character-id')) {
      return;
    }

    if (!markedCards.has(cardEl)) {
      cardEl.setAttribute(CARD_ATTR, CARD_LAYOUT_SLOT);
      markedCards.add(cardEl);
    }
    attachTouchLongPress(cardEl);

    let btn = findDirectChildButton(slotEl);
    if (!btn) {
      btn = buildButton(cardEl, 'slot', slotEl, true);
      slotEl.appendChild(btn);
    }
    syncButtonMeta(btn, cardEl, 'slot', slotEl);
  };

  const scanNow = (): void => {
    if (disposed) return;
    if (typeof document === 'undefined' || !document.body) return;

    for (const btn of Array.from(injectedButtons)) {
      if (!btn.isConnected) {
        injectedButtons.delete(btn);
      }
    }
    for (const card of Array.from(markedCards)) {
      if (!card.isConnected) {
        markedCards.delete(card);
        const cleanup = touchListenerCleanups.get(card);
        if (cleanup) {
          cleanup();
          touchListenerCleanups.delete(card);
        }
        if (activeRevealedCard === card) {
          activeRevealedCard = null;
        }
      }
    }

    const editBtns = document.querySelectorAll(EDIT_BUTTON_SELECTOR);
    for (const editBtn of Array.from(editBtns)) {
      decorateCardWithEditButton(editBtn);
    }

    const slots = document.querySelectorAll(HOST_ACTION_SLOT_SELECTOR);
    for (const slot of Array.from(slots)) {
      decorateSlotFallback(slot);
    }
  };

  const scheduleScan = (): void => {
    if (disposed || scheduledHandle !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      scheduledKind = 'raf';
      scheduledHandle = requestAnimationFrame(() => {
        scheduledHandle = null;
        scheduledKind = null;
        if (typeof document !== 'undefined') {
    const onDocumentTouchStart = (e: Event): void => {
      if (!activeRevealedCard) return;
      const target = e.target;
      if (target instanceof Node && activeRevealedCard.contains(target)) {
        return;
      }
      clearRevealedCard();
    };
    document.addEventListener('touchstart', onDocumentTouchStart, { passive: true });
    documentDismissCleanup = () => {
      document.removeEventListener('touchstart', onDocumentTouchStart);
    };
  }

  scanNow();
      });
    } else {
      scheduledKind = 'timeout';
      scheduledHandle = setTimeout(() => {
        scheduledHandle = null;
        scheduledKind = null;
        if (typeof document !== 'undefined') {
    const onDocumentTouchStart = (e: Event): void => {
      if (!activeRevealedCard) return;
      const target = e.target;
      if (target instanceof Node && activeRevealedCard.contains(target)) {
        return;
      }
      clearRevealedCard();
    };
    document.addEventListener('touchstart', onDocumentTouchStart, { passive: true });
    documentDismissCleanup = () => {
      document.removeEventListener('touchstart', onDocumentTouchStart);
    };
  }

  scanNow();
      }, 16) as unknown as number;
    }
  };

  if (typeof ctx.registerDomDecorator === 'function') {
    try {
      slotDecorator = ctx.registerDomDecorator({
        target: HOST_ACTION_SLOT_SELECTOR,
        decorate: (element) => {
          const cardEl = element.closest('[role="button"]');
          const editBtn = cardEl?.querySelector(EDIT_BUTTON_SELECTOR);
          if (editBtn) {
            decorateCardWithEditButton(editBtn);
          } else {
            decorateSlotFallback(element);
          }
          return () => {
            const btn = findDirectChildButton(element);
            if (btn) {
              btn.remove();
              injectedButtons.delete(btn);
            }
          };
        },
      });
    } catch {
      slotDecorator = null;
    }
  }

  if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document.body) {
    observer = new MutationObserver(() => {
      scheduleScan();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src', 'data-character-id', 'data-spindle-character-id'],
    });
  }

  if (typeof document !== 'undefined') {
    const onDocumentTouchStart = (e: Event): void => {
      if (!activeRevealedCard) return;
      const target = e.target;
      if (target instanceof Node && activeRevealedCard.contains(target)) {
        return;
      }
      clearRevealedCard();
    };
    document.addEventListener('touchstart', onDocumentTouchStart, { passive: true });
    documentDismissCleanup = () => {
      document.removeEventListener('touchstart', onDocumentTouchStart);
    };
  }

  scanNow();

  return {
    updateIndex(nextItems) {
      items = nextItems;
      byId = new Map();
      byImageId = new Map();
      for (const item of items) {
        byId.set(item.id, item);
        if (item.imageId) {
          const list = byImageId.get(item.imageId) ?? [];
          list.push(item);
          byImageId.set(item.imageId, list);
        }
      }
      if (typeof document !== 'undefined') {
    const onDocumentTouchStart = (e: Event): void => {
      if (!activeRevealedCard) return;
      const target = e.target;
      if (target instanceof Node && activeRevealedCard.contains(target)) {
        return;
      }
      clearRevealedCard();
    };
    document.addEventListener('touchstart', onDocumentTouchStart, { passive: true });
    documentDismissCleanup = () => {
      document.removeEventListener('touchstart', onDocumentTouchStart);
    };
  }

  scanNow();
    },

    scanNow,

    destroy() {
      if (disposed) return;
      disposed = true;

      if (scheduledHandle !== null) {
        if (scheduledKind === 'raf' && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(scheduledHandle);
        } else {
          clearTimeout(scheduledHandle);
        }
        scheduledHandle = null;
        scheduledKind = null;
      }

      observer?.disconnect();
      observer = null;

      clearHoldTimer();
      clearRevealedCard();
      documentDismissCleanup?.();
      documentDismissCleanup = null;

      for (const cleanup of touchListenerCleanups.values()) {
        try {
          cleanup();
        } catch {
          // Ignore touch listener cleanup errors
        }
      }
      touchListenerCleanups.clear();

      slotDecorator?.destroy();
      slotDecorator = null;

      for (const btn of injectedButtons) {
        try {
          btn.remove();
        } catch {
          // Ignore DOM removal errors
        }
      }
      injectedButtons.clear();

      for (const card of markedCards) {
        try {
          card.removeAttribute(CARD_ATTR);
        } catch {
          // Ignore attribute cleanup errors
        }
      }
      markedCards.clear();
    },
  };
}
