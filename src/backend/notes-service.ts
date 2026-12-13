import type { CharacterDTO, SpindleAPI } from 'lumiverse-spindle-types';
import type {
  CharacterNoteIndexItem,
  CharacterNotesDetail,
  CreatorNotesIndexPagePayload,
} from '../shared/protocol.js';

const DEFAULT_PAGE_SIZE = 200;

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

export interface FindNotesHints {
  characterId?: string | null;
  imageId?: string | null;
  nameHint?: string | null;
  creatorHint?: string | null;
}

function scoreCharacterMatch(char: CharacterDTO, hints: FindNotesHints): number {
  let score = 0;
  if (hints.imageId && char.image_id === hints.imageId) {
    score += 50;
  }
  if (hints.nameHint) {
    if (char.name === hints.nameHint) score += 20;
    else if (char.name.toLowerCase() === hints.nameHint.toLowerCase()) score += 12;
  }
  if (hints.creatorHint) {
    if (char.creator === hints.creatorHint) score += 10;
    else if ((char.creator || '').toLowerCase() === hints.creatorHint.toLowerCase()) score += 6;
  }
  return score;
}

function pickBestCharacter(
  candidates: readonly CharacterDTO[],
  hints: FindNotesHints,
): CharacterDTO | null {
  let best: CharacterDTO | null = null;
  let bestScore = 0;
  for (const char of candidates) {
    const score = scoreCharacterMatch(char, hints);
    if (score > bestScore) {
      best = char;
      bestScore = score;
    }
  }
  // Require at least an imageId match or name match
  if (best && (bestScore >= 12 || (hints.imageId && best.image_id === hints.imageId))) {
    return best;
  }
  return null;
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

  supportsCharacterSearch(): boolean {
    return (this.spindle.host?.capabilities?.['character-search-v1'] ?? 0) >= 1;
  }

  async getIndexPage(
    offset = 0,
    limit = DEFAULT_PAGE_SIZE,
    userId?: string,
  ): Promise<CreatorNotesIndexPagePayload> {
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.min(DEFAULT_PAGE_SIZE, Math.max(1, Math.floor(limit)));

    if (!this.hasCharactersPermission()) {
      return {
        revision: this.nextRevision(),
        offset: safeOffset,
        total: 0,
        hasMore: false,
        hasCharactersPermission: false,
        characters: [],
      };
    }

    try {
      const page = await this.spindle.characters.list({
        limit: safeLimit,
        offset: safeOffset,
        userId,
      });
      const total = typeof page.total === 'number' ? page.total : safeOffset + page.data.length;
      const nextOffset = safeOffset + page.data.length;
      const hasMore = page.data.length > 0 && nextOffset < total;

      return {
        revision: this.nextRevision(),
        offset: safeOffset,
        total,
        hasMore,
        hasCharactersPermission: true,
        characters: page.data.map(toIndexItem),
      };
    } catch (error) {
      if (isPermissionDeniedError(error)) {
        return {
          revision: this.nextRevision(),
          offset: safeOffset,
          total: 0,
          hasMore: false,
          hasCharactersPermission: false,
          characters: [],
        };
      }
      throw error;
    }
  }

  async searchCharacters(query: string, userId?: string): Promise<CharacterNoteIndexItem[]> {
    const cleanQuery = query.trim();
    if (!cleanQuery || !this.hasCharactersPermission() || !this.supportsCharacterSearch()) {
      return [];
    }

    try {
      const res = await this.spindle.characters.list({
        search: cleanQuery,
        limit: 100,
        userId,
      });
      return res.data.map(toIndexItem);
    } catch (error) {
      if (isPermissionDeniedError(error)) return [];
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

  async findAndGetNotes(hints: FindNotesHints, userId?: string): Promise<NotesLookupResult> {
    if (!this.hasCharactersPermission()) {
      return {
        ok: false,
        missingPermission: true,
        error: 'Grant the "characters" permission to view creator notes.',
      };
    }

    if (hints.characterId && hints.characterId.trim()) {
      return this.getNotes(hints.characterId, userId);
    }

    try {
      // Fast path: host-indexed search by character name (O(1) query regardless of library size)
      if (hints.nameHint && hints.nameHint.trim() && this.supportsCharacterSearch()) {
        const res = await this.spindle.characters.list({
          search: hints.nameHint.trim(),
          limit: DEFAULT_PAGE_SIZE,
          userId,
        });
        const match = pickBestCharacter(res.data, hints);
        if (match) {
          return { ok: true, detail: toNotesDetail(match) };
        }
      }

      // Fallback: scan pages stopping as soon as an exact match is found
      let offset = 0;
      let bestFallback: CharacterDTO | null = null;
      let bestFallbackScore = 0;

      while (true) {
        const page = await this.spindle.characters.list({
          limit: DEFAULT_PAGE_SIZE,
          offset,
          userId,
        });
        for (const char of page.data) {
          const score = scoreCharacterMatch(char, hints);
          if (score >= 70 || (hints.imageId && char.image_id === hints.imageId && !hints.nameHint)) {
            return { ok: true, detail: toNotesDetail(char) };
          }
          if (score > bestFallbackScore) {
            bestFallback = char;
            bestFallbackScore = score;
          }
        }
        offset += page.data.length;
        if (
          page.data.length === 0 ||
          (typeof page.total === 'number' && offset >= page.total)
        ) {
          break;
        }
      }

      if (bestFallback && bestFallbackScore >= 12) {
        return { ok: true, detail: toNotesDetail(bestFallback) };
      }

      return {
        ok: false,
        error: hints.nameHint
          ? `Could not locate "${hints.nameHint}" in the character library.`
          : 'Character not found.',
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
