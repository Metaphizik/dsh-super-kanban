import { AsyncLocalStorage } from "node:async_hooks";
import enMessages from "../locales/en.mjs";
import ruMessages from "../locales/ru.mjs";

const languageStorage = new AsyncLocalStorage();

/** Source-keyed catalogs shipped with this bundle. Chinese stays the lossless source. */
export const catalogs = Object.freeze({ en: enMessages, ru: ruMessages });

/**
 * Explicit catalog selection. An empty value is not a language: callers that
 * need the install default use {@link boardLanguage}. Chinese, Russian and
 * every other explicit tag (English fallback) are supported.
 */
export function normalizeLanguage(value) {
  const text = String(value || "");
  if (/^zh(?:-|$)/i.test(text)) return "zh";
  if (/^ru(?:-|$)/i.test(text)) return "ru";
  return "en";
}

/**
 * Board language for generated text. Missing or malformed input stays Chinese
 * so an existing install keeps its current behavior. Explicit Chinese stays
 * Chinese, Russian uses the Russian catalog and every other explicit tag uses
 * English.
 */
export function boardLanguage(value) {
  const text = String(value ?? "").trim();
  if (!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u.test(text)) return "zh";
  return normalizeLanguage(text);
}

/** Language for the current request or scan. Unset work stays Chinese. */
export function currentLanguage() {
  return languageStorage.getStore() || "zh";
}

/** Run `fn` in a board language. A language already on the stack is kept. */
export function runWithLanguage(language, fn) {
  if (languageStorage.getStore()) return fn();
  return languageStorage.run(boardLanguage(language), fn);
}

/**
 * Source-keyed messages keep Chinese lossless without a second drifting catalog.
 * `catalogSet` is normally `{ en, ru }`: Chinese returns the source, Russian
 * picks the Russian catalog with English as a fallback for missing keys, and
 * every other language picks English. A plain source-keyed catalog is still
 * accepted for backwards compatibility.
 *
 * Interpolation is positional and literal: values are never treated as code,
 * HTML, catalog keys or replacement-string syntax. Missing values remain visible.
 */
export function createTranslator(catalogSet, language = "en") {
  return function translate(source, values = []) {
    const active = typeof language === "function" ? language() : language;
    const tag = String(active || "");
    const chinese = /^zh(?:-|$)/i.test(tag);
    const layered = Boolean(catalogSet) && typeof catalogSet === "object"
      && Boolean(catalogSet.en) && typeof catalogSet.en === "object";
    let message = source;
    if (!chinese) {
      if (layered) {
        const preferred = /^ru(?:-|$)/i.test(tag) ? catalogSet.ru : catalogSet.en;
        if (preferred && Object.hasOwn(preferred, source)) message = preferred[source];
        else if (Object.hasOwn(catalogSet.en, source)) message = catalogSet.en[source];
      } else if (catalogSet && Object.hasOwn(catalogSet, source)) {
        message = catalogSet[source];
      }
    }
    const list = Array.isArray(values) ? values : values && typeof values === "object" ? values : [];
    return String(message).replace(/\{(\d+)\}/g, (token, index) =>
      Object.hasOwn(list, index) ? String(list[index]) : token);
  };
}

// Generated labels follow the active board language. The Chinese source stays
// the fallback, so evidence, paths and identifiers passed as values are copied
// literally and are never looked up in the catalog.
export const t = createTranslator(catalogs, currentLanguage);
