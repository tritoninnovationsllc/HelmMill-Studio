import { EngravingFontId, Polyline } from '../types/panel';

export interface EngravingFontOption {
  id: EngravingFontId;
  name: string;
  description: string;
}

export const ENGRAVING_FONTS: EngravingFontOption[] = [
  { id: 'block', name: 'Helm Block', description: 'Clean geometric marine sans (default)' },
  { id: 'futura', name: 'Futura Medium', description: 'Geometric architectural sans-serif' },
  { id: 'helvetica', name: 'Helvetica Neue Medium', description: 'Tight Swiss grotesque sans-serif' },
  { id: 'arial', name: 'Arial', description: 'Classic utilitarian neo-grotesque sans' },
  { id: 'condensed', name: 'Condensed Sans', description: 'Narrow profile for longer labels' },
  { id: 'extended', name: 'Extended Marine', description: 'Wide yacht-style helm lettering' },
  { id: 'italic', name: 'Sport Italic', description: 'Forward-slanted console lettering' },
  { id: 'serif', name: 'Classic Serif', description: 'Traditional serifed stem accents' },
  { id: 'stencil', name: 'Military Stencil', description: 'Segmented industrial stencil cuts' },
];

/**
 * Crisp single-stroke engineering vector font for CNC V-bit / end-mill engraving.
 * Each glyph is defined in a normalized box:
 *   x in [0 .. width] (typical width 4.0, height 6.0)
 *   y in [0 .. 6] where 0 is cap top and 6 is baseline (matches SVG Y-down coordinates)
 */
interface GlyphDef {
  w: number;
  strokes: Array<Array<[number, number]>>;
}

