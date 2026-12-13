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

export interface CreatorNotesIndexPayload {
  revision: number;
  hasCharactersPermission: boolean;
  characters: CharacterNoteIndexItem[];
}

export type FrontendToBackendMessage =
  | {
      type: 'lcn:get_index';
      requestId: string;
    }
  | {
      type: 'lcn:get_notes';
      requestId: string;
      characterId: string;
    };

export type BackendToFrontendMessage =
  | {
      type: 'lcn:index';
      requestId?: string;
      index: CreatorNotesIndexPayload;
      error?: string;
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
      type: 'lcn:character_updated';
      detail: CharacterNotesDetail;
    }
  | {
      type: 'lcn:ui_command';
      command: 'open_tab' | 'open_character';
      characterId?: string | null;
    };
