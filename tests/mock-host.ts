import { Window } from 'happy-dom';
import type {
  CharacterDTO,
  PermissionChangedDetail,
  SpindleAPI,
  SpindleDomDecoratorHandle,
  SpindleDomDecoratorOptions,
  SpindleDrawerTabHandle,
  SpindleDrawerTabOptions,
  SpindleFrontendContext,
  SpindleManifest,
  SpindleUIKeyboardState,
} from 'lumiverse-spindle-types';

let domInstalled = false;

export function ensureDomGlobals(): void {
  if (domInstalled) return;
  const win = new Window({ url: 'http://localhost:3000/' });
  const globals: Record<string, unknown> = {
    window: win,
    document: win.document,
    Element: win.Element,
    HTMLElement: win.HTMLElement,
    HTMLInputElement: win.HTMLInputElement,
    HTMLButtonElement: win.HTMLButtonElement,
    HTMLAnchorElement: win.HTMLAnchorElement,
    HTMLImageElement: win.HTMLImageElement,
    HTMLSelectElement: win.HTMLSelectElement,
    HTMLOptionElement: win.HTMLOptionElement,
    HTMLTextAreaElement: win.HTMLTextAreaElement,
    SVGSVGElement: win.SVGSVGElement,
    DocumentFragment: win.DocumentFragment,
    Node: win.Node,
    Event: win.Event,
    MouseEvent: win.MouseEvent,
    KeyboardEvent: win.KeyboardEvent,
    MutationObserver: win.MutationObserver,
  };
  for (const [k, v] of Object.entries(globals)) {
    (globalThis as Record<string, unknown>)[k] = v;
  }
  domInstalled = true;
}

export interface MockHostOptions {
  characters?: CharacterDTO[];
  activeChatId?: string | null;
  activeCharacterId?: string | null;
  permissions?: string[];
  backendCapabilities?: Record<string, number>;
  frontendCapabilities?: Record<string, number>;
  omitUiEvents?: boolean;
  omitOnTeardown?: boolean;
  omitDomDecorator?: boolean;
  grantOnRequest?: boolean;
  dropInitialSendToBackendCount?: number;
}

export interface MockDrawerTabRecord {
  options: SpindleDrawerTabOptions;
  handle: SpindleDrawerTabHandle;
  activatedCount: number;
  destroyed: boolean;
}

export interface MockHostHarness {
  spindle: SpindleAPI;
  ctx: SpindleFrontendContext;
  characters: CharacterDTO[];
  drawerTabs: MockDrawerTabRecord[];
  injectedStyles: string[];
  registeredCommands: string[];
  openedDrawerTabIds: string[];
  permissionRequests: Array<{ permissions: string[]; reason?: string }>;
  sessionRoutedMessages: Array<{ payload: unknown; userId?: string; frontendSessionId?: string }>;
  emitBackendEvent(event: string, payload: unknown, userId?: string): void;
  emitFrontendEvent(event: string, payload: unknown): void;
  invokeCommand(commandId: string, chatId?: string | null, characterId?: string | null): Promise<void>;
  setKeyboardState(state: SpindleUIKeyboardState): void;
  grantPermissions(perms: string[]): void;
  revokePermissions(perms: string[]): void;
  getListenerCounts(): {
    backendEvents: number;
    frontendEvents: number;
    frontendMsgHandlers: number;
    backendMsgHandlers: number;
    domDecorators: number;
  };
}

function makeUuidFactory() {
  let counter = 0;
  return {
    v4(): string {
      counter += 1;
      const hex = counter.toString(16).padStart(12, '0');
      return `00000000-0000-4000-8000-${hex}`;
    },
    v7(): string {
      counter += 1;
      const ts = (1700000000000 + counter).toString(16).padStart(12, '0');
      return `${ts.slice(0, 8)}-${ts.slice(8, 12)}-7000-8000-${counter.toString(16).padStart(12, '0')}`;
    },
  };
}

