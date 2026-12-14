// ─── Idiomas: español (es-AR), inglés y portugués de Brasil ──────────────────
// Solución propia y liviana, sin dependencias: un diccionario JSON por idioma
// con claves por vista (home.*, play.*, board.*…), t() con parámetros
// {nombre} y plurales con Intl.PluralRules, y formatos de número y fecha con
// Intl. El idioma se guarda en localStorage como el resto de las
// preferencias; si falta una clave en en/pt se usa la de español.
//
// t() se puede llamar fuera de React (speakMove.ts, review.ts…): lee el idioma
// actual. Los componentes usan useT(), que además los vuelve a dibujar
// cuando cambia el idioma.
import { createPref } from '../store.ts';
import es from './es.json' with { type: 'json' };
import en from './en.json' with { type: 'json' };
import pt from './pt-BR.json' with { type: 'json' };

export type Lang = 'es' | 'en' | 'pt';
export const LANGS: readonly Lang[] = ['es', 'en', 'pt'];
/** Etiqueta BCP 47 para <html lang> e Intl. */
export const LOCALE: Record<Lang, string> = { es: 'es-AR', en: 'en', pt: 'pt-BR' };
/** Nombre de cada idioma en su propio idioma (para el selector). */
export const LANG_NAME: Record<Lang, string> = { es: 'Español', en: 'English', pt: 'Português' };

type Entry = string | Entry[] | { [k: string]: Entry };
type Dict = { [k: string]: Entry };
const DICTS: Record<Lang, Dict> = { es: es as Dict, en: en as Dict, pt: pt as Dict };

/** Idioma inicial: el del navegador si es uno de los nuestros; si no, español. */
export function detectLang(list: readonly string[] = (typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [])): Lang {
  for (const tag of list) {
    const base = tag.toLowerCase().split('-')[0];
    if (base === 'es' || base === 'en' || base === 'pt') return base;
  }
  return 'es';
}

export const lang = createPref<Lang>('chessy.lang', detectLang(), LANGS);
export const useLang = () => lang.use();

// <html lang> sigue al idioma elegido
const putHtmlLang = () => {
  try { document.documentElement.lang = LOCALE[lang.get()]; } catch { /* sin DOM */ }
};
putHtmlLang();
lang.subscribe(putHtmlLang);

function lookup(dict: Dict, key: string): Entry | undefined {
  let node: Entry | undefined = dict;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) return undefined;
    node = node[part];
  }
  return node;
}

export type Params = Record<string, string | number>;

const plurals = new Map<Lang, Intl.PluralRules>();
const pluralOf = (l: Lang, n: number) => {
  // CLDR pone el 0 en "one" para el portugués, pero en Brasil se dice
  // "0 dias", "0 erros": el cero va en plural
  if (l === 'pt' && n === 0) return 'other';
  if (!plurals.has(l)) plurals.set(l, new Intl.PluralRules(LOCALE[l]));
  return plurals.get(l)!.select(n);
};

/**
 * Texto traducido. Parámetros con {nombre}; si la clave es un objeto
 * { one, other, … } se elige la forma según params.count.
 */
export function translate(l: Lang, key: string, params?: Params): string {
  let node = lookup(DICTS[l], key);
  if (node === undefined && l !== 'es') node = lookup(DICTS.es, key);
  if (node === undefined) {
    if (import.meta.env?.DEV) console.warn(`[i18n] falta la clave ${key}`);
    return key;
  }
  if (Array.isArray(node)) return key;
  if (typeof node === 'object') {
    const n = Number(params?.count ?? 0);
    const form = node[pluralOf(l, n)] ?? node.other;
    node = typeof form === 'string' ? form : key;
  }
  if (!params) return node;
  return node.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in params ? (typeof params[name] === 'number' ? formatNumber(params[name] as number, l) : String(params[name])) : m);
}

/** Traducción en el idioma actual (también fuera de React). */
export const t = (key: string, params?: Params) => translate(lang.get(), key, params);

/** Lista de textos (variantes de una frase); en/pt sin la lista usan la de español. */
export function tList(key: string, l: Lang = lang.get()): string[] {
  const node = lookup(DICTS[l], key) ?? lookup(DICTS.es, key);
  return Array.isArray(node) ? node.filter((x): x is string => typeof x === 'string') : [];
}

/** Si existe la clave (en el idioma actual o en español). */
export const hasKey = (key: string) =>
  lookup(DICTS[lang.get()], key) !== undefined || lookup(DICTS.es, key) !== undefined;

/** Hook: t() que vuelve a dibujar el componente al cambiar el idioma. */
export function useT() {
  const [l] = lang.use();
  return { t: (key: string, params?: Params) => translate(l, key, params), lang: l, locale: LOCALE[l] };
}

/** Número con el separador del idioma (91,2 en español y portugués; 91.2 en inglés). */
export function formatNumber(n: number, l: Lang = lang.get(), opts?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(LOCALE[l], opts).format(n);
}
/** Número con una cantidad fija de decimales. */
export const formatFixed = (n: number, digits = 1, l: Lang = lang.get()) =>
  formatNumber(n, l, { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Porcentaje: formatPercent(91.2) → "91,2 %" / "91.2%". */
export const formatPercent = (pct: number, digits = 1, l: Lang = lang.get()) =>
  formatNumber(pct / 100, l, { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Fecha corta ("13 dic 2026", "Dec 13, 2026"). */
export function formatDate(d: Date | number, l: Lang = lang.get(), opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  return new Intl.DateTimeFormat(LOCALE[l], opts).format(d);
}
