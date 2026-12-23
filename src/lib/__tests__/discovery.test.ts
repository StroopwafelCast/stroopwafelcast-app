import { candidateUrls, serverFromHealth, serverTooOld, subnetHosts, versionAtLeast } from '../discovery';
import { serverIconUrl, serverName } from '../session';

describe('candidateUrls', () => {
  it('adds http and tries the default port first', () => {
    expect(candidateUrls('media.test')).toEqual(['http://media.test:8097', 'http://media.test']);
    expect(candidateUrls(' 10.1.2.3 ')).toEqual(['http://10.1.2.3:8097', 'http://10.1.2.3']);
  });

  it('keeps a port or https as typed', () => {
    expect(candidateUrls('media.test:9000')).toEqual(['http://media.test:9000']);
    expect(candidateUrls('https://media.test')).toEqual(['https://media.test']);
    expect(candidateUrls('HTTPS://Media.test:8443/web/home?x=1')).toEqual(['https://media.test:8443']);
  });

  it('refuses what is not an address', () => {
    expect(candidateUrls('')).toEqual([]);
    expect(candidateUrls('ftp://media.test')).toEqual([]);
    expect(candidateUrls('http://')).toEqual([]);
  });
});

describe('subnetHosts', () => {
  it('lists the other 253 hosts, nearest first', () => {
    const hosts = subnetHosts('10.20.30.40');
    expect(hosts).toHaveLength(253);
    expect(hosts).not.toContain('10.20.30.40');
    expect(hosts.slice(0, 2).sort()).toEqual(['10.20.30.39', '10.20.30.41']);
    expect(hosts).not.toContain('10.20.30.0');
    expect(hosts).not.toContain('10.20.30.255');
  });

  it('is empty for anything but IPv4', () => {
    expect(subnetHosts('10.20.30')).toEqual([]);
    expect(subnetHosts('fe80::1')).toEqual([]);
    expect(subnetHosts('10.20.30.256')).toEqual([]);
  });
});

describe('candidateUrls, more', () => {
  it('takes IPv6 in brackets', () => {
    expect(candidateUrls('[fd00::12]:9000')).toEqual(['http://[fd00::12]:9000']);
  });

  it('refuses a bad port or spaces in the name', () => {
    expect(candidateUrls('media.test:99999')).toEqual([]);
    expect(candidateUrls('media test')).toEqual([]);
  });
});

describe('versionAtLeast', () => {
  it('compares versions, counting builds of the same version', () => {
    expect(versionAtLeast('0.9.9', '0.9.9')).toBe(true);
    expect(versionAtLeast('0.9.9-dev.4', '0.9.9')).toBe(true);
    expect(versionAtLeast('0.10.0', '0.9.9')).toBe(true);
    expect(versionAtLeast('1.0.0', '0.9.9')).toBe(true);
    expect(versionAtLeast('0.9.8', '0.9.9')).toBe(false);
    expect(versionAtLeast('nonsense', '0.9.9')).toBe(false);
  });
});

describe('serverFromHealth', () => {
  const url = 'http://media.test:8097';

  it('keeps what the server can do and the app it needs', () => {
    const server = serverFromHealth(url, {
      status: 'ok',
      version: '0.9.9',
      id: 'a1b2',
      features: ['sign-in-codes', 'later-thing'],
      minAppVersion: '0.2.0',
    });
    expect(server).toEqual({
      id: 'a1b2',
      url,
      version: '0.9.9',
      features: ['sign-in-codes', 'later-thing'],
      minAppVersion: '0.2.0',
      name: null,
      icon: null,
    });
    expect(serverTooOld(server!)).toBe(false);
  });

  it('keeps its own name and icon', () => {
    const health = { status: 'ok', version: '0.9.15', id: 'a1b2', features: [] };
    const server = serverFromHealth(url, { ...health, name: ' Testcast ', icon: '0c1d2e3f' })!;
    expect(server).toMatchObject({ name: 'Testcast', icon: '0c1d2e3f' });
    expect(serverIconUrl(server)).toBe('http://media.test:8097/api/branding/icon?v=0c1d2e3f');
    expect(serverName(server)).toBe('Testcast');

    // Whatever answers on the network isn't trusted with more than a version there.
    const odd = serverFromHealth(url, { ...health, name: '  ', icon: '../x' })!;
    expect(odd).toMatchObject({ name: null, icon: null });
    expect(serverIconUrl(odd)).toBeNull();
    expect(serverName(odd)).toBe('StroopwafelCast');
  });

  it('marks a server that lists no features as too old', () => {
    const server = serverFromHealth(url, { status: 'ok', version: '0.9.8', id: 'a1b2' });
    expect(server?.features).toBeNull();
    expect(server?.minAppVersion).toBeNull();
    expect(serverTooOld(server!)).toBe(true);
  });

  it('is not too old when its features have not been read yet', () => {
    expect(serverTooOld({ features: undefined })).toBe(false);
    expect(serverTooOld({ features: [] })).toBe(false);
  });

  it('keeps only names from the list', () => {
    expect(serverFromHealth(url, { status: 'ok', version: '1.0.0', id: 'a1b2', features: ['a', 3, null] })?.features)
      .toEqual(['a']);
  });

  it('is null for what is not a StroopwafelCast server', () => {
    expect(serverFromHealth(url, { status: 'down', version: '0.9.9', id: 'a1b2' })).toBeNull();
    expect(serverFromHealth(url, { status: 'ok', id: 'a1b2' })).toBeNull();
  });
});
