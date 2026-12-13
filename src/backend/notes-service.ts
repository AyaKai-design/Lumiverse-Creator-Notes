import type { CharacterDTO, SpindleAPI } from 'lumiverse-spindle-types';
import type {
  CharacterNoteIndexItem,
  CharacterNotesDetail,
  CreatorNotesIndexPayload,
} from '../shared/protocol.js';

const PAGE_SIZE = 200;

export function isPermissionDeniedError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('PERMISSION_DENIED:');
}

export function toIndexItem(char: CharacterDTO): CharacterNoteIndexItem {
  const notes = typeof char.creator_notes === 'string' ? char.creator_notes : '';
  const trimmed = notes.trim();
  return {
    id: char.id,
    name: char.name || 'Unnamed Character',
    creator: typeof char.creator === 'string' ? char.creator : '',
    tags: Array.isArray(char.tags) ? [...char.tags] : [],
    imageId: char.image_id ?? null,
    avatarUrl: typeof char.avatar_url === 'string' ? char.avatar_url : null,
    hasNotes: trimmed.length > 0,
    notesLength: trimmed.length,
    updatedAt: typeof char.updated_at === 'number' ? char.updated_at : 0,
  };
}

export function toNotesDetail(char: CharacterDTO): CharacterNotesDetail {
  return {
    id: char.id,
    name: char.name || 'Unnamed Character',
    creator: typeof char.creator === 'string' ? char.creator : '',
    creatorNotes: typeof char.creator_notes === 'string' ? char.creator_notes : '',
    tags: Array.isArray(char.tags) ? [...char.tags] : [],
    imageId: char.image_id ?? null,
    avatarUrl: typeof char.avatar_url === 'string' ? char.avatar_url : null,
    updatedAt: typeof char.updated_at === 'number' ? char.updated_at : 0,
  };
}

export interface NotesLookupResult {
  ok: boolean;
  detail?: CharacterNotesDetail;
  missingPermission?: boolean;
  error?: string;
}

export class NotesService {
  private revision = 0;

  constructor(private readonly spindle: SpindleAPI) {}

  private nextRevision(): number {
    this.revision += 1;
    return this.revision;
  }

  hasCharactersPermission(): boolean {
    return this.spindle.permissions.has('characters');
  }

  async getIndex(userId?: string): Promise<CreatorNotesIndexPayload> {
    if (!this.hasCharactersPermission()) {
      return {
        revision: this.nextRevision(),
        hasCharactersPermission: false,
        characters: [],
      };
    }

    try {
      const items: CharacterNoteIndexItem[] = [];
      let offset = 0;

      while (true) {
        const page = await this.spindle.characters.list({
          limit: PAGE_SIZE,
          offset,
          userId,
        });
        for (const char of page.data) {
          items.push(toIndexItem(char));
        }
        offset += page.data.length;
        if (page.data.length === 0 || (typeof page.total === 'number' && offset >= page.total)) {
          break;
        }
      }

      return {
        revision: this.nextRevision(),
        hasCharactersPermission: true,
        characters: items,
      };
    } catch (error) {
      if (isPermissionDeniedError(error)) {
        return {
          revision: this.nextRevision(),
          hasCharactersPermission: false,
          characters: [],
        };
      }
      throw error;
    }
  }

  async getNotes(characterId: string, userId?: string): Promise<NotesLookupResult> {
    const cleanId = characterId.trim();
    if (!cleanId) {
      return { ok: false, error: 'Missing character ID.' };
    }

    if (!this.hasCharactersPermission()) {
      return {
        ok: false,
        missingPermission: true,
        error: 'Grant the "characters" permission to view creator notes.',
      };
    }

    try {
      const char = await this.spindle.characters.get(cleanId, userId);
      if (!char) {
        return { ok: false, error: 'Character not found.' };
      }
      return {
        ok: true,
        detail: toNotesDetail(char),
      };
    } catch (error) {
      if (isPermissionDeniedError(error)) {
        return {
          ok: false,
          missingPermission: true,
          error: 'Grant the "characters" permission to view creator notes.',
        };
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