const GLYPHS: Record<string, GlyphDef> = {
  A: { w: 4.4, strokes: [[[0, 6], [2.2, 0], [4.4, 6]], [[0.85, 3.9], [3.55, 3.9]]] },
  B: { w: 4.0, strokes: [[[0, 6], [0, 0], [2.8, 0], [3.6, 0.7], [3.6, 2.0], [2.8, 2.8], [0, 2.8]], [[2.8, 2.8], [3.9, 3.5], [3.9, 5.1], [2.9, 6], [0, 6]]] },
  C: { w: 4.0, strokes: [[[4.0, 1.1], [3.0, 0], [1.2, 0], [0, 1.2], [0, 4.8], [1.2, 6], [3.0, 6], [4.0, 4.9]]] },
  D: { w: 4.0, strokes: [[[0, 6], [0, 0], [2.4, 0], [3.9, 1.4], [3.9, 4.6], [2.4, 6], [0, 6]]] },
  E: { w: 3.6, strokes: [[[3.6, 0], [0, 0], [0, 6], [3.6, 6]], [[0, 2.9], [2.7, 2.9]]] },
  F: { w: 3.5, strokes: [[[3.5, 0], [0, 0], [0, 6]], [[0, 2.9], [2.6, 2.9]]] },
  G: { w: 4.2, strokes: [[[4.1, 1.1], [3.1, 0], [1.2, 0], [0, 1.2], [0, 4.8], [1.2, 6], [3.2, 6], [4.1, 5.0], [4.1, 3.1], [2.3, 3.1]]] },
  H: { w: 4.0, strokes: [[[0, 0], [0, 6]], [[4.0, 0], [4.0, 6]], [[0, 2.9], [4.0, 2.9]]] },
  I: { w: 2.0, strokes: [[[0.2, 0], [1.8, 0]], [[1.0, 0], [1.0, 6]], [[0.2, 6], [1.8, 6]]] },
  J: { w: 3.4, strokes: [[[3.3, 0], [3.3, 4.6], [2.2, 6], [0.9, 6], [0, 4.9]]] },
  K: { w: 4.0, strokes: [[[0, 0], [0, 6]], [[3.9, 0], [0, 3.5]], [[1.3, 2.3], [4.0, 6]]] },
  L: { w: 3.4, strokes: [[[0, 0], [0, 6], [3.4, 6]]] },
  M: { w: 4.8, strokes: [[[0, 6], [0, 0], [2.4, 3.8], [4.8, 0], [4.8, 6]]] },
  N: { w: 4.0, strokes: [[[0, 6], [0, 0], [4.0, 6], [4.0, 0]]] },
  O: { w: 4.2, strokes: [[[1.2, 0], [3.0, 0], [4.2, 1.3], [4.2, 4.7], [3.0, 6], [1.2, 6], [0, 4.7], [0, 1.3], [1.2, 0]]] },
  P: { w: 3.9, strokes: [[[0, 6], [0, 0], [2.8, 0], [3.8, 0.9], [3.8, 2.4], [2.8, 3.3], [0, 3.3]]] },
  Q: { w: 4.3, strokes: [[[1.2, 0], [3.0, 0], [4.2, 1.3], [4.2, 4.6], [3.0, 6], [1.2, 6], [0, 4.6], [0, 1.3], [1.2, 0]], [[2.4, 4.2], [4.3, 6.2]]] },
  R: { w: 4.0, strokes: [[[0, 6], [0, 0], [2.8, 0], [3.8, 0.9], [3.8, 2.3], [2.8, 3.2], [0, 3.2]], [[2.1, 3.2], [4.0, 6]]] },
  S: { w: 4.0, strokes: [[[3.9, 1.0], [2.9, 0], [1.1, 0], [0.1, 0.9], [0.1, 2.0], [1.1, 2.8], [2.9, 3.1], [4.0, 4.0], [4.0, 5.1], [2.9, 6], [1.0, 6], [0, 5.0]]] },
  T: { w: 4.0, strokes: [[[0, 0], [4.0, 0]], [[2.0, 0], [2.0, 6]]] },
  U: { w: 4.0, strokes: [[[0, 0], [0, 4.7], [1.1, 6], [2.9, 6], [4.0, 4.7], [4.0, 0]]] },
  V: { w: 4.2, strokes: [[[0, 0], [2.1, 6], [4.2, 0]]] },
  W: { w: 5.4, strokes: [[[0, 0], [1.2, 6], [2.7, 1.8], [4.2, 6], [5.4, 0]]] },
  X: { w: 4.0, strokes: [[[0, 0], [4.0, 6]], [[4.0, 0], [0, 6]]] },
  Y: { w: 4.0, strokes: [[[0, 0], [2.0, 2.9], [4.0, 0]], [[2.0, 2.9], [2.0, 6]]] },
  Z: { w: 3.8, strokes: [[[0, 0], [3.8, 0], [0, 6], [3.8, 6]]] },

  '0': { w: 4.0, strokes: [[[1.1, 0], [2.9, 0], [3.9, 1.2], [3.9, 4.8], [2.9, 6], [1.1, 6], [0.1, 4.8], [0.1, 1.2], [1.1, 0]], [[0.6, 5.0], [3.4, 1.0]]] },
  '1': { w: 2.8, strokes: [[[0.5, 1.1], [1.6, 0], [1.6, 6]], [[0.4, 6], [2.8, 6]]] },
  '2': { w: 3.9, strokes: [[[0.1, 1.2], [1.1, 0], [2.9, 0], [3.9, 1.0], [3.9, 2.2], [0, 6], [3.9, 6]]] },
  '3': { w: 3.9, strokes: [[[0.1, 0.9], [1.1, 0], [2.9, 0], [3.8, 0.9], [3.8, 2.0], [2.7, 2.9], [1.6, 2.9]], [[2.7, 2.9], [3.9, 3.8], [3.9, 5.0], [2.8, 6], [1.0, 6], [0, 5.0]]] },
  '4': { w: 4.0, strokes: [[[2.9, 6], [2.9, 0], [0, 4.1], [4.0, 4.1]]] },
  '5': { w: 3.9, strokes: [[[3.7, 0], [0.3, 0], [0.1, 2.7], [1.2, 2.3], [2.8, 2.3], [3.9, 3.3], [3.9, 4.9], [2.8, 6], [1.0, 6], [0, 5.0]]] },
  '6': { w: 3.9, strokes: [[[3.7, 0.9], [2.7, 0], [1.2, 0], [0.1, 1.3], [0.1, 4.8], [1.1, 6], [2.8, 6], [3.9, 4.9], [3.9, 3.7], [2.8, 2.8], [1.1, 2.8], [0.1, 3.7]]] },
  '7': { w: 3.8, strokes: [[[0, 0], [3.8, 0], [1.3, 6]]] },
  '8': { w: 4.0, strokes: [[[1.1, 2.9], [0.2, 2.1], [0.2, 0.9], [1.1, 0], [2.9, 0], [3.8, 0.9], [3.8, 2.1], [2.9, 2.9], [1.1, 2.9], [0.1, 3.8], [0.1, 5.0], [1.1, 6], [2.9, 6], [3.9, 5.0], [3.9, 3.8], [2.9, 2.9]]] },
  '9': { w: 3.9, strokes: [[[3.8, 2.5], [2.8, 3.3], [1.1, 3.3], [0.1, 2.4], [0.1, 1.1], [1.1, 0], [2.8, 0], [3.8, 1.2], [3.8, 4.7], [2.7, 6], [1.1, 6], [0.2, 5.1]]] },

  ' ': { w: 2.8, strokes: [] },
  '-': { w: 3.0, strokes: [[[0.3, 3.1], [2.7, 3.1]]] },
  '_': { w: 3.8, strokes: [[[0, 6.1], [3.8, 6.1]]] },
  '/': { w: 3.2, strokes: [[[0.2, 6], [3.0, 0]]] },
  '\\': { w: 3.2, strokes: [[[0.2, 0], [3.0, 6]]] },
  '+': { w: 3.6, strokes: [[[0.3, 3.0], [3.3, 3.0]], [[1.8, 1.5], [1.8, 4.5]]] },
  '.': { w: 1.4, strokes: [[[0.6, 5.6], [0.8, 5.6], [0.8, 6.0], [0.6, 6.0], [0.6, 5.6]]] },
  ',': { w: 1.6, strokes: [[[0.9, 5.6], [0.5, 6.7]]] },
  ':': { w: 1.4, strokes: [[[0.6, 2.0], [0.8, 2.0], [0.8, 2.4], [0.6, 2.4], [0.6, 2.0]], [[0.6, 5.4], [0.8, 5.4], [0.8, 5.8], [0.6, 5.8], [0.6, 5.4]]] },
  '&': { w: 4.4, strokes: [[[4.2, 6], [0.8, 2.2], [0.8, 0.9], [1.7, 0], [2.8, 0], [3.5, 0.9], [3.5, 1.8], [0.1, 4.3], [0.1, 5.2], [1.1, 6], [2.5, 6], [4.1, 3.9]]] },
  '(': { w: 2.0, strokes: [[[1.6, 0], [0.6, 1.3], [0.4, 3.0], [0.6, 4.7], [1.6, 6]]] },
  ')': { w: 2.0, strokes: [[[0.4, 0], [1.4, 1.3], [1.6, 3.0], [1.4, 4.7], [0.4, 6]]] },
  '#': { w: 4.0, strokes: [[[1.1, 0.5], [0.7, 5.5]], [[3.3, 0.5], [2.9, 5.5]], [[0.2, 2.1], [3.8, 2.1]], [[0.1, 4.0], [3.7, 4.0]]] },
  '°': { w: 2.4, strokes: [[[1.2, 0.2], [1.9, 0.6], [1.9, 1.4], [1.2, 1.8], [0.5, 1.4], [0.5, 0.6], [1.2, 0.2]]] },
  '\'': { w: 1.4, strokes: [[[0.7, 0], [0.7, 1.5]]] },
  '"': { w: 2.2, strokes: [[[0.6, 0], [0.6, 1.5]], [[1.6, 0], [1.6, 1.5]]] },
  '!': { w: 1.4, strokes: [[[0.7, 0], [0.7, 4.0]], [[0.6, 5.5], [0.8, 5.5], [0.8, 5.9], [0.6, 5.9], [0.6, 5.5]]] },
  '?': { w: 3.6, strokes: [[[0.2, 1.1], [1.1, 0], [2.6, 0], [3.5, 0.9], [3.5, 2.0], [1.8, 3.2], [1.8, 4.2]], [[1.7, 5.5], [1.9, 5.5], [1.9, 5.9], [1.7, 5.9], [1.7, 5.5]]] },
};