export function createMockLumiverseHost(options: MockHostOptions = {}): MockHostHarness {
  ensureDomGlobals();
  document.head.innerHTML = '';
  document.body.innerHTML = '';

  const manifest: SpindleManifest = {
    version: '1.0.0',
    name: 'Creator Notes',
    identifier: 'lumiverse_creator_notes',
    author: 'Test',
    github: 'https://example.com',
    homepage: 'https://example.com',
    permissions: ['characters'],
  };

  const characters: CharacterDTO[] = (options.characters ?? []).map((c) => ({
    ...c,
    tags: [...c.tags],
    alternate_greetings: [...c.alternate_greetings],
    world_book_ids: [...c.world_book_ids],
    extensions: { ...c.extensions },
  }));

  const grantedPerms = new Set<string>(options.permissions ?? ['characters']);
  const uuidGen = makeUuidFactory();
  let remainingDrops = options.dropInitialSendToBackendCount ?? 0;

  const activeChatId: string | null = options.activeChatId ?? null;
  const activeCharacterId: string | null = options.activeCharacterId ?? null;

  const backendEventHandlers = new Map<string, Set<(payload: unknown, userId?: string) => void>>();
  const permissionChangedHandlers = new Set<(detail: PermissionChangedDetail) => void>();
  const frontendEventHandlers = new Map<string, Set<(payload: unknown) => void>>();
  const frontendMsgHandlers = new Set<(payload: unknown) => void>();
  const backendMsgHandlers = new Set<
    (payload: unknown, userId: string, frontendSessionId?: string) => void
  >();
  const commandHandlers = new Set<
    (commandId: string, context: { chatId?: string; characterId?: string }, origin?: { userId?: string; frontendSessionId?: string }) => void | Promise<void>
  >();
  const registeredCommands: string[] = [];
  const drawerTabs: MockDrawerTabRecord[] = [];
  const injectedStyles: string[] = [];
  const openedDrawerTabIds: string[] = [];
  const permissionRequests: Array<{ permissions: string[]; reason?: string }> = [];
  const sessionRoutedMessages: Array<{
    payload: unknown;
    userId?: string;
    frontendSessionId?: string;
  }> = [];
  const domDecorators = new Set<SpindleDomDecoratorOptions>();
  const teardownHandlers = new Set<() => void>();

  let keyboardState: SpindleUIKeyboardState = {
    visible: false,
    insetBottom: 0,
    viewportWidth: 1024,
    viewportHeight: 768,
  };
  const keyboardHandlers = new Set<(state: SpindleUIKeyboardState) => void>();

  const backendCaps = options.backendCapabilities ?? {
    'uuid-v1': 1,
    'frontend-session-routing-v1': 1,
    'character-search-v1': 1,
  };
  const frontendCaps = options.frontendCapabilities ?? {
    'frontend-uuid-v1': 1,
  };

  const notifyPermissionChanged = (permission: string, granted: boolean) => {
    const allGranted = Array.from(grantedPerms);
    for (const h of permissionChangedHandlers) {
      h({
        extensionId: manifest.identifier,
        permission,
        granted,
        allGranted,
      });
    }
  };

  const requirePerm = (perm: string) => {
    if (!grantedPerms.has(perm)) {
      throw new Error(`PERMISSION_DENIED:${perm} — ${perm} permission not granted`);
    }
  };

  const spindle = {
    uuid: uuidGen,
    host: {
      descriptorVersion: 1,
      lumiverseVersion: '1.0.0',
      capabilities: backendCaps,
      extensionInstallationId: 'ext-inst-1',
    },
    log: {
      info: () => {},
      warn: () => {},
      error: () => {},
      debug: () => {},
    },
    permissions: {
      has(perm: string) {
        return grantedPerms.has(perm);
      },
      async getGranted() {
        return Array.from(grantedPerms);
      },
      onChanged(handler: (detail: PermissionChangedDetail) => void) {
        permissionChangedHandlers.add(handler);
        return () => {
          permissionChangedHandlers.delete(handler);
        };
      },
      onDenied() {
        return () => {};
      },
    },
    on(event: string, handler: (payload: unknown, userId?: string) => void) {
      if (event === 'PERMISSION_CHANGED') {
        const wrapped = (detail: PermissionChangedDetail) => handler(detail);
        permissionChangedHandlers.add(wrapped);
        return () => {
          permissionChangedHandlers.delete(wrapped);
        };
      }
      let set = backendEventHandlers.get(event);
      if (!set) {
        set = new Set();
        backendEventHandlers.set(event, set);
      }
      set.add(handler);
      return () => {
        set!.delete(handler);
      };
    },
    characters: {
      async list(opts?: { limit?: number; offset?: number; search?: string }) {
        requirePerm('characters');
        const offset = opts?.offset ?? 0;
        const limit = opts?.limit ?? 50;
        let filtered = characters;
        if (opts?.search) {
          const q = opts.search.toLowerCase();
          filtered = characters.filter((c) => c.name.toLowerCase().includes(q));
        }
        return {
          data: filtered.slice(offset, offset + limit).map((c) => ({ ...c })),
          total: filtered.length,
        };
      },
      async get(id: string) {
        requirePerm('characters');
        const found = characters.find((c) => c.id === id);
        return found ? { ...found } : null;
      },
    },
    commands: {
      register(commands: Array<{ id: string }>) {
        for (const cmd of commands) {
          if (!registeredCommands.includes(cmd.id)) {
            registeredCommands.push(cmd.id);
          }
        }
      },
      unregister() {
        registeredCommands.length = 0;
      },
      onInvoked(handler: (commandId: string, context: { chatId?: string; characterId?: string }, origin?: { userId?: string; frontendSessionId?: string }) => void) {
        commandHandlers.add(handler);
        return () => {
          commandHandlers.delete(handler);
        };
      },
    },
    ui: {
      async openDrawerTab(tabId: string) {
        openedDrawerTabIds.push(tabId);
        const rec = drawerTabs.find((t) => t.options.id === tabId && !t.destroyed);
        rec?.handle.activate();
      },
    },
    sendToFrontend(
      payload: unknown,
      userId?: string,
      opts?: { frontendSessionId?: string },
    ) {
      sessionRoutedMessages.push({
        payload,
        userId,
        frontendSessionId: opts?.frontendSessionId,
      });
      for (const h of Array.from(frontendMsgHandlers)) {
        h(payload);
      }
    },
    onFrontendMessage(
      handler: (payload: unknown, userId: string, frontendSessionId?: string) => void,
    ) {
      backendMsgHandlers.add(handler);
      return () => {
        backendMsgHandlers.delete(handler);
      };
    },
  } as unknown as SpindleAPI;

  const ctx = {
    uuid: frontendCaps['frontend-uuid-v1'] ? uuidGen : undefined,
    host: {
      descriptorVersion: 1,
      lumiverseVersion: '1.0.0',
      capabilities: frontendCaps,
      extensionInstallationId: 'ext-inst-1',
    },
    manifest,
    dom: {
      addStyle(css: string) {
        injectedStyles.push(css);
        return () => {
          const idx = injectedStyles.indexOf(css);
          if (idx !== -1) injectedStyles.splice(idx, 1);
        };
      },
      cleanup() {},
    },
    events: {
      on(event: string, handler: (payload: unknown) => void) {
        let set = frontendEventHandlers.get(event);
        if (!set) {
          set = new Set();
          frontendEventHandlers.set(event, set);
        }
        set.add(handler);
        return () => {
          set!.delete(handler);
        };
      },
      emit() {},
    },
    ui: {
      events: options.omitUiEvents
        ? undefined
        : {
            getKeyboardState: () => keyboardState,
            onKeyboardChange(handler: (state: SpindleUIKeyboardState) => void) {
              keyboardHandlers.add(handler);
              return () => {
                keyboardHandlers.delete(handler);
              };
            },
          },
      registerDrawerTab(opts: SpindleDrawerTabOptions): SpindleDrawerTabHandle {
        const root = document.createElement('div');
        const activateHandlers = new Set<() => void>();
        const record: MockDrawerTabRecord = {
          options: opts,
          activatedCount: 0,
          destroyed: false,
          handle: {
            root,
            tabId: `spindle:${manifest.identifier}:tab:${opts.id}`,
            setTitle(title: string) {
              opts.title = title;
            },
            setShortName() {},
            setBadge() {},
            activate() {
              record.activatedCount += 1;
              openedDrawerTabIds.push(opts.id);
              for (const h of activateHandlers) h();
            },
            destroy() {
              record.destroyed = true;
              activateHandlers.clear();
            },
            onActivate(handler: () => void) {
              activateHandlers.add(handler);
              return () => {
                activateHandlers.delete(handler);
              };
            },
          },
        };
        drawerTabs.push(record);
        return record.handle;
      },
    },
    permissions: {
      async getGranted() {
        return Array.from(grantedPerms);
      },
      async request(perms: string[], opts?: { reason?: string }) {
        permissionRequests.push({ permissions: perms, reason: opts?.reason });
        if (options.grantOnRequest === false) {
          throw new Error('Permission request denied by user');
        }
        for (const p of perms) {
          const had = grantedPerms.has(p);
          grantedPerms.add(p);
          if (!had) notifyPermissionChanged(p, true);
        }
        return Array.from(grantedPerms);
      },
    },
    getActiveChat() {
      return {
        chatId: activeChatId,
        characterId: activeCharacterId,
      };
    },
    sendToBackend(payload: unknown) {
      if (remainingDrops > 0) {
        remainingDrops -= 1;
        return;
      }
      for (const h of Array.from(backendMsgHandlers)) {
        h(payload, 'user-1', 'session-1');
      }
    },
    characters: {
      async get(id: string) {
        requirePerm('characters');
        const found = characters.find((c) => c.id === id);
        return found ? { ...found } : null;
      },
    },
    onBackendMessage(handler: (payload: unknown) => void) {
      frontendMsgHandlers.add(handler);
      return () => {
        frontendMsgHandlers.delete(handler);
      };
    },
    registerDomDecorator: options.omitDomDecorator
      ? undefined
      : (opts: SpindleDomDecoratorOptions): SpindleDomDecoratorHandle => {
          domDecorators.add(opts);
          return {
            destroy() {
              domDecorators.delete(opts);
            },
          };
        },
    onTeardown: options.omitOnTeardown
      ? undefined
      : (handler: () => void) => {
          teardownHandlers.add(handler);
          return () => {
            teardownHandlers.delete(handler);
          };
        },
  } as unknown as SpindleFrontendContext;

  return {
    spindle,
    ctx,
    characters,
    drawerTabs,
    injectedStyles,
    registeredCommands,
    openedDrawerTabIds,
    permissionRequests,
    sessionRoutedMessages,
    emitBackendEvent(event: string, payload: unknown, userId = 'user-1') {
      const set = backendEventHandlers.get(event);
      if (!set) return;
      for (const h of Array.from(set)) {
        h(payload, userId);
      }
    },
    emitFrontendEvent(event: string, payload: unknown) {
      const set = frontendEventHandlers.get(event);
      if (!set) return;
      for (const h of Array.from(set)) {
        h(payload);
      }
    },
    async invokeCommand(commandId: string, chatId = activeChatId, characterId = activeCharacterId) {
      for (const h of Array.from(commandHandlers)) {
        await h(
          commandId,
          { chatId: chatId ?? undefined, characterId: characterId ?? undefined },
          { userId: 'user-1', frontendSessionId: 'session-1' },
        );
      }
    },
    setKeyboardState(state: SpindleUIKeyboardState) {
      keyboardState = state;
      for (const h of Array.from(keyboardHandlers)) {
        h(state);
      }
    },
    grantPermissions(perms: string[]) {
      for (const p of perms) {
        const had = grantedPerms.has(p);
        grantedPerms.add(p);
        if (!had) notifyPermissionChanged(p, true);
      }
    },
    revokePermissions(perms: string[]) {
      for (const p of perms) {
        const had = grantedPerms.delete(p);
        if (had) notifyPermissionChanged(p, false);
      }
    },
    getListenerCounts() {
      let backendEvents = 0;
      for (const s of backendEventHandlers.values()) backendEvents += s.size;
      let frontendEvents = 0;
      for (const s of frontendEventHandlers.values()) frontendEvents += s.size;
      return {
        backendEvents,
        frontendEvents,
        frontendMsgHandlers: frontendMsgHandlers.size,
        backendMsgHandlers: backendMsgHandlers.size,
        domDecorators: domDecorators.size,
      };
    },
  };
}
