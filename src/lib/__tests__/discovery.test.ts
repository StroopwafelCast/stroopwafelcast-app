import { candidateUrls, subnetHosts, versionAtLeast } from '../discovery';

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
