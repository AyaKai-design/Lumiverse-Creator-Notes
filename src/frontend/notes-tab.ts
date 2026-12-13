import type { CharacterNoteIndexItem, CharacterNotesDetail } from '../shared/protocol.js';
import { clearChildren, el } from './dom-utils.js';
import { renderMarkdownToContainer } from './markdown.js';

const LIST_PAGE_STEP = 100;

export interface NotesTabCallbacks {
  onSelectCharacter: (characterId: string) => void;
  onRefresh: (characterId: string | null) => void;
  onRequestPermission: () => void;
  onSearchQuery?: (query: string) => void;
}

export interface NotesTabState {
  hasCharactersPermission: boolean;
  indexItems: readonly CharacterNoteIndexItem[];
  totalCharacters: number;
  loadingIndex: boolean;
  searchResults: readonly CharacterNoteIndexItem[] | null;
  selectedCharacterId: string | null;
  detail: CharacterNotesDetail | null;
  loading: boolean;
  error: string | null;
  pendingNameHint: string | null;
  recentIds: readonly string[];
}

function resolveAvatarSrc(
  id: string,
  imageId: string | null,
  avatarUrl: string | null,
): string {
  if (avatarUrl) return avatarUrl;
  if (imageId) return `/api/v1/images/${encodeURIComponent(imageId)}?size=sm`;
  return `/api/v1/characters/${encodeURIComponent(id)}/avatar?size=sm`;
}

export class CreatorNotesTabView {
  private viewMode: 'rendered' | 'raw' = 'rendered';
  private showLibrary = true;
  private searchQuery = '';
  private notesOnlyFilter = false;
  private renderLimit = LIST_PAGE_STEP;
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;
  private copied = false;
  private keyboardInset = 0;

  private state: NotesTabState = {
    hasCharactersPermission: true,
    indexItems: [],
    totalCharacters: 0,
    loadingIndex: false,
    searchResults: null,
    selectedCharacterId: null,
    detail: null,
    loading: false,
    error: null,
    pendingNameHint: null,
    recentIds: [],
  };

  constructor(
    private readonly root: HTMLElement,
    private readonly callbacks: NotesTabCallbacks,
  ) {
    this.render();
  }

  setKeyboardInset(insetBottom: number): void {
    this.keyboardInset = Math.max(0, Math.round(insetBottom));
    const shell = this.root.firstElementChild;
    if (shell instanceof HTMLElement) {
      shell.style.setProperty('--lcn-keyboard-inset', `${this.keyboardInset}px`);
    }
  }

  setState(patch: Partial<NotesTabState>, options?: { openDetail?: boolean }): void {
    this.state = { ...this.state, ...patch };
    if (options?.openDetail && (this.state.selectedCharacterId || this.state.pendingNameHint)) {
      this.showLibrary = false;
    }
    this.render();
  }

  showCharacterDetail(characterId: string | null): void {
    this.showLibrary = false;
    this.state = {
      ...this.state,
      selectedCharacterId: characterId,
    };
    this.render();
  }

  destroy(): void {
    if (this.copiedTimer !== null) {
      clearTimeout(this.copiedTimer);
      this.copiedTimer = null;
    }
    clearChildren(this.root);
  }