const STENCIL_OVERRIDES: Record<string, GlyphDef> = {
  A: { w: 4.4, strokes: [[[0, 6], [1.95, 0.7]], [[2.45, 0.7], [4.4, 6]], [[1.25, 3.9], [3.15, 3.9]]] },
  B: { w: 4.0, strokes: [[[0, 0], [0, 6]], [[0.7, 0], [2.8, 0], [3.6, 0.7], [3.6, 2.0], [2.8, 2.8], [0.7, 2.8]], [[0.7, 2.8], [2.8, 2.8], [3.9, 3.5], [3.9, 5.1], [2.9, 6], [0.7, 6]]] },
  D: { w: 4.0, strokes: [[[0, 0], [0, 6]], [[0.75, 0], [2.4, 0], [3.9, 1.4], [3.9, 4.6], [2.4, 6], [0.75, 6]]] },
  E: { w: 3.6, strokes: [[[0, 0], [0, 6]], [[0.75, 0], [3.6, 0]], [[0.75, 2.9], [2.7, 2.9]], [[0.75, 6], [3.6, 6]]] },
  F: { w: 3.5, strokes: [[[0, 0], [0, 6]], [[0.75, 0], [3.5, 0]], [[0.75, 2.9], [2.6, 2.9]]] },
  H: { w: 4.0, strokes: [[[0, 0], [0, 6]], [[4.0, 0], [4.0, 6]], [[0.75, 2.9], [3.25, 2.9]]] },
  K: { w: 4.0, strokes: [[[0, 0], [0, 6]], [[3.9, 0], [0.75, 2.9]], [[1.6, 2.7], [4.0, 6]]] },
  N: { w: 4.0, strokes: [[[0, 0], [0, 6]], [[0.75, 0.5], [3.25, 5.5]], [[4.0, 0], [4.0, 6]]] },
  O: { w: 4.2, strokes: [[[1.7, 0], [1.2, 0], [0, 1.3], [0, 4.7], [1.2, 6], [1.7, 6]], [[2.5, 0], [3.0, 0], [4.2, 1.3], [4.2, 4.7], [3.0, 6], [2.5, 6]]] },
  P: { w: 3.9, strokes: [[[0, 0], [0, 6]], [[0.75, 0], [2.8, 0], [3.8, 0.9], [3.8, 2.4], [2.8, 3.3], [0.75, 3.3]]] },
  Q: { w: 4.3, strokes: [[[1.7, 0], [1.2, 0], [0, 1.3], [0, 4.6], [1.2, 6], [1.7, 6]], [[2.5, 0], [3.0, 0], [4.2, 1.3], [4.2, 4.6], [3.0, 6], [2.5, 6]], [[2.6, 4.4], [4.3, 6.2]]] },
  R: { w: 4.0, strokes: [[[0, 0], [0, 6]], [[0.75, 0], [2.8, 0], [3.8, 0.9], [3.8, 2.3], [2.8, 3.2], [0.75, 3.2]], [[2.1, 3.6], [4.0, 6]]] },
  '0': { w: 4.0, strokes: [[[1.6, 0], [1.1, 0], [0.1, 1.2], [0.1, 4.8], [1.1, 6], [1.6, 6]], [[2.4, 0], [2.9, 0], [3.9, 1.2], [3.9, 4.8], [2.9, 6], [2.4, 6]]] },
  '4': { w: 4.0, strokes: [[[2.9, 0], [2.9, 6]], [[2.2, 0.6], [0, 4.1], [2.2, 4.1]], [[3.5, 4.1], [4.0, 4.1]]] },
  '6': { w: 3.9, strokes: [[[3.7, 0.9], [2.7, 0], [1.2, 0], [0.1, 1.3], [0.1, 4.8], [1.1, 6], [1.7, 6]], [[2.4, 6], [2.8, 6], [3.9, 4.9], [3.9, 3.7], [2.8, 2.8], [1.1, 2.8], [0.6, 3.3]]] },
  '8': { w: 4.0, strokes: [[[1.6, 0], [1.1, 0], [0.2, 0.9], [0.2, 2.1], [1.1, 2.9], [1.6, 2.9]], [[2.4, 0], [2.9, 0], [3.8, 0.9], [3.8, 2.1], [2.9, 2.9], [2.4, 2.9]], [[1.6, 2.9], [1.1, 2.9], [0.1, 3.8], [0.1, 5.0], [1.1, 6], [1.6, 6]], [[2.4, 2.9], [2.9, 2.9], [3.9, 3.8], [3.9, 5.0], [2.9, 6], [2.4, 6]]] },
  '9': { w: 3.9, strokes: [[[3.3, 2.9], [2.8, 3.3], [1.1, 3.3], [0.1, 2.4], [0.1, 1.1], [1.1, 0], [1.7, 0]], [[2.4, 0], [2.8, 0], [3.8, 1.2], [3.8, 4.7], [2.7, 6], [1.1, 6], [0.2, 5.1]]] },
};

