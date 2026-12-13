import type { SpindleFrontendContext, SpindleFrontendTeardown } from 'lumiverse-spindle-types';
import type {
  BackendToFrontendMessage,
  CharacterNoteIndexItem,
  CharacterNotesDetail,
  CreatorNotesIndexPayload,
  FrontendToBackendMessage,
} from '../shared/protocol.js';
import { createCardInjector, type CardOpenTarget } from './card-injector.js';
import { DisposerStack, NOTES_TAB_ICON_SVG } from './dom-utils.js';
import { CreatorNotesTabView } from './notes-tab.js';
import { CREATOR_NOTES_CSS } from './styles.js';

const REQUEST_TIMEOUT_MS = 15_000;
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

function matchTargetInIndex(
  target: CardOpenTarget,
  items: readonly CharacterNoteIndexItem[],
): string | null {
  if (target.characterId) return target.characterId;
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
  let hasCharactersPermission = true;
  let hasReceivedIndex = false;
  let latestRevision = 0;
  let selectedCharacterId: string | null = null;
  let pendingOpenTarget: CardOpenTarget | null = null;
  let recentIds: string[] = [];
  let activeLoadSerial = 0;
  let activeIndexSerial = 0;
  let refreshInFlight: Promise<void> | null = null;

  const clearRetryTimers = (): void => {
    for (const timer of retryTimers) {
      clearTimeout(timer);
    }
    retryTimers.clear();
  };

  disposers.add(() => {
    clearRetryTimers();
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

  const tryHostCharacterFallback = async (characterId: string): Promise<CharacterNotesDetail | null> => {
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

  const applyIndex = (
    payload: CreatorNotesIndexPayload,
    force = false,
    errorMsg?: string,
  ): void => {
    if (disposers.isDisposed) return;
    if (!force && payload.revision > 0 && payload.revision < latestRevision) return;
    if (payload.revision > 0) {
      latestRevision = payload.revision;
    }
    hasReceivedIndex = true;
    clearRetryTimers();
    hasCharactersPermission = payload.hasCharactersPermission;
    indexItems = payload.characters;
    cardInjector.updateIndex(indexItems);

    if (pendingOpenTarget && hasCharactersPermission) {
      const target = pendingOpenTarget;
      const resolvedId = matchTargetInIndex(target, indexItems);
      if (resolvedId) {
        void openCharacterNotes(resolvedId, { activateTab: false });
        return;
      }
      pendingOpenTarget = null;
      syncView({
        loading: false,
        error:
          errorMsg ??
          (target.nameHint
            ? `Could not locate "${target.nameHint}" in the character library.`
            : 'Could not identify the selected character.'),
      });
      return;
    }

    syncView({ loading: false, error: errorMsg ?? null });
  };

  const refreshIndex = async (options?: { force?: boolean }): Promise<void> => {
    if (disposers.isDisposed) return;
    if (refreshInFlight && !options?.force) return refreshInFlight;

    if (indexItems.length === 0) {
      syncView({ loading: true, error: null });
    }

    const indexSerial = ++activeIndexSerial;
    const task = (async () => {
      try {
        const reply = await sendRequest((requestId) => ({
          type: 'lcn:get_index',
          requestId,
        }));
        if (disposers.isDisposed || indexSerial !== activeIndexSerial) return;
        if (reply.type === 'lcn:index') {
          applyIndex(reply.index, true, reply.error);
        }
      } catch (error) {
        if (disposers.isDisposed || indexSerial !== activeIndexSerial) return;
        const message = error instanceof Error ? error.message : String(error);
        if (pendingOpenTarget) {
          const targetName = pendingOpenTarget.nameHint;
          pendingOpenTarget = null;
          syncView({
            loading: false,
            error: targetName ? `Failed to load "${targetName}": ${message}` : message,
          });
        } else {
          syncView({
            loading: false,
            error: message,
          });
        }
      } finally {
        if (indexSerial === activeIndexSerial) {
          refreshInFlight = null;
        }
      }
    })();

    refreshInFlight = task;
    return task;
  };

  const handleRequestPermission = async (): Promise<void> => {
    try {
      await ctx.permissions.request(['characters'], {
        reason: 'Creator Notes needs access to read your character cards and display their creator notes.',
      });
      await refreshIndex();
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
  });
  disposers.add(() => tabView.destroy());

  const cardInjector = createCardInjector(ctx, {
    onOpenNotes: (target) => {
      const resolvedId = matchTargetInIndex(target, indexItems);
      if (resolvedId) {
        void openCharacterNotes(resolvedId, { activateTab: true });
        return;
      }
      pendingOpenTarget = target;
      selectedCharacterId = null;
      drawerTab.activate();
      syncView({ loading: true, error: null });
      void refreshIndex({ force: true });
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
            if (state.open && state.tabId === drawerTab.tabId && !hasReceivedIndex) {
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
      if (!hasReceivedIndex || indexItems.length === 0) {
        void refreshIndex({ force: true });
      }
    }),
  );

  disposers.add(
    ctx.events.on('CONNECTED', () => {
      if (!hasReceivedIndex) {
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

      if (payload.type === 'lcn:index' && !payload.requestId) {
        applyIndex(payload.index, false, payload.error);
      } else if (payload.type === 'lcn:character_updated') {
        notesCache.set(payload.detail.id, payload.detail);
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
      hasReceivedIndex = false;
      selectedCharacterId = null;
      pendingOpenTarget = null;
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

  // Retry initial fetch briefly in case WebSocket or backend worker was still starting during setup()
  for (const delayMs of [750, 2500]) {
    const timer = setTimeout(() => {
      retryTimers.delete(timer);
      if (!disposers.isDisposed && !hasReceivedIndex) {
        void refreshIndex({ force: true });
      }
    }, delayMs);
    retryTimers.add(timer);
  }

  return () => {
    disposers.disposeAll();
  };
}
