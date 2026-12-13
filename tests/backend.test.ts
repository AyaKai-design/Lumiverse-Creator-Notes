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
  test('paginates across >200 characters and reports hasNotes accurately', async () => {
    const manyChars = Array.from({ length: 245 }, (_, i) =>
      makeChar(`c-${i}`, `Character ${i}`, {
        creator: `Author ${i}`,
        creator_notes: i % 2 === 0 ? `Notes for ${i}` : '   ',
        tags: ['tag1'],
      }),
    );

    const host = createMockLumiverseHost({ characters: manyChars });
    const service = new NotesService(host.spindle);

    const index = await service.getIndex('user-1');
    expect(index.hasCharactersPermission).toBe(true);
    expect(index.characters).toHaveLength(245);
    expect(index.characters[0]!.hasNotes).toBe(true);
    expect(index.characters[1]!.hasNotes).toBe(false);
    expect(index.characters[244]!.id).toBe('c-244');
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

    const pushedIndex = received.find(
      (m) => typeof m === 'object' && m !== null && (m as { type?: string }).type === 'lcn:index',
    ) as { type: string; index: { hasCharactersPermission: boolean; characters: unknown[] } } | undefined;
    expect(pushedIndex?.index.hasCharactersPermission).toBe(true);
    expect(pushedIndex?.index.characters).toHaveLength(1);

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