const FUTURA_OVERRIDES: Record<string, GlyphDef> = {
  A: { w: 4.5, strokes: [[[0, 6], [2.25, 0], [4.5, 6]], [[0.95, 4.15], [3.55, 4.15]]] },
  C: { w: 4.5, strokes: [[[4.35, 1.3], [3.3, 0.2], [2.15, 0], [1.0, 0.4], [0.2, 1.4], [0, 3.0], [0.2, 4.6], [1.0, 5.6], [2.15, 6], [3.3, 5.8], [4.35, 4.7]]] },
  E: { w: 3.1, strokes: [[[3.1, 0], [0, 0], [0, 6], [3.1, 6]], [[0, 2.85], [2.5, 2.85]]] },
  F: { w: 2.9, strokes: [[[2.9, 0], [0, 0], [0, 6]], [[0, 2.85], [2.4, 2.85]]] },
  G: { w: 4.7, strokes: [[[4.4, 1.2], [3.35, 0.2], [2.2, 0], [1.0, 0.4], [0.2, 1.4], [0, 3.0], [0.2, 4.6], [1.0, 5.6], [2.2, 6], [3.5, 5.7], [4.5, 4.5], [4.5, 3.1], [2.7, 3.1]]] },
  I: { w: 1.0, strokes: [[[0.5, 0], [0.5, 6]]] },
  J: { w: 2.4, strokes: [[[2.1, 0], [2.1, 4.6], [1.6, 5.6], [0.8, 6], [0, 5.6]]] },
  M: { w: 5.2, strokes: [[[0, 6], [0.65, 0], [2.6, 5.5], [4.55, 0], [5.2, 6]]] },
  N: { w: 4.4, strokes: [[[0, 6], [0, 0], [4.4, 6], [4.4, 0]]] },
  O: { w: 4.8, strokes: [[[2.4, 0], [3.7, 0.4], [4.6, 1.5], [4.8, 3.0], [4.6, 4.5], [3.7, 5.6], [2.4, 6], [1.1, 5.6], [0.2, 4.5], [0, 3.0], [0.2, 1.5], [1.1, 0.4], [2.4, 0]]] },
  Q: { w: 4.9, strokes: [[[2.4, 0], [3.7, 0.4], [4.6, 1.5], [4.8, 3.0], [4.6, 4.5], [3.7, 5.6], [2.4, 6], [1.1, 5.6], [0.2, 4.5], [0, 3.0], [0.2, 1.5], [1.1, 0.4], [2.4, 0]], [[3.0, 4.3], [4.9, 6.2]]] },
  '1': { w: 2.0, strokes: [[[0.2, 0.4], [1.2, 0], [1.2, 6]]] },
};

