import { readReturn } from '../provider-sign-in';

const read = (query: string) => readReturn(`stroopwafelcast://sign-in${query}`, 'Voordeur');

describe('coming back from the sign-in provider', () => {
  it('gives the code to exchange', () => {
    expect(read('?code=made-up_1')).toEqual({ kind: 'signed-in', code: 'made-up_1' });
    // Some systems put a slash before the query.
    expect(read('/?code=made-up_1')).toEqual({ kind: 'signed-in', code: 'made-up_1' });
  });

  it('names who is not linked', () => {
    expect(read('?provider=not-linked&code=c1&name=noor%20%26%20co')).toEqual({
      kind: 'not-linked',
      code: 'c1',
      name: 'noor & co',
    });
  });

  it('says what went wrong', () => {
    const text = (query: string) => {
      const result = read(query);
      return result.kind === 'problem' ? result.text : result.kind;
    };
    expect(text('?provider=denied')).toBe("Voordeur didn't allow it.");
    expect(text('?provider=at-home')).toMatch(/at home/);
    expect(text('?provider=expired')).toMatch(/too long/);
    expect(text('?provider=something-new')).toMatch(/failed/);
    expect(text('?provider=not-linked')).toMatch(/failed/);
    expect(text('?code=%E0%A4%A')).toMatch(/failed/);
    expect(text('')).toMatch(/failed/);
  });
});
