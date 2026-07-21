/**
 * Thema's werken via een `data-theme`-attribuut op <html>; de kleurpaletten
 * zelf staan als CSS-variabele-overrides in index.css. De keuze wordt in
 * localStorage bewaard en vóór de eerste render toegepast (main.tsx).
 */
export interface Theme {
  id: string;
  label: string;
  /** Voorbeeldkleur voor het bolletje in de kiezer. */
  swatch: string;
}

export const themes: Theme[] = [
  { id: 'groen', label: 'Groen', swatch: '#1b5e20' },
  { id: 'zeegroen', label: 'Zeegroen', swatch: '#26a69a' },
  { id: 'blauw', label: 'Blauw', swatch: '#1565c0' },
  { id: 'donker', label: 'Donker', swatch: '#263238' },
];

const THEME_KEY = 'theme';
export const DEFAULT_THEME = 'groen';

export function getTheme(): string {
  const saved = localStorage.getItem(THEME_KEY);
  return themes.some((t) => t.id === saved) ? (saved as string) : DEFAULT_THEME;
}

export function applyTheme(id: string): void {
  const theme = themes.some((t) => t.id === id) ? id : DEFAULT_THEME;
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
}