  private async copyNotes(text: string): Promise<void> {
    if (!text) return;
    try {
      await navigator.clipboard?.writeText(text);
      this.copied = true;
      if (this.copiedTimer !== null) clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => {
        this.copied = false;
        this.copiedTimer = null;
        this.render();
      }, 1600);
      this.render();
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  private buildAvatar(
    id: string,
    name: string,
    imageId: string | null,
    avatarUrl: string | null,
  ): HTMLElement {
    const initial = (name.trim()[0] ?? '?').toUpperCase();
    const wrap = el('div', { className: 'lcn-avatar' });
    const img = el('img', {
      src: resolveAvatarSrc(id, imageId, avatarUrl),
      alt: name,
    });
    img.addEventListener('error', () => {
      clearChildren(wrap);
      wrap.appendChild(document.createTextNode(initial));
    });
    wrap.appendChild(img);
    return wrap;
  }

  private renderPermissionBanner(): HTMLElement {
    return el(
      'div',
      { className: 'lcn-banner' },
      el('span', null, 'Grant "characters" permission to read character creator notes.'),
      el(
        'button',
        {
          type: 'button',
          className: 'lcn-btn lcn-btn-primary',
          onClick: () => this.callbacks.onRequestPermission(),
        },
        'Grant Permission',
      ),
    );
  }

  private renderLibrary(shell: HTMLElement): void {
    const filterRow = el(
      'div',
      { className: 'lcn-search-row' },
      el('input', {
        type: 'search',
        className: 'lcn-input',
        placeholder: 'Search characters by name, creator, or tag...',
        ariaLabel: 'Search characters',
        value: this.searchQuery,
        onInput: (e) => {
          this.searchQuery = (e.target as HTMLInputElement).value;
          this.renderLimit = LIST_PAGE_STEP;
          this.callbacks.onSearchQuery?.(this.searchQuery);
          this.renderListItemsOnly(listWrap);
        },
      }),
      el(
        'button',
        {
          type: 'button',
          className: `lcn-btn${this.notesOnlyFilter ? ' lcn-btn-primary' : ''}`,
          ariaPressed: String(this.notesOnlyFilter),
          title: 'Show only characters that have creator notes',
          onClick: () => {
            this.notesOnlyFilter = !this.notesOnlyFilter;
            this.renderLimit = LIST_PAGE_STEP;
            this.render();
          },
        },
        'Has Notes',
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'lcn-btn',
          title: 'Refresh character list',
          onClick: () => this.callbacks.onRefresh(null),
        },
        'Refresh',
      ),
    );

    shell.appendChild(filterRow);

    if (this.state.error) {
      shell.appendChild(
        el(
          'div',
          { className: 'lcn-banner lcn-banner--error' },
          el('span', null, this.state.error),
          el(
            'button',
            {
              type: 'button',
              className: 'lcn-btn',
              onClick: () => this.callbacks.onRefresh(null),
            },
            'Retry',
          ),
        ),
      );
    }

    if (this.state.loadingIndex && this.state.totalCharacters > this.state.indexItems.length) {
      shell.appendChild(
        el(
          'div',
          { className: 'lcn-char-creator' },
          `Loading characters (${this.state.indexItems.length} / ${this.state.totalCharacters})...`,
        ),
      );
    }

    if (this.state.detail && this.state.selectedCharacterId) {
      shell.appendChild(
        el(
          'div',
          { className: 'lcn-toolbar' },
          el(
            'button',
            {
              type: 'button',
              className: 'lcn-btn',
              onClick: () => {
                this.showLibrary = false;
                this.render();
              },
            },
            `Back to ${this.state.detail.name}`,
          ),
        ),
      );
    }

    const listWrap = el('div', { className: 'lcn-list' });
    this.renderListItemsOnly(listWrap);
    shell.appendChild(listWrap);
  }

  private renderListItemsOnly(listWrap: HTMLElement): void {
    clearChildren(listWrap);

    const query = this.searchQuery.trim().toLowerCase();
    const sourceItems =
      query && this.state.searchResults !== null ? this.state.searchResults : this.state.indexItems;

    const filtered = sourceItems.filter((item) => {
      if (this.notesOnlyFilter && !item.hasNotes) return false;
      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        item.creator.toLowerCase().includes(query) ||
        item.tags.some((t) => t.toLowerCase().includes(query))
      );
    });

    if (filtered.length === 0) {
      let emptyText = 'No characters match your filter.';
      if (this.state.indexItems.length === 0 && !query) {
        if (this.state.loading || this.state.loadingIndex) {
          emptyText = 'Loading characters...';
        } else if (!this.state.hasCharactersPermission) {
          emptyText = 'Character list unavailable until permission is granted.';
        } else {
          emptyText = 'No characters found.';
        }
      }
      listWrap.appendChild(el('div', { className: 'lcn-empty' }, emptyText));
      return;
    }

