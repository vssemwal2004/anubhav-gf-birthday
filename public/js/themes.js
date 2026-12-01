// Theme templates shared by the surprise page and the admin studio.

export const PRESETS = {
  rose: {
    name: 'Rose Gold Romance',
    mood: 'Blush, champagne and candlelight',
    background: '#14070f', primary: '#ff5c8a', secondary: '#ffb38a', accent: '#ffd36e', text: '#fff3f6',
  },
  galaxy: {
    name: 'Midnight Galaxy',
    mood: 'Violet nebula and starlight',
    background: '#060819', primary: '#8b5cf6', secondary: '#22d3ee', accent: '#f472b6', text: '#eef2ff',
  },
  royal: {
    name: 'Royal Gold',
    mood: 'Black velvet and gilded luxury',
    background: '#0c0a07', primary: '#d4af37', secondary: '#f3e3c3', accent: '#e0475b', text: '#fbf6ea',
  },
  sunset: {
    name: 'Sunset Bloom',
    mood: 'Coral skies and warm peach',
    background: '#1c0909', primary: '#ff7a45', secondary: '#ffc078', accent: '#ff3d7f', text: '#fff4ec',
  },
  aurora: {
    name: 'Aurora Mint',
    mood: 'Northern lights over ice',
    background: '#04131a', primary: '#2dd4bf', secondary: '#a7f3d0', accent: '#c084fc', text: '#ecfeff',
  },
  pastel: {
    name: 'Pastel Dream',
    mood: 'Light, airy cotton candy',
    background: '#fdf1f6', primary: '#e8508a', secondary: '#9b7bf0', accent: '#f6a93b', text: '#3a1830',
  },
};

export const THEME_KEYS = ['background', 'primary', 'secondary', 'accent', 'text'];

function hexToRgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function isLight(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

export function applyTheme(theme, el = document.documentElement) {
  for (const key of THEME_KEYS) {
    if (!theme[key]) continue;
    el.style.setProperty(`--${key}`, theme[key]);
    el.style.setProperty(`--${key}-rgb`, hexToRgb(theme[key]).join(' '));
  }
  el.dataset.tone = isLight(theme.background) ? 'light' : 'dark';
}
