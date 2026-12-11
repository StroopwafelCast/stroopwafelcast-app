/** The web app's dark theme (shadcn's neutral) and the logo's caramel, for the phone. */
export const colors = {
  background: '#0a0a0a',
  card: '#171717',
  muted: '#262626',
  border: 'rgba(255,255,255,0.1)',
  text: '#fafafa',
  textMuted: '#a1a1a1',
  primary: '#e5e5e5',
  primaryText: '#171717',
  accent: '#dc9230',
  danger: '#ff6467',
} as const;

/** Text sizes: phones get 14 for body text and 12 for small print (the web's 12 is a desktop size). */
export const text = { small: 12, body: 14, title: 17, heading: 22 } as const;

/** Spacing, and controls 40 high: a finger needs more than the web's 28. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
export const controlHeight = 40;
export const radius = 8;
