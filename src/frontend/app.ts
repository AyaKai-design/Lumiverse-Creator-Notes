import type { SpindleFrontendContext, SpindleFrontendTeardown } from 'lumiverse-spindle-types';
import type {
  BackendToFrontendMessage,
  CharacterNoteIndexItem,
  CharacterNotesDetail,
  FrontendToBackendMessage,
} from '../shared/protocol.js';
import { createCardInjector, type CardOpenTarget } from './card-injector.js';
import { DisposerStack, NOTES_TAB_ICON_SVG } from './dom-utils.js';
import { CreatorNotesTabView } from './notes-tab.js';
import { CREATOR_NOTES_CSS } from './styles.js';

const REQUEST_TIMEOUT_MS = 15_000;
const INDEX_PAGE_SIZE = 200;
const MAX_RECENT = 6;

interface PendingRequest {
  resolve: (msg: BackendToFrontendMessage) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isBackendMessage(payload: unknown): payload is BackendToFrontendMessage {
  return (
    isRecord(payload) &&
    typeof payload.type === 'string' &&
    payload.type.startsWith('lcn:')
  );
}

function coerceDetailFromHostCharacter(raw: unknown, fallbackId: string): CharacterNotesDetail | null {
  if (!isRecord(raw) || typeof raw.name !== 'string') return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : fallbackId,
    name: raw.name || 'Unnamed Character',
    creator: typeof raw.creator === 'string' ? raw.creator : '',
    creatorNotes: typeof raw.creator_notes === 'string' ? raw.creator_notes : '',
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
    imageId: typeof raw.image_id === 'string' ? raw.image_id : null,
    avatarUrl: typeof raw.avatar_url === 'string' ? raw.avatar_url : null,
    updatedAt: typeof raw.updated_at === 'number' ? raw.updated_at : 0,
  };
}

function detailToIndexItem(detail: CharacterNotesDetail): CharacterNoteIndexItem {
  const trimmed = detail.creatorNotes.trim();
  return {
    id: detail.id,
    name: detail.name,
    creator: detail.creator,
    tags: [...detail.tags],
    imageId: detail.imageId,
    avatarUrl: detail.avatarUrl,
    hasNotes: trimmed.length > 0,
    notesLength: trimmed.length,
    updatedAt: detail.updatedAt,
  };
}

function matchTargetInIndex(
  target: CardOpenTarget,
  items: readonly CharacterNoteIndexItem[],
): string | null {
  if (target.characterId) return target.characterId;
  if (target.imageId) {
    const byImg = items.filter((item) => item.imageId === target.imageId);
    if (byImg.length === 1) return byImg[0]!.id;
    if (byImg.length > 1 && target.nameHint) {
      const exactImg = byImg.find((item) => item.name === target.nameHint);
      if (exactImg) return exactImg.id;
    }
  }
  if (!target.nameHint) return null;

  const nameLower = target.nameHint.toLowerCase();
  const creatorLower = target.creatorHint?.toLowerCase() ?? null;

  const exact = items.find(
    (item) =>
      item.name === target.nameHint &&
      (!target.creatorHint || item.creator === target.creatorHint),
  );
  if (exact) return exact.id;

  const ci = items.find(
    (item) =>
      item.name.toLowerCase() === nameLower &&
      (!creatorLower || item.creator.toLowerCase() === creatorLower),
  );
  return ci?.id ?? null;
}