const HELVETICA_OVERRIDES: Record<string, GlyphDef> = {
  I: { w: 1.2, strokes: [[[0.6, 0], [0.6, 6]]] },
  C: { w: 4.1, strokes: [[[4.05, 1.5], [3.4, 0.3], [2.2, 0], [1.1, 0.3], [0.25, 1.3], [0, 3.0], [0.25, 4.7], [1.1, 5.7], [2.2, 6], [3.4, 5.7], [4.05, 4.5]]] },
  G: { w: 4.3, strokes: [[[4.1, 1.4], [3.4, 0.3], [2.2, 0], [1.05, 0.3], [0.25, 1.3], [0, 3.0], [0.25, 4.7], [1.05, 5.7], [2.2, 6], [3.45, 5.7], [4.2, 4.6], [4.2, 3.0], [2.5, 3.0]]] },
  M: { w: 4.8, strokes: [[[0, 6], [0, 0], [2.4, 5.2], [4.8, 0], [4.8, 6]]] },
  O: { w: 4.3, strokes: [[[2.15, 0], [3.35, 0.35], [4.1, 1.4], [4.3, 3.0], [4.1, 4.6], [3.35, 5.65], [2.15, 6], [0.95, 5.65], [0.2, 4.6], [0, 3.0], [0.2, 1.4], [0.95, 0.35], [2.15, 0]]] },
  R: { w: 4.1, strokes: [[[0, 6], [0, 0], [2.7, 0], [3.65, 0.65], [3.75, 1.65], [3.5, 2.5], [2.6, 3.0], [0, 3.0]], [[2.7, 3.0], [3.5, 3.7], [3.85, 6]]] },
  '1': { w: 2.2, strokes: [[[0.1, 1.1], [1.2, 0.8], [1.5, 0], [1.5, 6]]] },
  '7': { w: 3.7, strokes: [[[0, 0], [3.7, 0], [2.3, 2.4], [1.2, 6]]] },
};

