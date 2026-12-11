import { appTooOld, hasFeature } from '../features';
import type { Server } from '../session';

jest.mock('expo-secure-store', () => ({}));

const server = (more: Partial<Server>): Server => ({ id: 'a1b2', url: 'http://media.test', version: '1.0.0', ...more });

describe('hasFeature', () => {
  it('is true only for what the server lists', () => {
    expect(hasFeature(server({ features: ['sign-in-codes'] }), 'sign-in-codes')).toBe(true);
    expect(hasFeature(server({ features: [] }), 'sign-in-codes')).toBe(false);
  });

  it('is false while the features are unknown, and without a server', () => {
    expect(hasFeature(server({ features: undefined }), 'sign-in-codes')).toBe(false);
    expect(hasFeature(server({ features: null }), 'sign-in-codes')).toBe(false);
    expect(hasFeature(null, 'sign-in-codes')).toBe(false);
  });
});

describe('appTooOld', () => {
  it('compares this app with the oldest the server works with', () => {
    expect(appTooOld(server({ minAppVersion: null }), '0.1.0')).toBe(false);
    expect(appTooOld(server({ minAppVersion: undefined }), '0.1.0')).toBe(false);
    expect(appTooOld(server({ minAppVersion: '0.1.0' }), '0.1.0')).toBe(false);
    expect(appTooOld(server({ minAppVersion: '0.0.9' }), '0.1.0')).toBe(false);
    expect(appTooOld(server({ minAppVersion: '0.2.0' }), '0.1.0')).toBe(true);
    expect(appTooOld(server({ minAppVersion: '0.1.0' }), '0.1.0-dev.3')).toBe(false);
    expect(appTooOld(null, '0.1.0')).toBe(false);
  });
});