    const visible = filtered.slice(0, this.renderLimit);
    for (const item of visible) {
      const subParts: string[] = [];
      if (item.creator) subParts.push(`by ${item.creator}`);
      if (item.tags.length > 0) subParts.push(item.tags.slice(0, 3).join(', '));

      listWrap.appendChild(
        el(
          'button',
          {
            type: 'button',
            className: 'lcn-list-item',
            onClick: () => {
              this.showLibrary = false;
              this.callbacks.onSelectCharacter(item.id);
            },
          },
          el(
            'div',
            { className: 'lcn-list-item-info' },
            el('span', { className: 'lcn-list-item-name' }, item.name),
            subParts.length > 0
              ? el('span', { className: 'lcn-list-item-sub' }, subParts.join(' · '))
              : null,
          ),
          el(
            'span',
            { className: `lcn-pill${item.hasNotes ? ' is-notes' : ''}` },
            item.hasNotes ? 'Notes' : 'Empty',
          ),
        ),
      );
    }

    if (filtered.length > visible.length) {
      const remaining = filtered.length - visible.length;
      listWrap.appendChild(
        el(
          'button',
          {
            type: 'button',
            className: 'lcn-btn',
            onClick: () => {
              this.renderLimit += LIST_PAGE_STEP;
              this.renderListItemsOnly(listWrap);
            },
          },
          `Show more (${remaining} remaining)`,
        ),
      );
    }
  }

  private renderDetail(shell: HTMLElement): void {
    const selectedId = this.state.selectedCharacterId;
    const indexItem = selectedId
      ? this.state.indexItems.find((c) => c.id === selectedId) ?? null
      : null;
    const detail =
      this.state.detail && this.state.detail.id === selectedId ? this.state.detail : null;

    const notesText = detail?.creatorNotes ?? '';
    const hasNotes = notesText.trim().length > 0;

    const toolbar = el(
      'div',
      { className: 'lcn-toolbar' },
      el(
        'div',
        { className: 'lcn-toolbar-group' },
        el(
          'button',
          {
            type: 'button',
            className: 'lcn-btn',
            onClick: () => {
              this.showLibrary = true;
              this.render();
            },
          },
          'All Characters',
        ),
        el(
          'div',
          { className: 'lcn-segmented', role: 'group', ariaLabel: 'Notes view mode' },
          el(
            'button',
            {
              type: 'button',
              className: `lcn-seg-btn${this.viewMode === 'rendered' ? ' is-active' : ''}`,
              ariaPressed: String(this.viewMode === 'rendered'),
              onClick: () => {
                this.viewMode = 'rendered';
                this.render();
              },
            },
            'Formatted',
          ),
          el(
            'button',
            {
              type: 'button',
              className: `lcn-seg-btn${this.viewMode === 'raw' ? ' is-active' : ''}`,
              ariaPressed: String(this.viewMode === 'raw'),
              onClick: () => {
                this.viewMode = 'raw';
                this.render();
              },
            },
            'Raw',
          ),
        ),
      ),
      el(
        'div',
        { className: 'lcn-toolbar-group' },
        el(
          'button',
          {
            type: 'button',
            className: 'lcn-btn',
            disabled: !hasNotes,
            onClick: () => {
              void this.copyNotes(notesText);
            },
          },
          this.copied ? 'Copied!' : 'Copy',
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'lcn-btn',
            title: 'Refresh creator notes',
            onClick: () => this.callbacks.onRefresh(selectedId),
          },
          'Refresh',
        ),
      ),
    );
    shell.appendChild(toolbar);

    if (this.state.recentIds.length > 1) {
      const strip = el(
        'div',
        { className: 'lcn-recent-strip' },
        el('span', { className: 'lcn-recent-label' }, 'Recent'),
      );
      for (const recentId of this.state.recentIds) {
        const match = this.state.indexItems.find((c) => c.id === recentId);
        const label =
          (detail?.id === recentId ? detail.name : match?.name) ?? 'Character';
        strip.appendChild(
          el(
            'button',
            {
              type: 'button',
              className: `lcn-recent-chip${recentId === selectedId ? ' is-active' : ''}`,
              onClick: () => this.callbacks.onSelectCharacter(recentId),
            },
            label,
          ),
        );
      }
      shell.appendChild(strip);
    }

    const displayName =
      detail?.name ?? indexItem?.name ?? this.state.pendingNameHint ?? 'Character';
    const displayCreator = detail?.creator ?? indexItem?.creator ?? '';
    const displayTags = detail?.tags ?? indexItem?.tags ?? [];
    const displayImageId = detail?.imageId ?? indexItem?.imageId ?? null;
    const displayAvatarUrl = detail?.avatarUrl ?? indexItem?.avatarUrl ?? null;

    if (selectedId) {
      const tagsRow =
        displayTags.length > 0
          ? el(
              'div',
              { className: 'lcn-tags' },
              ...displayTags.slice(0, 6).map((t) => el('span', { className: 'lcn-tag' }, t)),
              displayTags.length > 6
                ? el('span', { className: 'lcn-tag' }, `+${displayTags.length - 6}`)
                : null,
            )
          : null;

      shell.appendChild(
        el(
          'div',
          { className: 'lcn-char-header' },
          this.buildAvatar(selectedId, displayName, displayImageId, displayAvatarUrl),
          el(
            'div',
            { className: 'lcn-char-meta' },
            el('h3', { className: 'lcn-char-name' }, displayName),
            displayCreator
              ? el('span', { className: 'lcn-char-creator' }, `by ${displayCreator}`)
              : null,
            tagsRow,
          ),
        ),
      );
    }

    if (this.state.error) {
      shell.appendChild(
        el(
          'div',
          { className: 'lcn-banner lcn-banner--error' },
          el('span', null, this.state.error),
          el(
            'button',
            {
              type: 'button',
              className: 'lcn-btn',
              onClick: () => this.callbacks.onRefresh(selectedId),
            },
            'Retry',
          ),
        ),
      );
    }

    const notesCard = el('div', { className: 'lcn-notes-card' });
    if (this.state.loading && !detail) {
      notesCard.appendChild(
        el(
          'div',
          { className: 'lcn-status' },
          this.state.pendingNameHint
            ? `Loading creator notes for ${this.state.pendingNameHint}...`
            : 'Loading creator notes...',
        ),
      );
    } else if (!hasNotes) {
      notesCard.appendChild(
        el('div', { className: 'lcn-empty' }, 'No creator notes provided for this character.'),
      );
    } else if (this.viewMode === 'raw') {
      notesCard.appendChild(el('pre', { className: 'lcn-raw-pre' }, notesText));
    } else {
      const body = el('div', { className: 'lcn-notes-body' });
      renderMarkdownToContainer(body, notesText);
      notesCard.appendChild(body);
    }
    shell.appendChild(notesCard);
  }

  render(): void {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const isTypingSearch =
      active instanceof HTMLInputElement &&
      this.root.contains(active) &&
      active.classList.contains('lcn-input');
    const selectionStart = isTypingSearch ? active.selectionStart : null;
    const selectionEnd = isTypingSearch ? active.selectionEnd : null;

    clearChildren(this.root);

    const shell = el('div', {
      className: 'lcn-root',
      style: { '--lcn-keyboard-inset': `${this.keyboardInset}px` } as Partial<CSSStyleDeclaration>,
    });

    if (!this.state.hasCharactersPermission) {
      shell.appendChild(this.renderPermissionBanner());
    }

    if ((!this.state.selectedCharacterId && !this.state.pendingNameHint) || this.showLibrary) {
      this.renderLibrary(shell);
    } else {
      this.renderDetail(shell);
    }

    this.root.appendChild(shell);

    if (isTypingSearch) {
      const nextInput = this.root.querySelector('input.lcn-input');
      if (nextInput instanceof HTMLInputElement) {
        nextInput.focus();
        if (selectionStart !== null && selectionEnd !== null) {
          try {
            nextInput.setSelectionRange(selectionStart, selectionEnd);
          } catch {
            // Ignore selection errors on search inputs
          }
        }
      }
    }
  }
}