export function initCreatorNotesFrontend(
  ctx: SpindleFrontendContext,
): SpindleFrontendTeardown {
  if (!ctx.uuid || (ctx.host.capabilities['frontend-uuid-v1'] ?? 0) < 1) {
    throw new Error('Creator Notes requires frontend-uuid-v1. Update Lumiverse.');
  }
  const frontendUuid = ctx.uuid;

  const disposers = new DisposerStack();
  const pending = new Map<string, PendingRequest>();
  const notesCache = new Map<string, CharacterNotesDetail>();
  const retryTimers = new Set<ReturnType<typeof setTimeout>>();

  let indexItems: CharacterNoteIndexItem[] = [];
  let indexById = new Map<string, CharacterNoteIndexItem>();
  let totalCharacters = 0;
  let loadingIndex = false;
  let hasCharactersPermission = true;
  let hasReceivedFirstPage = false;
  let selectedCharacterId: string | null = null;
  let pendingOpenTarget: CardOpenTarget | null = null;
  let recentIds: string[] = [];
  let searchResults: CharacterNoteIndexItem[] | null = null;
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let activeLoadSerial = 0;
  let activeIndexSerial = 0;
  let activeSearchSerial = 0;

  const clearRetryTimers = (): void => {
    for (const timer of retryTimers) {
      clearTimeout(timer);
    }
    retryTimers.clear();
  };

  disposers.add(() => {
    clearRetryTimers();
    if (searchDebounceTimer !== null) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    for (const req of pending.values()) {
      clearTimeout(req.timer);
      req.reject(new Error('Creator Notes unloaded.'));
    }
    pending.clear();
  });

  disposers.add(ctx.dom.addStyle(CREATOR_NOTES_CSS));

  const drawerTab = ctx.ui.registerDrawerTab({
    id: 'creator-notes',
    title: 'Creator Notes',
    shortName: 'Notes',
    headerTitle: 'Creator Notes',
    description: 'View character creator notes directly from cards or browse all notes.',
    keywords: ['creator', 'notes', 'card', 'info', 'readme'],
    iconSvg: NOTES_TAB_ICON_SVG,
    guide: {
      title: 'Creator Notes Viewer',
      markdown: [
        '### Creator Notes',
        '- **From any character card:** Click the **Notes** icon in the card action area (alongside Edit and Favorite) to open that character\'s creator notes directly in this tab.',
        '- **Formatted or Raw:** Toggle between formatted Markdown/HTML and raw plain text, or copy notes to your clipboard in one click.',
        '- **Browse & Search:** Use **All Characters** to search your library and filter to cards that have creator notes.',
      ].join('\n'),
    },
  });
  disposers.add(() => drawerTab.destroy());

  const sendRequest = <T extends FrontendToBackendMessage>(
    build: (requestId: string) => T,
  ): Promise<BackendToFrontendMessage> => {
    if (disposers.isDisposed) {
      return Promise.reject(new Error('Creator Notes is disposed.'));
    }
    const requestId = frontendUuid.v4();
    const message = build(requestId);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error('Creator Notes request timed out.'));
      }, REQUEST_TIMEOUT_MS);

      pending.set(requestId, { resolve, reject, timer });
      try {
        ctx.sendToBackend(message);
      } catch (err) {
        clearTimeout(timer);
        pending.delete(requestId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  };

  const recordRecent = (characterId: string): void => {
    recentIds = [characterId, ...recentIds.filter((id) => id !== characterId)].slice(0, MAX_RECENT);
  };

  const upsertIndexItem = (item: CharacterNoteIndexItem): void => {
    const existing = indexById.get(item.id);
    indexById.set(item.id, item);
    if (existing) {
      indexItems = indexItems.map((entry) => (entry.id === item.id ? item : entry));
    } else {
      indexItems = [...indexItems, item];
    }
    cardInjector.updateIndex(indexItems);
  };

  const syncView = (options?: {
    openDetail?: boolean;
    loading?: boolean;
    error?: string | null;
  }): void => {
    if (disposers.isDisposed) return;
    const detail = selectedCharacterId ? notesCache.get(selectedCharacterId) ?? null : null;
    tabView.setState(
      {
        hasCharactersPermission,
        indexItems,
        totalCharacters,
        loadingIndex,
        searchResults,
        selectedCharacterId,
        detail,
        loading: options?.loading ?? false,
        error: options?.error ?? null,
        pendingNameHint: pendingOpenTarget?.nameHint ?? null,
        recentIds,
      },
      { openDetail: options?.openDetail },
    );
  };

  const tryHostCharacterFallback = async (
    characterId: string,
  ): Promise<CharacterNotesDetail | null> => {
    if (!ctx.characters || typeof ctx.characters.get !== 'function') return null;
    try {
      const raw = await ctx.characters.get(characterId);
      return coerceDetailFromHostCharacter(raw, characterId);
    } catch {
      return null;
    }
  };

  const openCharacterNotes = async (
    characterId: string,
    options?: { forceRefresh?: boolean; activateTab?: boolean },
  ): Promise<void> => {
    if (disposers.isDisposed) return;
    const cleanId = characterId.trim();
    if (!cleanId) return;

    selectedCharacterId = cleanId;
    pendingOpenTarget = null;
    recordRecent(cleanId);
    tabView.showCharacterDetail(cleanId);

    if (options?.activateTab !== false) {
      drawerTab.activate();
    }

    const cached = !options?.forceRefresh ? notesCache.get(cleanId) ?? null : null;
    syncView({ openDetail: true, loading: !cached, error: null });

    const loadSerial = ++activeLoadSerial;
    try {
      const reply = await sendRequest((requestId) => ({
        type: 'lcn:get_notes',
        requestId,
        characterId: cleanId,
      }));
      if (disposers.isDisposed || loadSerial !== activeLoadSerial || selectedCharacterId !== cleanId) {
        return;
      }

      if (reply.type === 'lcn:notes') {
        if (reply.missingPermission) {
          const fallbackDetail = await tryHostCharacterFallback(cleanId);
          if (disposers.isDisposed || loadSerial !== activeLoadSerial || selectedCharacterId !== cleanId) {
            return;
          }
          if (fallbackDetail) {
            notesCache.set(cleanId, fallbackDetail);
            upsertIndexItem(detailToIndexItem(fallbackDetail));
            syncView({ openDetail: true, loading: false, error: null });
            return;
          }
          hasCharactersPermission = false;
          syncView({ openDetail: true, loading: false, error: null });
          return;
        }
        if (!reply.ok || !reply.detail) {
          const fallbackDetail = await tryHostCharacterFallback(cleanId);
          if (disposers.isDisposed || loadSerial !== activeLoadSerial || selectedCharacterId !== cleanId) {
            return;
          }
          if (fallbackDetail) {
            notesCache.set(cleanId, fallbackDetail);
            upsertIndexItem(detailToIndexItem(fallbackDetail));
            syncView({ openDetail: true, loading: false, error: null });
            return;
          }
          syncView({
            openDetail: true,
            loading: false,
            error: reply.error ?? 'Could not load creator notes.',
          });
          return;
        }
        hasCharactersPermission = true;
        notesCache.set(cleanId, reply.detail);
        upsertIndexItem(detailToIndexItem(reply.detail));
        syncView({ openDetail: true, loading: false, error: null });
      }
    } catch (error) {
      if (disposers.isDisposed || loadSerial !== activeLoadSerial || selectedCharacterId !== cleanId) {
        return;
      }
      const fallbackDetail = await tryHostCharacterFallback(cleanId);
      if (disposers.isDisposed || loadSerial !== activeLoadSerial || selectedCharacterId !== cleanId) {
        return;
      }
      if (fallbackDetail) {
        notesCache.set(cleanId, fallbackDetail);
        upsertIndexItem(detailToIndexItem(fallbackDetail));
        syncView({ openDetail: true, loading: false, error: null });
        return;
      }
      syncView({
        openDetail: true,
        loading: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const findAndOpenCharacterNotes = async (target: CardOpenTarget): Promise<void> => {
    if (disposers.isDisposed) return;

    pendingOpenTarget = target;
    selectedCharacterId = null;
    tabView.showCharacterDetail(null);
    drawerTab.activate();
    syncView({ openDetail: true, loading: true, error: null });

    const loadSerial = ++activeLoadSerial;
    try {
      const reply = await sendRequest((requestId) => ({
        type: 'lcn:find_and_open_notes',
        requestId,
        characterId: target.characterId,
        imageId: target.imageId,
        nameHint: target.nameHint,
        creatorHint: target.creatorHint,
      }));
      if (disposers.isDisposed || loadSerial !== activeLoadSerial) return;

      if (reply.type === 'lcn:notes') {
        if (reply.missingPermission) {
          pendingOpenTarget = null;
          hasCharactersPermission = false;
          syncView({ openDetail: true, loading: false, error: null });
          return;
        }
        if (!reply.ok || !reply.detail) {
          pendingOpenTarget = null;
          syncView({
            openDetail: true,
            loading: false,
            error: reply.error ?? 'Could not load creator notes.',
          });
          return;
        }
        pendingOpenTarget = null;
        hasCharactersPermission = true;
        selectedCharacterId = reply.detail.id;
        notesCache.set(reply.detail.id, reply.detail);
        upsertIndexItem(detailToIndexItem(reply.detail));
        recordRecent(reply.detail.id);
        tabView.showCharacterDetail(reply.detail.id);
        syncView({ openDetail: true, loading: false, error: null });
      }
    } catch (error) {
      if (disposers.isDisposed || loadSerial !== activeLoadSerial) return;
      pendingOpenTarget = null;
      syncView({
        openDetail: true,
        loading: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const refreshIndex = async (options?: { force?: boolean }): Promise<void> => {
    if (disposers.isDisposed) return;
    if (loadingIndex && !options?.force) return;

    const indexSerial = ++activeIndexSerial;
    loadingIndex = true;
    const accumulated: CharacterNoteIndexItem[] = [];
    const accumulatedMap = new Map<string, CharacterNoteIndexItem>();

    if (indexItems.length === 0) {
      syncView({ loading: true, error: null });
    } else {
      syncView({ error: null });
    }

    try {
      let offset = 0;

      while (!disposers.isDisposed && indexSerial === activeIndexSerial) {
        const reply = await sendRequest((requestId) => ({
          type: 'lcn:get_index_page',
          requestId,
          offset,
          limit: INDEX_PAGE_SIZE,
        }));
        if (disposers.isDisposed || indexSerial !== activeIndexSerial) return;

        if (reply.type !== 'lcn:index_page') break;

        hasReceivedFirstPage = true;
        clearRetryTimers();
        hasCharactersPermission = reply.page.hasCharactersPermission;
        totalCharacters = reply.page.total;

        if (reply.error) {
          loadingIndex = false;
          syncView({ loading: false, error: reply.error });
          return;
        }

        if (!hasCharactersPermission) {
          indexItems = [];
          indexById = new Map();
          totalCharacters = 0;
          loadingIndex = false;
          cardInjector.updateIndex(indexItems);
          syncView({ loading: false, error: null });
          return;
        }

        for (const item of reply.page.characters) {
          if (!accumulatedMap.has(item.id)) {
            accumulatedMap.set(item.id, item);
            accumulated.push(item);
          }
        }

        // Update progressively so the UI & card injector never wait for huge libraries
        indexItems = [...accumulated];
        indexById = new Map(accumulatedMap);
        cardInjector.updateIndex(indexItems);

        if (!reply.page.hasMore || reply.page.characters.length === 0) {
          break;
        }

        syncView({ loading: false, error: null });
        offset += reply.page.characters.length;

        // Yield briefly between pages so card click requests take priority
        await new Promise((r) => setTimeout(r, 10));
      }

      if (disposers.isDisposed || indexSerial !== activeIndexSerial) return;
      loadingIndex = false;
      syncView({ loading: false, error: null });
    } catch (error) {
      if (disposers.isDisposed || indexSerial !== activeIndexSerial) return;
      loadingIndex = false;
      syncView({
        loading: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const handleSearchQuery = (query: string): void => {
    if (searchDebounceTimer !== null) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }

    const trimmed = query.trim();
    if (!trimmed) {
      activeSearchSerial += 1;
      searchResults = null;
      syncView();
      return;
    }

    // If the full library is already loaded, local filtering handles everything
    if (!loadingIndex && indexItems.length >= totalCharacters && hasReceivedFirstPage) {
      searchResults = null;
      return;
    }

    const searchSerial = ++activeSearchSerial;
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      void (async () => {
        try {
          const reply = await sendRequest((requestId) => ({
            type: 'lcn:search_characters',
            requestId,
            query: trimmed,
          }));
          if (disposers.isDisposed || searchSerial !== activeSearchSerial) return;
          if (reply.type === 'lcn:search_results' && reply.characters.length > 0) {
            searchResults = reply.characters;
            for (const item of reply.characters) {
              upsertIndexItem(item);
            }
            syncView();
          }
        } catch {
          // Local filtering remains active on search fallback failure
        }
      })();
    }, 200);
  };

  const handleRequestPermission = async (): Promise<void> => {
    try {
      await ctx.permissions.request(['characters'], {
        reason: 'Creator Notes needs access to read your character cards and display their creator notes.',
      });
      await refreshIndex({ force: true });
      if (selectedCharacterId) {
        await openCharacterNotes(selectedCharacterId, { forceRefresh: true, activateTab: false });
      }
    } catch (error) {
      if (!disposers.isDisposed) {
        syncView({
          error: error instanceof Error ? error.message : 'Permission request declined.',
        });
      }
    }
  };

  const tabView = new CreatorNotesTabView(drawerTab.root, {
    onSelectCharacter: (characterId) => {
      void openCharacterNotes(characterId, { activateTab: false });
    },
    onRefresh: (characterId) => {
      if (characterId) {
        void openCharacterNotes(characterId, { forceRefresh: true, activateTab: false });
      } else {
        void refreshIndex({ force: true });
      }
    },
    onRequestPermission: () => {
      void handleRequestPermission();
    },
    onSearchQuery: handleSearchQuery,
  });
  disposers.add(() => tabView.destroy());

  const cardInjector = createCardInjector(ctx, {
    onOpenNotes: (target) => {
      const resolvedId = matchTargetInIndex(target, indexItems);
      if (resolvedId) {
        void openCharacterNotes(resolvedId, { activateTab: true });
        return;
      }
      // Fast O(1) targeted lookup when full library isn't loaded yet
      void findAndOpenCharacterNotes(target);
    },
  });
  disposers.add(() => cardInjector.destroy());

  if (ctx.ui.events) {
    try {
      const kb = ctx.ui.events.getKeyboardState();
      tabView.setKeyboardInset(kb.visible ? kb.insetBottom : 0);
      disposers.add(
        ctx.ui.events.onKeyboardChange((state) => {
          tabView.setKeyboardInset(state.visible ? state.insetBottom : 0);
        }),
      );
      if (typeof ctx.ui.events.onDrawerChange === 'function') {
        disposers.add(
          ctx.ui.events.onDrawerChange((state) => {
            if (state.open && state.tabId === drawerTab.tabId && !hasReceivedFirstPage) {
              void refreshIndex({ force: true });
            }
          }),
        );
      }
    } catch {
      // Optional UI event listeners unavailable
    }
  }

  disposers.add(
    drawerTab.onActivate(() => {
      if (!hasReceivedFirstPage || (!loadingIndex && indexItems.length === 0)) {
        void refreshIndex({ force: true });
      }
    }),
  );

  disposers.add(
    ctx.events.on('CONNECTED', () => {
      if (!hasReceivedFirstPage) {
        void refreshIndex({ force: true });
      }
    }),
  );

  disposers.add(
    ctx.onBackendMessage((payload) => {
      if (disposers.isDisposed || !isBackendMessage(payload)) return;

      if ('requestId' in payload && typeof payload.requestId === 'string' && payload.requestId) {
        const req = pending.get(payload.requestId);
        if (req) {
          clearTimeout(req.timer);
          pending.delete(payload.requestId);
          req.resolve(payload);
        }
      }

      if (payload.type === 'lcn:index_invalidated') {
        hasCharactersPermission = payload.hasCharactersPermission;
        void refreshIndex({ force: true });
      } else if (payload.type === 'lcn:character_updated') {
        notesCache.set(payload.detail.id, payload.detail);
        upsertIndexItem(detailToIndexItem(payload.detail));
        if (selectedCharacterId === payload.detail.id) {
          syncView({ openDetail: true });
        }
      } else if (payload.type === 'lcn:ui_command') {
        if (payload.command === 'open_tab') {
          drawerTab.activate();
        } else if (payload.command === 'open_character') {
          const targetId = payload.characterId ?? ctx.getActiveChat().characterId;
          if (targetId) {
            void openCharacterNotes(targetId, { activateTab: true });
          } else {
            drawerTab.activate();
          }
        }
      }
    }),
  );

  disposers.add(
    ctx.events.on('USER_LOGGED_OUT', () => {
      notesCache.clear();
      indexItems = [];
      indexById = new Map();
      totalCharacters = 0;
      loadingIndex = false;
      hasReceivedFirstPage = false;
      selectedCharacterId = null;
      pendingOpenTarget = null;
      searchResults = null;
      recentIds = [];
      cardInjector.updateIndex([]);
      syncView({ loading: false, error: null });
    }),
  );

  if (typeof ctx.onTeardown === 'function') {
    ctx.onTeardown(() => {
      disposers.disposeAll();
    });
  }

  if (typeof ctx.ready === 'function') {
    try {
      ctx.ready();
    } catch {
      // Ignore if host already marked ready
    }
  }

  void refreshIndex();

  for (const delayMs of [750, 2500]) {
    const timer = setTimeout(() => {
      retryTimers.delete(timer);
      if (!disposers.isDisposed && !hasReceivedFirstPage) {
        void refreshIndex({ force: true });
      }
    }, delayMs);
    retryTimers.add(timer);
  }

  return () => {
    disposers.disposeAll();
  };
}
