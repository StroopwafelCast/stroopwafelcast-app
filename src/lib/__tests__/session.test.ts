import { Platform } from 'react-native';

import { closeLocalNetworkIntro, loadSession, session } from '../session';

const mockSecure = new Map<string, string>();
const mockFiles = new Set<string>();
let mockFull = false;

jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockSecure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockSecure.set(key, value),
  deleteItemAsync: async (key: string) => void mockSecure.delete(key),
}));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'documents' },
  File: class {
    path: string;
    constructor(...parts: string[]) {
      this.path = parts.join('/');
    }
    get exists() {
      return mockFiles.has(this.path);
    }
    writeSync() {
      if (mockFull) throw new Error('No space');
      mockFiles.add(this.path);
    }
  },
}));

const server = { id: 'made-up', url: 'http://server.test:8097', version: '1.0.0', features: [] };

describe('what an earlier install kept', () => {
  const os = Platform.OS;
  beforeEach(() => {
    mockFull = false;
    mockFiles.clear();
    mockSecure.clear();
    mockSecure.set('stroopwafelcast.servers', JSON.stringify([server]));
    mockSecure.set('stroopwafelcast.server', server.id);
    mockSecure.set(`stroopwafelcast.token.${server.id}`, 'token');
    mockSecure.set('stroopwafelcast.quality', '720');
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    Platform.OS = os;
    jest.restoreAllMocks();
  });

  it('goes on the first start of a new iPhone install', async () => {
    Platform.OS = 'ios';
    await loadSession();
    expect(session()).toMatchObject({ loaded: true, servers: [], server: null, token: null });
    expect(mockSecure.size).toBe(0);
  });

  it('stays on the next starts', async () => {
    Platform.OS = 'ios';
    mockFiles.add('documents/installed');
    await loadSession();
    expect(session()).toMatchObject({ loaded: true, servers: [server], server, token: 'token' });
    expect(mockSecure.size).toBe(4);
  });

  it('stays when the phone has no space for the file', async () => {
    Platform.OS = 'ios';
    mockFull = true;
    await loadSession();
    expect(session()).toMatchObject({ loaded: true, server, token: 'token' });
  });

  it('is left alone on Android, which removes it itself', async () => {
    Platform.OS = 'android';
    await loadSession();
    expect(session()).toMatchObject({ loaded: true, server, token: 'token' });
    expect(mockFiles.size).toBe(0);
  });
});

describe('the introduction to the local network permission', () => {
  const os = Platform.OS;
  beforeEach(() => {
    mockFull = false;
    mockFiles.clear();
    mockSecure.clear();
    Platform.OS = 'ios';
  });
  afterEach(() => {
    Platform.OS = os;
    jest.restoreAllMocks();
  });

  it('shows on an iPhone until it is closed, and not on the next starts', async () => {
    await loadSession();
    expect(session().localNetworkIntro).toBe(true);
    closeLocalNetworkIntro();
    expect(session().localNetworkIntro).toBe(false);
    await loadSession();
    expect(session().localNetworkIntro).toBe(false);
  });

  it('closes when the phone has no space to save that', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await loadSession();
    mockFull = true;
    closeLocalNetworkIntro();
    expect(session().localNetworkIntro).toBe(false);
  });

  it('does not show with a saved server', async () => {
    mockFiles.add('documents/installed');
    mockSecure.set('stroopwafelcast.servers', JSON.stringify([server]));
    await loadSession();
    expect(session().localNetworkIntro).toBe(false);
  });

  it('does not show on Android', async () => {
    Platform.OS = 'android';
    await loadSession();
    expect(session().localNetworkIntro).toBe(false);
  });
});
