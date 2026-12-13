import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CharacterDTO } from 'lumiverse-spindle-types';
import { initCreatorNotesBackend } from '../src/backend/index.js';
import { setup } from '../src/frontend.js';
import { createMockLumiverseHost } from './mock-host.js';

function tick(ms = 30): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function makeChar(id: string, name: string, overrides: Partial<CharacterDTO> = {}): CharacterDTO {
  return {
    id,
    name,
    description: '',
    personality: '',
    scenario: '',
    first_mes: '',
    mes_example: '',
    creator_notes: '',
    system_prompt: '',
    post_history_instructions: '',
    tags: [],
    alternate_greetings: [],
    creator: '',
    image_id: null,
    world_book_ids: [],
    extensions: {},
    created_at: 1000,
    updated_at: 1000,
    ...overrides,
  };
}

/** Replicates Lumiverse CharacterCard.tsx structure */
function createGridCardDom(opts: {
  id: string;
  name: string;
  creator?: string;
  imgSrc?: string;
  explicitIdAttr?: boolean;
  withSlot?: boolean;
  compact?: boolean;
  batchMode?: boolean;
  onCardClick?: () => void;
}): HTMLElement {
  const card = document.createElement('div');
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  if (opts.explicitIdAttr) {
    card.setAttribute('data-character-id', opts.id);
  }
  if (opts.onCardClick) {
    card.addEventListener('click', opts.onCardClick);
  }

  const imageWrap = document.createElement('div');
  if (opts.imgSrc) {
    const img = document.createElement('img');
    img.src = opts.imgSrc;
    img.alt = opts.name;
    imageWrap.appendChild(img);
  } else {
    const fallback = document.createElement('div');
    fallback.textContent = opts.name[0]?.toUpperCase() ?? '';
    imageWrap.appendChild(fallback);
  }

  if (opts.batchMode) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    imageWrap.appendChild(checkbox);
  } else {
    if (!opts.compact) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.title = 'Edit character';
      imageWrap.appendChild(editBtn);
    }
    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.title = 'Add to favorites';
    imageWrap.appendChild(favBtn);
  }

  if (opts.withSlot) {
    const slot = document.createElement('div');
    slot.setAttribute('data-spindle-mount', 'character_browser_card_actions');
    slot.setAttribute('data-character-id', opts.id);
    card.appendChild(slot);
  }

  const info = document.createElement('div');
  const nameEl = document.createElement('span');
  nameEl.textContent = opts.name;
  info.appendChild(nameEl);
  if (!opts.compact && opts.creator) {
    const creatorEl = document.createElement('span');
    creatorEl.textContent = opts.creator;
    info.appendChild(creatorEl);
  }

  card.appendChild(imageWrap);
  card.appendChild(info);
  return card;
}

/** Replicates Lumiverse CharacterRow.tsx structure */
function createListRowDom(opts: {
  name: string;
  creator?: string;
  imgSrc?: string;
  onRowClick?: () => void;
}): HTMLElement {
  const row = document.createElement('div');
  row.setAttribute('role', 'button');
  row.tabIndex = 0;
  if (opts.onRowClick) {
    row.addEventListener('click', opts.onRowClick);
  }

  const avatar = document.createElement('div');
  if (opts.imgSrc) {
    const img = document.createElement('img');
    img.src = opts.imgSrc;
    avatar.appendChild(img);
  }

  const info = document.createElement('div');
  const nameEl = document.createElement('span');
  nameEl.textContent = opts.name;
  info.appendChild(nameEl);
  if (opts.creator) {
    const creatorEl = document.createElement('span');
    creatorEl.textContent = `by ${opts.creator}`;
    info.appendChild(creatorEl);
  }

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.title = 'Edit character';

  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.title = 'Remove from favorites';

  row.appendChild(avatar);
  row.appendChild(info);
  row.appendChild(editBtn);
  row.appendChild(favBtn);
  return row;
}

