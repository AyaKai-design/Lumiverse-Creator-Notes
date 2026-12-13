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

function isBackendMessage(payload: unknown): payload is BackendToFrontendMessage {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    'type' in payload &&
    typeof (payload as { type: unknown }).type === 'string' &&
    (payload as { type: string }).type.startsWith('lcn:')
  );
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

  let indexItems: CharacterNoteIndexItem[] = [];
  let hasCharactersPermission = true;
  let latestRevision = 0;
  let selectedCharacterId: string | null = null;
  let pendingOpenTarget: CardOpenTarget | null = null;
  let recentIds: string[] = [];
  let activeLoadSerial = 0;

  disposers.add(() => {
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
        '- **Formatted or Raw:** Toggle between formatted Markdown and raw plain text, or copy notes to your clipboard in one click.',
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

  const syncView = (options?: { openDetail?: boolean; loading?: boolean; error?: string | null }): void => {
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
        recentIds,
      },
      { openDetail: options?.openDetail },
    );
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
          hasCharactersPermission = false;
          syncView({ openDetail: true, loading: false, error: null });
          return;
        }
        if (!reply.ok || !reply.detail) {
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
      syncView({
        openDetail: true,
        loading: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const refreshIndex = async (): Promise<void> => {
    try {
      const reply = await sendRequest((requestId) => ({
        type: 'lcn:get_index',
        requestId,
      }));
      if (disposers.isDisposed) return;
      if (reply.type === 'lcn:index') {
        applyIndex(reply.index, true);
      }
    } catch (error) {
      if (!disposers.isDisposed) {
        syncView({
          loading: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  };

  const applyIndex = (payload: CreatorNotesIndexPayload, force = false): void => {
    if (disposers.isDisposed) return;
    if (!force && payload.revision < latestRevision) return;
    latestRevision = payload.revision;
    hasCharactersPermission = payload.hasCharactersPermission;
    indexItems = payload.characters;
    cardInjector.updateIndex(indexItems);

    if (pendingOpenTarget && hasCharactersPermission) {
      const resolvedId = matchTargetInIndex(pendingOpenTarget, indexItems);
      if (resolvedId) {
        void openCharacterNotes(resolvedId, { activateTab: false });
        return;
      }
    }

    syncView();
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
        void refreshIndex();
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
      // Index may still be loading or permission missing: open tab & resolve once index arrives
      pendingOpenTarget = target;
      drawerTab.activate();
      syncView({ loading: hasCharactersPermission, error: null });
      void refreshIndex();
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
    } catch {
      // Optional keyboard API unavailable
    }
  }

  disposers.add(
    drawerTab.onActivate(() => {
      if (indexItems.length === 0) {
        void refreshIndex();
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
        applyIndex(payload.index);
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

  void refreshIndex();

  return () => {
    disposers.disposeAll();
  };
}
