import { describe, expect, test } from 'bun:test';
import type { CharacterDTO } from 'lumiverse-spindle-types';
import { initCreatorNotesBackend } from '../src/backend/index.js';
import { NotesService } from '../src/backend/notes-service.js';
import { createMockLumiverseHost } from './mock-host.js';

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

function tick(ms = 20): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

describe('Creator Notes backend', () => {
  test('serves paginated index pages for large libraries and fast O(1) findAndGetNotes lookup', async () => {
    const manyChars = Array.from({ length: 520 }, (_, i) =>
      makeChar(`c-${i}`, `Character ${i}`, {
        creator: `Author ${i}`,
        image_id: `img-${i}`,
        creator_notes: i % 2 === 0 ? `Notes for ${i}` : '   ',
        tags: ['tag1'],
      }),
    );

    const host = createMockLumiverseHost({ characters: manyChars });
    const service = new NotesService(host.spindle);

    const page0 = await service.getIndexPage(0, 200, 'user-1');
    expect(page0.hasCharactersPermission).toBe(true);
    expect(page0.total).toBe(520);
    expect(page0.hasMore).toBe(true);
    expect(page0.characters).toHaveLength(200);
    expect(page0.characters[0]!.hasNotes).toBe(true);
    expect(page0.characters[1]!.hasNotes).toBe(false);

    const page2 = await service.getIndexPage(400, 200, 'user-1');
    expect(page2.hasMore).toBe(false);
    expect(page2.characters).toHaveLength(120);
    expect(page2.characters[119]!.id).toBe('c-519');

    // Fast lookup via character-search-v1 even for character #518
    const found = await service.findAndGetNotes(
      { imageId: 'img-518', nameHint: 'Character 518', creatorHint: 'Author 518' },
      'user-1',
    );
    expect(found.ok).toBe(true);
    expect(found.detail?.id).toBe('c-518');
    expect(found.detail?.creatorNotes).toBe('Notes for 518');
  });

  test('returns missingPermission when characters permission is revoked and handles live grant', async () => {
    const host = createMockLumiverseHost({
      characters: [makeChar('c1', 'Lyra', { creator_notes: 'Play nice.' })],
      permissions: [],
    });

    const received: unknown[] = [];
    host.ctx.onBackendMessage((msg) => received.push(msg));

    const dispose = initCreatorNotesBackend(host.spindle);
    host.ctx.sendToBackend({ type: 'lcn:get_notes', requestId: 'req-1', characterId: 'c1' });
    await tick();

    expect(received).toContainEqual({
      type: 'lcn:notes',
      requestId: 'req-1',
      ok: false,
      characterId: 'c1',
      detail: undefined,
      missingPermission: true,
      error: 'Grant the "characters" permission to view creator notes.',
    });

    host.grantPermissions(['characters']);
    await tick();

    const invalidated = received.find(
      (m) =>
        typeof m === 'object' &&
        m !== null &&
        (m as { type?: string }).type === 'lcn:index_invalidated',
    ) as { type: string; hasCharactersPermission: boolean } | undefined;
    expect(invalidated?.hasCharactersPermission).toBe(true);

    dispose();
  });

  test('routes replies with frontendSessionId and pushes updates on CHARACTER_EDITED', async () => {
    const host = createMockLumiverseHost({
      characters: [makeChar('c1', 'Aria', { creator: 'Mina', creator_notes: 'Original notes' })],
    });

    const received: unknown[] = [];
    host.ctx.onBackendMessage((msg) => received.push(msg));
    const dispose = initCreatorNotesBackend(host.spindle);

    host.ctx.sendToBackend({ type: 'lcn:get_notes', requestId: 'req-2', characterId: 'c1' });
    await tick();

    expect(host.sessionRoutedMessages[0]?.frontendSessionId).toBe('session-1');
    expect(received).toContainEqual({
      type: 'lcn:notes',
      requestId: 'req-2',
      ok: true,
      characterId: 'c1',
      detail: {
        id: 'c1',
        name: 'Aria',
        creator: 'Mina',
        creatorNotes: 'Original notes',
        tags: [],
        imageId: null,
        avatarUrl: null,
        updatedAt: 1000,
      },
      missingPermission: undefined,
      error: undefined,
    });

    host.characters[0]!.creator_notes = 'Updated notes!';
    host.emitBackendEvent('CHARACTER_EDITED', { id: 'c1' });
    await tick();

    const updatedMsg = received.find(
      (m) =>
        typeof m === 'object' &&
        m !== null &&
        (m as { type?: string }).type === 'lcn:character_updated',
    ) as { detail?: { creatorNotes?: string } } | undefined;
    expect(updatedMsg?.detail?.creatorNotes).toBe('Updated notes!');

    dispose();
    expect(host.getListenerCounts().backendEvents).toBe(0);
    expect(host.getListenerCounts().backendMsgHandlers).toBe(0);
    expect(host.registeredCommands).toEqual([]);
  });

  test('invokes command palette commands cleanly', async () => {
    const host = createMockLumiverseHost({
      characters: [makeChar('c1', 'Aria', { creator_notes: 'Active char notes' })],
      activeCharacterId: 'c1',
    });

    const received: unknown[] = [];
    host.ctx.onBackendMessage((msg) => received.push(msg));
    const dispose = initCreatorNotesBackend(host.spindle);

    expect(host.registeredCommands).toEqual([
      'open-creator-notes',
      'view-active-character-notes',
    ]);

    await host.invokeCommand('open-creator-notes');
    expect(host.openedDrawerTabIds).toContain('creator-notes');

    await host.invokeCommand('view-active-character-notes');
    expect(received).toContainEqual({
      type: 'lcn:ui_command',
      command: 'open_character',
      characterId: 'c1',
    });

    dispose();
  });
});