const ARIAL_OVERRIDES: Record<string, GlyphDef> = {
  I: { w: 1.2, strokes: [[[0.6, 0], [0.6, 6]]] },
  E: { w: 3.5, strokes: [[[3.5, 0], [0, 0], [0, 6], [3.5, 6]], [[0, 3.1], [3.0, 3.1]]] },
  F: { w: 3.3, strokes: [[[3.3, 0], [0, 0], [0, 6]], [[0, 3.1], [2.8, 3.1]]] },
  G: { w: 4.3, strokes: [[[4.15, 1.2], [3.3, 0.2], [2.15, 0], [1.0, 0.35], [0.2, 1.4], [0, 3.0], [0.2, 4.6], [1.0, 5.65], [2.2, 6], [3.6, 5.6], [4.25, 4.9], [4.25, 3.2], [2.4, 3.2]]] },
  J: { w: 3.0, strokes: [[[2.7, 0], [2.7, 4.5], [2.2, 5.6], [1.3, 6], [0.45, 5.6], [0, 4.6]]] },
  R: { w: 4.2, strokes: [[[0, 6], [0, 0], [2.6, 0], [3.6, 0.7], [3.6, 2.1], [2.6, 2.9], [0, 2.9]], [[2.1, 2.9], [4.2, 6]]] },
  '1': { w: 2.3, strokes: [[[0.2, 1.4], [1.5, 0], [1.5, 6]]] },
};

const GLYPH_CAP_HEIGHT = 6.0;
const BASE_ADVANCE_GAP = 1.15;

export interface VectorTextResult {
  polylines: Polyline[];
  width: number;
  height: number;
}

function getStyledGlyphStrokes(
  ch: string,
  base: GlyphDef,
  fontId: EngravingFontId
): { w: number; strokes: Array<Array<[number, number]>> } {
  if (fontId === 'stencil' && STENCIL_OVERRIDES[ch]) {
    return STENCIL_OVERRIDES[ch];
  }
  if (fontId === 'futura' && FUTURA_OVERRIDES[ch]) {
    return FUTURA_OVERRIDES[ch];
  }
  if (fontId === 'helvetica' && HELVETICA_OVERRIDES[ch]) {
    return HELVETICA_OVERRIDES[ch];
  }
  if (fontId === 'arial' && ARIAL_OVERRIDES[ch]) {
    return ARIAL_OVERRIDES[ch];
  }
  if (fontId !== 'serif' || ch === 'I') {
    return base;
  }

  const extra: Array<Array<[number, number]>> = [];
  const addedKeys = new Set<string>();
  const addSerif = (x: number, y: number, len = 0.55) => {
    const key = `${x.toFixed(2)},${y.toFixed(2)}`;
    if (addedKeys.has(key)) return;
    addedKeys.add(key);
    extra.push([[x - len, y], [x + len, y]]);
  };

  for (const stroke of base.strokes) {
    if (stroke.length < 2) continue;
    const first = stroke[0];
    const second = stroke[1];
    const last = stroke[stroke.length - 1];
    const prev = stroke[stroke.length - 2];

    if ((first[1] === 0 || first[1] === 6) && Math.abs(second[1] - first[1]) >= 1.2) {
      addSerif(first[0], first[1], Math.abs(second[0] - first[0]) < 0.35 ? 0.52 : 0.42);
    }
    if ((last[1] === 0 || last[1] === 6) && Math.abs(prev[1] - last[1]) >= 1.2) {
      addSerif(last[0], last[1], Math.abs(prev[0] - last[0]) < 0.35 ? 0.52 : 0.42);
    }
  }

  // Crisp hanging end-caps on horizontal top/bottom bars (E, F, L, T, Z)
  if (ch === 'T') {
    extra.push([[0, 0], [0, 0.85]], [[4.0, 0], [4.0, 0.85]]);
  } else if (ch === 'E') {
    extra.push([[3.6, 0], [3.6, 0.8]], [[3.6, 5.2], [3.6, 6]], [[2.7, 2.3], [2.7, 3.5]]);
  } else if (ch === 'F') {
    extra.push([[3.5, 0], [3.5, 0.8]], [[2.6, 2.3], [2.6, 3.5]]);
  } else if (ch === 'L') {
    extra.push([[3.4, 5.1], [3.4, 6]]);
  } else if (ch === 'Z') {
    extra.push([[0, 0], [0, 0.8]], [[3.8, 5.2], [3.8, 6]]);
  }

  return {
    w: base.w,
    strokes: [...base.strokes, ...extra],
  };
}