describe('Creator Notes frontend + mock Lumiverse host', () => {
  test('requires frontend-uuid-v1 capability and never references crypto.randomUUID', () => {
    const missingUuidHost = createMockLumiverseHost({ frontendCapabilities: {} });
    expect(() => setup(missingUuidHost.ctx)).toThrow('requires frontend-uuid-v1');

    const rootDir = join(import.meta.dir, '..');
    for (const rel of [
      'src/frontend.ts',
      'src/frontend/app.ts',
      'src/frontend/card-injector.ts',
      'src/frontend/notes-tab.ts',
      'src/backend/index.ts',
      'src/backend/notes-service.ts',
    ]) {
      const text = readFileSync(join(rootDir, rel), 'utf8');
      expect(text.includes('randomUUID')).toBe(false);
    }

    const distFrontend = join(rootDir, 'dist', 'frontend.js');
    if (existsSync(distFrontend)) {
      expect(readFileSync(distFrontend, 'utf8').includes('randomUUID')).toBe(false);
    }
  });

  test('injects button on grid cards & list rows, skips compact favorites and batch cards, and opens notes tab without clicking into card', async () => {
    const host = createMockLumiverseHost({
      characters: [
        makeChar('c1', 'Lyra', {
          creator: 'Astra',
          creator_notes: '# Welcome\nUse **bold** tips and [guide](https://example.com) or [bad](javascript:alert(1)).',
          tags: ['Fantasy', 'Adventure'],
          image_id: 'img-lyra',
        }),
        makeChar('c2', 'Kael', {
          creator: 'Vex',
          creator_notes: 'Kael has secret notes.',
        }),
        makeChar('c3', 'Twin', {
          creator: 'Nova',
          creator_notes: 'Shared image notes!',
          image_id: 'img-lyra',
        }),
      ],
    });

    let cardOpenedCount = 0;
    const gridCard = createGridCardDom({
      id: 'c1',
      name: 'Lyra',
      creator: 'Astra',
      imgSrc: '/api/v1/images/img-lyra?size=lg',
      onCardClick: () => {
        cardOpenedCount += 1;
      },
    });
    const twinCard = createGridCardDom({
      id: 'c3',
      name: 'Twin',
      creator: 'Nova',
      imgSrc: '/api/v1/images/img-lyra?size=lg',
      onCardClick: () => {
        cardOpenedCount += 1;
      },
    });
    const listRow = createListRowDom({
      name: 'Kael',
      creator: 'Vex',
      onRowClick: () => {
        cardOpenedCount += 1;
      },
    });
    const compactFavCard = createGridCardDom({
      id: 'c1',
      name: 'Lyra',
      compact: true,
      imgSrc: '/api/v1/images/img-lyra?size=sm',
    });
    const batchCard = createGridCardDom({
      id: 'c2',
      name: 'Kael',
      batchMode: true,
    });

    document.body.append(gridCard, twinCard, listRow, compactFavCard, batchCard);

    const disposeBackend = initCreatorNotesBackend(host.spindle);
    const disposeFrontend = setup(host.ctx);
    await tick();

    expect(host.drawerTabs).toHaveLength(1);
    expect(host.injectedStyles).toHaveLength(1);

    // Compact FavoritesSlider card & batch-mode card must NOT get our button
    expect(compactFavCard.querySelector('.lcn-card-btn')).toBeNull();
    expect(batchCard.querySelector('.lcn-card-btn')).toBeNull();

    // Grid cards & list row DO get the button
    const lyraBtn = gridCard.querySelector('.lcn-card-btn') as HTMLButtonElement;
    const twinBtn = twinCard.querySelector('.lcn-card-btn') as HTMLButtonElement;
    const kaelBtn = listRow.querySelector('.lcn-card-btn') as HTMLButtonElement;
    expect(lyraBtn).not.toBeNull();
    expect(lyraBtn.classList.contains('is-has-notes')).toBe(true);
    expect(twinBtn).not.toBeNull();
    expect(kaelBtn).not.toBeNull();
    expect(kaelBtn.classList.contains('lcn-card-btn--list')).toBe(true);

    // Clicking Lyra's button opens Creator Notes tab without opening the card
    lyraBtn.click();
    await tick();

    expect(cardOpenedCount).toBe(0);
    expect(host.drawerTabs[0]!.activatedCount).toBe(1);

    const tabRoot = host.drawerTabs[0]!.handle.root;
    expect(tabRoot.textContent).toContain('Lyra');
    expect(tabRoot.textContent).toContain('by Astra');
    expect(tabRoot.textContent).toContain('Welcome');
    expect(tabRoot.querySelector('strong')?.textContent).toBe('bold');
    const links = tabRoot.querySelectorAll('.lcn-notes-body a[href]');
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute('href')).toBe('https://example.com');

    // Clicking Twin (same image_id, disambiguated by name/creator) loads Twin's notes
    twinBtn.click();
    await tick();
    expect(cardOpenedCount).toBe(0);
    expect(tabRoot.textContent).toContain('Twin');
    expect(tabRoot.textContent).toContain('Shared image notes!');

    // Clicking List row button (resolved via name+creator fallback) loads Kael's notes
    kaelBtn.click();
    await tick();
    expect(cardOpenedCount).toBe(0);
    expect(tabRoot.textContent).toContain('Kael');
    expect(tabRoot.textContent).toContain('Kael has secret notes.');

    // Toggle Formatted -> Raw
    const rawBtn = Array.from(tabRoot.querySelectorAll('button.lcn-seg-btn')).find(
      (b) => b.textContent === 'Raw',
    ) as HTMLButtonElement;
    rawBtn.click();
    expect(tabRoot.querySelector('pre.lcn-raw-pre')?.textContent).toBe('Kael has secret notes.');

    disposeFrontend();
    disposeBackend();
  });

  test('supports late-arriving virtualized cards, recycled list rows, and keeps host flex slot empty on grid cards', async () => {
    const host = createMockLumiverseHost({
      characters: [
        makeChar('c1', 'Alpha', { creator_notes: 'Alpha notes' }),
        makeChar('c2', 'Beta', { creator_notes: 'Beta notes' }),
      ],
      omitUiEvents: true,
      omitOnTeardown: true,
    });

    const disposeBackend = initCreatorNotesBackend(host.spindle);
    const disposeFrontend = setup(host.ctx);
    await tick();

    // Virtualized grid card with external character_browser_card_actions slot mounts late
    const slotCard = createGridCardDom({
      id: 'c1',
      name: 'Alpha',
      withSlot: true,
      imgSrc: '/api/v1/images/unknown-img?size=lg',
    });
    document.body.appendChild(slotCard);
    await tick(40);

    const hostSlot = slotCard.querySelector(
      '[data-spindle-mount="character_browser_card_actions"]',
    ) as HTMLElement;
    expect(hostSlot.childElementCount).toBe(0);

    const gridBtn = slotCard.querySelector('.lcn-card-btn--grid') as HTMLButtonElement;
    expect(gridBtn).not.toBeNull();
    expect(gridBtn.dataset.lcnCharacterId).toBe('c1');

    gridBtn.click();
    await tick();
    expect(host.drawerTabs[0]!.handle.root.textContent).toContain('Alpha notes');

    // List row recycled in-place (img.src changes from c1 to c2)
    const row = createListRowDom({
      name: 'Alpha',
      imgSrc: '/api/v1/characters/c1/avatar?size=sm',
    });
    document.body.appendChild(row);
    await tick(40);

    const rowBtn = row.querySelector('.lcn-card-btn') as HTMLButtonElement;
    expect(rowBtn).not.toBeNull();
    expect(rowBtn.dataset.lcnCharacterId).toBe('c1');

    // Simulate React recycling row for c2
    (row.querySelector('img') as HTMLImageElement).src = '/api/v1/characters/c2/avatar?size=sm';
    row.querySelector('span')!.textContent = 'Beta';
    await tick(40);

    rowBtn.click();
    await tick();
    expect(host.drawerTabs[0]!.handle.root.textContent).toContain('Beta notes');

    disposeFrontend();
    disposeBackend();
  });

  test('renders rich inline-styled HTML and mixed Markdown safely while stripping unsafe scripts and styles', async () => {
    const richNotes = [
      '    <p style="text-align: center;"><strong>"Knight quote"</strong></p>',
      '    <p style="text-align: center;">Line one.<br><br><span style="font-size: 16px; color: rgb(83, 195, 193); position: fixed; background: url(javascript:alert(1));">INGREDIENTS</span></p>',
      '<details><summary>Spoilers</summary>\n\n- Hidden **detail**\n\n</details>',
      '<script>window.__xss = true;</script>',
      '<img src="https://example.com/banner.png" onerror="alert(1)" alt="Banner">',
    ].join('\n');

    const host = createMockLumiverseHost({
      characters: [makeChar('c1', 'Eamonn', { creator_notes: richNotes })],
    });

    const card = createGridCardDom({
      id: 'c1',
      name: 'Eamonn',
      imgSrc: '/api/v1/characters/c1/avatar?size=lg',
    });
    document.body.appendChild(card);

    const disposeBackend = initCreatorNotesBackend(host.spindle);
    const disposeFrontend = setup(host.ctx);
    await tick();

    (card.querySelector('.lcn-card-btn') as HTMLButtonElement).click();
    await tick();

    const body = host.drawerTabs[0]!.handle.root.querySelector('.lcn-notes-body') as HTMLElement;
    expect(body).not.toBeNull();
    // Should render HTML elements, not literal "<p style=..." text
    expect(body.textContent).not.toContain('<p');
    expect(body.textContent).toContain('"Knight quote"');
    expect(body.textContent).toContain('INGREDIENTS');
    expect(body.querySelector('p')?.getAttribute('style')).toContain('text-align: center');
    const coloredSpan = body.querySelector('span');
    expect(coloredSpan?.getAttribute('style')).toContain('color: rgb(83, 195, 193)');
    expect(coloredSpan?.getAttribute('style')).not.toContain('position');
    expect(coloredSpan?.getAttribute('style')).not.toContain('javascript:');
    expect(body.querySelector('details summary')?.textContent).toBe('Spoilers');
    expect(body.querySelector('script')).toBeNull();
    expect(body.querySelector('img')?.getAttribute('onerror')).toBeNull();

    disposeFrontend();
    disposeBackend();
  });

  test('prompts for missing characters permission when card is clicked and auto-loads notes once granted', async () => {
    const host = createMockLumiverseHost({
      characters: [makeChar('c1', 'Seraphina', { creator_notes: 'Granted notes!' })],
      permissions: [],
    });

    const card = createGridCardDom({
      id: 'c1',
      name: 'Seraphina',
      imgSrc: '/api/v1/characters/c1/avatar?size=lg',
    });
    document.body.appendChild(card);

    const disposeBackend = initCreatorNotesBackend(host.spindle);
    const disposeFrontend = setup(host.ctx);
    await tick();

    const btn = card.querySelector('.lcn-card-btn') as HTMLButtonElement;
    btn.click();
    await tick();

    const tabRoot = host.drawerTabs[0]!.handle.root;
    expect(tabRoot.textContent).toContain('Grant "characters" permission');

    const grantBtn = Array.from(tabRoot.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Grant Permission'),
    ) as HTMLButtonElement;
    grantBtn.click();
    await tick(40);

    expect(host.permissionRequests).toHaveLength(1);
    expect(tabRoot.textContent).toContain('Seraphina');
    expect(tabRoot.textContent).toContain('Granted notes!');

    disposeFrontend();
    disposeBackend();
  });

  test('cleans up injected card buttons, styles, listeners, and handles USER_LOGGED_OUT + re-init', async () => {
    const host = createMockLumiverseHost({
      characters: [makeChar('c1', 'Lyra', { creator_notes: 'Notes' })],
    });

    const card = createGridCardDom({
      id: 'c1',
      name: 'Lyra',
      imgSrc: '/api/v1/characters/c1/avatar?size=lg',
    });
    document.body.appendChild(card);

    const disposeBackend1 = initCreatorNotesBackend(host.spindle);
    const disposeFrontend1 = setup(host.ctx);
    await tick();

    expect(card.querySelectorAll('.lcn-card-btn')).toHaveLength(1);
    expect(card.getAttribute('data-lcn-card')).toBe('grid');

    host.setKeyboardState({
      visible: true,
      insetBottom: 240,
      viewportWidth: 390,
      viewportHeight: 600,
    });
    const shell = host.drawerTabs[0]!.handle.root.querySelector('.lcn-root') as HTMLElement;
    expect(shell.style.getPropertyValue('--lcn-keyboard-inset')).toBe('240px');

    // USER_LOGGED_OUT clears cached items
    host.emitFrontendEvent('USER_LOGGED_OUT', {});
    await tick();
    expect(host.drawerTabs[0]!.handle.root.textContent).toContain('No characters found.');

    // Teardown removes all injected DOM and listeners
    disposeFrontend1();
    disposeBackend1();

    expect(card.querySelectorAll('.lcn-card-btn')).toHaveLength(0);
    expect(card.getAttribute('data-lcn-card')).toBeNull();
    expect(host.injectedStyles).toHaveLength(0);
    expect(host.drawerTabs[0]!.destroyed).toBe(true);
    expect(host.getListenerCounts().frontendMsgHandlers).toBe(0);
    expect(host.getListenerCounts().backendMsgHandlers).toBe(0);
    expect(host.getListenerCounts().frontendEvents).toBe(0);
    expect(host.getListenerCounts().backendEvents).toBe(0);
    expect(host.getListenerCounts().domDecorators).toBe(0);

    // Re-init creates cleanly without duplicates
    const disposeBackend2 = initCreatorNotesBackend(host.spindle);
    const disposeFrontend2 = setup(host.ctx);
    await tick();

    expect(card.querySelectorAll('.lcn-card-btn')).toHaveLength(1);
    expect(host.getListenerCounts().frontendMsgHandlers).toBe(1);

    disposeFrontend2();
    disposeBackend2();
  });

  test('recovers when initial WebSocket send is dropped before CONNECTED and surfaces index errors in library view', async () => {
    const host = createMockLumiverseHost({
      characters: [makeChar('c1', 'Aria', { creator_notes: 'Loaded after WS connect!' })],
      dropInitialSendToBackendCount: 1,
    });

    const card = createGridCardDom({
      id: 'c1',
      name: 'Aria',
      imgSrc: '/api/v1/images/aria-img?size=lg',
    });
    document.body.appendChild(card);

    const disposeBackend = initCreatorNotesBackend(host.spindle);
    const disposeFrontend = setup(host.ctx);
    await tick();

    // Initial message was dropped before WS connected
    expect(host.drawerTabs[0]!.handle.root.textContent).toContain('Loading characters...');

    // WS connects -> triggers refreshIndex automatically
    host.emitFrontendEvent('CONNECTED', {});
    await tick(40);

    expect(host.drawerTabs[0]!.handle.root.textContent).toContain('Aria');
    const btn = card.querySelector('.lcn-card-btn') as HTMLButtonElement;
    expect(btn.dataset.lcnCharacterId).toBe('c1');

    btn.click();
    await tick();
    expect(host.drawerTabs[0]!.handle.root.textContent).toContain('Loaded after WS connect!');

    disposeFrontend();
    disposeBackend();
  });

  test('handles large libraries (>450 cards) with progressive paging and instant card-click lookup', async () => {
    const manyChars = Array.from({ length: 450 }, (_, i) =>
      makeChar(`c-${i}`, `Hero ${i}`, {
        creator: `Creator ${i}`,
        image_id: `img-${i}`,
        creator_notes: `Notes for Hero ${i}`,
      }),
    );

    const host = createMockLumiverseHost({ characters: manyChars });

    // Card for character #449 (not in page 0)
    const card = createGridCardDom({
      id: 'c-449',
      name: 'Hero 449',
      creator: 'Creator 449',
      imgSrc: '/api/v1/images/img-449?size=lg',
    });
    document.body.appendChild(card);

    const disposeBackend = initCreatorNotesBackend(host.spindle);
    const disposeFrontend = setup(host.ctx);

    // Click immediately before all pages finish
    await tick(5);
    const btn = card.querySelector('.lcn-card-btn') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    btn.click();
    await tick(60);

    const tabRoot = host.drawerTabs[0]!.handle.root;
    expect(tabRoot.textContent).toContain('Hero 449');
    expect(tabRoot.textContent).toContain('Notes for Hero 449');

    // Wait for remaining pages to finish loading in background
    await tick(100);
    const allCharsBtn = Array.from(tabRoot.querySelectorAll('button.lcn-btn')).find(
      (b) => b.textContent === 'All Characters',
    ) as HTMLButtonElement;
    allCharsBtn.click();
    await tick();

    // Caps rendered list items at 100 with Show more button
    expect(tabRoot.querySelectorAll('.lcn-list-item')).toHaveLength(100);
    expect(tabRoot.textContent).toContain('Show more (350 remaining)');

    disposeFrontend();
    disposeBackend();
  });

  test('only reveals touch card button after press-and-hold and suppresses accidental card open on release', async () => {
    const host = createMockLumiverseHost({
      characters: [makeChar('c1', 'Lyra', { creator_notes: 'Touch notes' })],
    });

    let cardOpenedCount = 0;
    const card = createGridCardDom({
      id: 'c1',
      name: 'Lyra',
      imgSrc: '/api/v1/characters/c1/avatar?size=lg',
      onCardClick: () => {
        cardOpenedCount += 1;
      },
    });
    const outside = document.createElement('div');
    document.body.append(card, outside);

    const disposeBackend = initCreatorNotesBackend(host.spindle);
    const disposeFrontend = setup(host.ctx);
    await tick();

    // CSS must not force buttons visible under @media (hover: none)
    expect(host.injectedStyles[0]).not.toContain('opacity: 0.88');

    const makeTouchEvent = (type: string, clientX: number, clientY: number) => {
      const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & {
        touches: Array<{ clientX: number; clientY: number }>;
      };
      ev.touches = type === 'touchend' ? [] : [{ clientX, clientY }];
      return ev;
    };

    // Quick tap should NOT reveal
    card.dispatchEvent(makeTouchEvent('touchstart', 50, 50));
    await tick(100);
    card.dispatchEvent(makeTouchEvent('touchend', 50, 50));
    expect(card.getAttribute('data-lcn-touch-revealed')).toBeNull();

    // Drag/scroll (>10px) should NOT reveal
    card.dispatchEvent(makeTouchEvent('touchstart', 50, 50));
    card.dispatchEvent(makeTouchEvent('touchmove', 50, 80));
    await tick(700);
    expect(card.getAttribute('data-lcn-touch-revealed')).toBeNull();

    // Press-and-hold (~650ms) reveals button and suppresses release click on card
    card.dispatchEvent(makeTouchEvent('touchstart', 50, 50));
    await tick(700);
    expect(card.getAttribute('data-lcn-touch-revealed')).toBe('true');

    card.dispatchEvent(makeTouchEvent('touchend', 50, 50));
    card.click();
    expect(cardOpenedCount).toBe(0);

    // Tapping outside clears revealed state
    outside.dispatchEvent(makeTouchEvent('touchstart', 200, 200));
    expect(card.getAttribute('data-lcn-touch-revealed')).toBeNull();

    disposeFrontend();
    disposeBackend();
  });
});
