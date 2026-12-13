import type { SpindleAPI } from 'lumiverse-spindle-types';
import type {
  BackendToFrontendMessage,
  FrontendToBackendMessage,
} from '../shared/protocol.js';
import { NotesService } from './notes-service.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFrontendMessage(payload: unknown): payload is FrontendToBackendMessage {
  return isRecord(payload) && typeof payload.type === 'string' && payload.type.startsWith('lcn:');
}

function extractCharacterId(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.id === 'string' && payload.id.trim()) return payload.id.trim();
  if (typeof payload.characterId === 'string' && payload.characterId.trim()) {
    return payload.characterId.trim();
  }
  if (isRecord(payload.character) && typeof payload.character.id === 'string') {
    return payload.character.id.trim() || null;
  }
  return null;
}

export function initCreatorNotesBackend(spindle: SpindleAPI): () => void {
  const service = new NotesService(spindle);
  const disposers: Array<() => void> = [];

  const sendReply = (
    msg: BackendToFrontendMessage,
    userId?: string,
    frontendSessionId?: string,
  ): void => {
    const canRouteSession = (spindle.host?.capabilities?.['frontend-session-routing-v1'] ?? 0) >= 1;
    if (frontendSessionId && canRouteSession) {
      spindle.sendToFrontend(msg, userId, { frontendSessionId });
    } else {
      spindle.sendToFrontend(msg, userId);
    }
  };

  const notifyIndexInvalidated = (userId?: string): void => {
    sendReply(
      {
        type: 'lcn:index_invalidated',
        hasCharactersPermission: service.hasCharactersPermission(),
      },
      userId,
    );
  };

  disposers.push(
    spindle.onFrontendMessage(async (payload, rawUserId, frontendSessionId) => {
      if (!isFrontendMessage(payload)) return;
      const requestId = typeof payload.requestId === 'string' ? payload.requestId : '';
      const userId =
        typeof rawUserId === 'string' && rawUserId.trim() ? rawUserId.trim() : undefined;

      try {
        switch (payload.type) {
          case 'lcn:get_index_page': {
            const offset = typeof payload.offset === 'number' ? payload.offset : 0;
            const limit = typeof payload.limit === 'number' ? payload.limit : 200;
            const page = await service.getIndexPage(offset, limit, userId);
            sendReply({ type: 'lcn:index_page', requestId, page }, userId, frontendSessionId);
            break;
          }
          case 'lcn:get_notes': {
            const characterId = typeof payload.characterId === 'string' ? payload.characterId : '';
            const res = await service.getNotes(characterId, userId);
            sendReply(
              {
                type: 'lcn:notes',
                requestId,
                ok: res.ok,
                characterId,
                detail: res.detail,
                missingPermission: res.missingPermission,
                error: res.error,
              },
              userId,
              frontendSessionId,
            );
            break;
          }
          case 'lcn:find_and_open_notes': {
            const res = await service.findAndGetNotes(
              {
                characterId: typeof payload.characterId === 'string' ? payload.characterId : null,
                imageId: typeof payload.imageId === 'string' ? payload.imageId : null,
                nameHint: typeof payload.nameHint === 'string' ? payload.nameHint : null,
                creatorHint: typeof payload.creatorHint === 'string' ? payload.creatorHint : null,
              },
              userId,
            );
            sendReply(
              {
                type: 'lcn:notes',
                requestId,
                ok: res.ok,
                characterId: res.detail?.id ?? (typeof payload.characterId === 'string' ? payload.characterId : ''),
                detail: res.detail,
                missingPermission: res.missingPermission,
                error: res.error,
              },
              userId,
              frontendSessionId,
            );
            break;
          }
          case 'lcn:search_characters': {
            const query = typeof payload.query === 'string' ? payload.query : '';
            const characters = await service.searchCharacters(query, userId);
            sendReply(
              {
                type: 'lcn:search_results',
                requestId,
                query,
                characters,
              },
              userId,
              frontendSessionId,
            );
            break;
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (payload.type === 'lcn:get_index_page') {
          sendReply(
            {
              type: 'lcn:index_page',
              requestId,
              page: {
                revision: 0,
                offset: typeof payload.offset === 'number' ? payload.offset : 0,
                total: 0,
                hasMore: false,
                hasCharactersPermission: service.hasCharactersPermission(),
                characters: [],
              },
              error: message,
            },
            userId,
            frontendSessionId,
          );
        } else if (payload.type === 'lcn:search_characters') {
          sendReply(
            {
              type: 'lcn:search_results',
              requestId,
              query: typeof payload.query === 'string' ? payload.query : '',
              characters: [],
              error: message,
            },
            userId,
            frontendSessionId,
          );
        } else {
          sendReply(
            {
              type: 'lcn:notes',
              requestId,
              ok: false,
              characterId: typeof payload.characterId === 'string' ? payload.characterId : '',
              error: message,
            },
            userId,
            frontendSessionId,
          );
        }
      }
    }),
  );

  disposers.push(
    spindle.permissions.onChanged(({ permission }) => {
      if (permission === 'characters') {
        notifyIndexInvalidated();
      }
    }),
  );

  disposers.push(
    spindle.on('CHARACTER_EDITED', async (payload, userId) => {
      const charId = extractCharacterId(payload);
      if (charId) {
        const res = await service.getNotes(charId, userId);
        if (res.ok && res.detail) {
          sendReply({ type: 'lcn:character_updated', detail: res.detail }, userId);
        }
      }
      notifyIndexInvalidated(userId);
    }),
  );

  for (const eventName of ['CHARACTER_CREATED', 'CHARACTER_DELETED', 'CHARACTER_DUPLICATED'] as const) {
    disposers.push(
      spindle.on(eventName, (_payload, userId) => {
        notifyIndexInvalidated(userId);
      }),
    );
  }

  if (spindle.commands) {
    spindle.commands.register([
      {
        id: 'open-creator-notes',
        label: 'Open Creator Notes',
        description: 'Browse and view character creator notes in the Creator Notes tab',
        keywords: ['creator', 'notes', 'character', 'card', 'info'],
        scope: 'global',
      },
      {
        id: 'view-active-character-notes',
        label: 'View Active Character Creator Notes',
        description: 'Open creator notes for the active chat character',
        keywords: ['creator', 'notes', 'active', 'character'],
        scope: 'chat',
      },
    ]);

    disposers.push(
      spindle.commands.onInvoked(async (commandId, context, origin) => {
        const userId = origin?.userId;
        const frontendSessionId = origin?.frontendSessionId;
        if (commandId === 'open-creator-notes') {
          if (spindle.ui?.openDrawerTab) {
            await spindle.ui.openDrawerTab('creator-notes', { userId });
          } else {
            sendReply(
              { type: 'lcn:ui_command', command: 'open_tab' },
              userId,
              frontendSessionId,
            );
          }
        } else if (commandId === 'view-active-character-notes') {
          sendReply(
            {
              type: 'lcn:ui_command',
              command: 'open_character',
              characterId: context.characterId ?? null,
            },
            userId,
            frontendSessionId,
          );
        }
      }),
    );
  }

  spindle.log.info('Creator Notes backend initialized.');

  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        // Ignore teardown errors
      }
    }
    spindle.commands?.unregister();
  };
}
