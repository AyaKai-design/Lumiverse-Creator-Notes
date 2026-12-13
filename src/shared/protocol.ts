export interface CharacterNoteIndexItem {
  id: string;
  name: string;
  creator: string;
  tags: string[];
  imageId: string | null;
  avatarUrl: string | null;
  hasNotes: boolean;
  notesLength: number;
  updatedAt: number;
}

export interface CharacterNotesDetail {
  id: string;
  name: string;
  creator: string;
  creatorNotes: string;
  tags: string[];
  imageId: string | null;
  avatarUrl: string | null;
  updatedAt: number;
}

export interface CreatorNotesIndexPagePayload {
  revision: number;
  offset: number;
  total: number;
  hasMore: boolean;
  hasCharactersPermission: boolean;
  characters: CharacterNoteIndexItem[];
}

export type FrontendToBackendMessage =
  | {
      type: 'lcn:get_index_page';
      requestId: string;
      offset: number;
      limit?: number;
    }
  | {
      type: 'lcn:get_notes';
      requestId: string;
      characterId: string;
    }
  | {
      type: 'lcn:find_and_open_notes';
      requestId: string;
      characterId?: string | null;
      imageId?: string | null;
      nameHint?: string | null;
      creatorHint?: string | null;
    }
  | {
      type: 'lcn:search_characters';
      requestId: string;
      query: string;
    };

export type BackendToFrontendMessage =
  | {
      type: 'lcn:index_page';
      requestId: string;
      page: CreatorNotesIndexPagePayload;
      error?: string;
    }
  | {
      type: 'lcn:index_invalidated';
      hasCharactersPermission: boolean;
    }
  | {
      type: 'lcn:notes';
      requestId: string;
      ok: boolean;
      characterId: string;
      detail?: CharacterNotesDetail;
      missingPermission?: boolean;
      error?: string;
    }
  | {
      type: 'lcn:search_results';
      requestId: string;
      query: string;
      characters: CharacterNoteIndexItem[];
      error?: string;
    }
  | {
      type: 'lcn:character_updated';
      detail: CharacterNotesDetail;
    }
  | {
      type: 'lcn:ui_command';
      command: 'open_tab' | 'open_character';
      characterId?: string | null;
    };