/**
 * Converts a text string into centered single-stroke polylines in millimeters.
 * Coordinates are positioned around (centerX, topY) using SVG Y-down coordinates.
 */
export function textToPolylines(
  rawText: string,
  centerX: number,
  topY: number,
  capHeightMm: number,
  letterSpacing = 0.25,
  fontId: EngravingFontId = 'block',
  bold = false
): VectorTextResult {
  const text = rawText.toUpperCase();
  if (!text.trim()) {
    return { polylines: [], width: 0, height: 0 };
  }

  const xFactor =
    fontId === 'condensed'
      ? 0.72
      : fontId === 'extended'
        ? 1.28
        : fontId === 'futura'
          ? 1.06
          : fontId === 'helvetica'
            ? 0.98
            : fontId === 'arial'
              ? 1.03
              : fontId === 'serif'
                ? 1.05
                : 1.0;
  const italicShear = fontId === 'italic' ? 0.25 : 0;
  const gapMult =
    fontId === 'condensed'
      ? 0.78
      : fontId === 'extended'
        ? 1.22
        : fontId === 'futura'
          ? 1.08
          : fontId === 'helvetica'
            ? 0.9
            : fontId === 'arial'
              ? 0.96
              : fontId === 'serif'
                ? 1.12
                : 1.0;

  const scaleY = capHeightMm / GLYPH_CAP_HEIGHT;
  const scaleX = scaleY * xFactor;
  const boldDx = bold ? Math.max(0.14, capHeightMm * 0.042) : 0;
  const gap = (BASE_ADVANCE_GAP + letterSpacing * 2.2) * scaleY * gapMult + (bold ? boldDx * 2.2 : 0);

  const chars = Array.from(text);
  const resolved = chars.map((ch) =>
    getStyledGlyphStrokes(ch, GLYPHS[ch] ?? GLYPHS[' '], fontId)
  );

  let totalWidth = 0;
  resolved.forEach((g, idx) => {
    totalWidth += g.w * scaleX;
    if (idx < resolved.length - 1) totalWidth += gap;
  });

  // Account for slight visual centering shift of italic slant
  const slantOffset = italicShear * GLYPH_CAP_HEIGHT * 0.5 * scaleY;
  const startX = centerX - totalWidth / 2 - slantOffset;
  const polylines: Polyline[] = [];
  let cursorX = startX;
  const passOffsets = bold ? [-boldDx, boldDx] : [0];

  resolved.forEach((g, idx) => {
    g.strokes.forEach((stroke) => {
      passOffsets.forEach((dx) => {
        polylines.push(
          stroke.map(([gx, gy]) => ({
            x: cursorX + dx + gx * scaleX + (GLYPH_CAP_HEIGHT - gy) * italicShear * scaleY,
            y: topY + gy * scaleY,
          }))
        );
      });
    });
    cursorX += g.w * scaleX;
    if (idx < resolved.length - 1) cursorX += gap;
  });

  return {
    polylines,
    width: totalWidth + boldDx * 2 + (italicShear > 0 ? slantOffset * 1.4 : 0),
    height: capHeightMm,
  };
}
