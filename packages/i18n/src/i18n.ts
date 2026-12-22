import type { FlatNamespace, ParseKeys, TypeOptions } from 'i18next';
import i18next from 'i18next';

export const LOCALES = ['zh', 'en'] as const;
export type BuiltInLocale = typeof LOCALES[number];
export type Locale = string;

const DEFAULT_STORAGE_KEY = 'react-cordis:locale';
const LOCALE_ID_PATTERN = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;

export interface I18nConfig {
  storageKey?: string | false;
  locale?: Locale;
}

export interface LanguageRegistration {
  id: Locale;
  label: string;
  fallback: Locale;
}

export interface LocaleDefinition {
  readonly id: Locale;
  readonly label: string;
  readonly fallback?: Locale;
}

type LocaleResources = Record<string, unknown>;

/** Namespaces declared through i18next, or string in projects without resource types. */
export type TranslationNamespace = FlatNamespace;

/** Namespace-qualified keys for labels translated outside their owning component. */
export type TranslationKey = string extends FlatNamespace ? string : {
  [N in FlatNamespace]: `${N}:${ParseKeys<N> & string}`;
}[FlatNamespace];

type CheckDictionary<Provided, Schema> = [Schema] extends [string]
  ? string
  : [Schema] extends [object]
      ? Provided extends object
        ? Provided extends (...args: never[]) => unknown
          ? never
          : Provided extends readonly unknown[]
            ? Schema extends readonly unknown[] ? CheckDictionaryKeys<Provided, Schema> : never
            : CheckDictionaryKeys<Provided, Schema>
        : never
      : Schema;

type CheckDictionaryKeys<Provided, Schema> = {
  [K in keyof Provided]: K extends keyof Schema ? CheckDictionary<Provided[K], Schema[K]> : never;
};

type CheckDictionaries<N extends FlatNamespace, D> = [N] extends [keyof TypeOptions['resources']]
  ? { [L in keyof D]: CheckDictionary<D[L], TypeOptions['resources'][N]> }
  : D;

const BUILT_IN_LOCALES: readonly LocaleDefinition[] = [
  { id: 'zh', label: '中文', fallback: 'en' },
  { id: 'en', label: 'English' },
];

export class I18nRuntime {
  readonly instance = i18next.createInstance();

  private readonly catalog = new Map<string, LocaleDefinition>();
  private readonly resources = new Map<string, Map<string, LocaleResources>>();
  private disposed = false;
  private preference: Locale | undefined;
  private readonly storageKey: string | false;
  private readonly listeners = new Set<() => void>();
  private languageSnapshot: readonly LocaleDefinition[] = Object.freeze([]);
  private localeChange: Promise<void> | undefined;

  constructor(config: I18nConfig = {}, private readonly persistLocale?: (locale: Locale) => Promise<void>) {
    if (!config || typeof config !== 'object' || Array.isArray(config))
      throw new TypeError('i18n config must be an object');
    const { storageKey = DEFAULT_STORAGE_KEY, locale } = config;
    if (storageKey !== false && (typeof storageKey !== 'string' || !storageKey.trim()))
      throw new TypeError('i18n storageKey must be a non-empty string or false');
    if (locale !== undefined && (typeof locale !== 'string' || !LOCALE_ID_PATTERN.test(locale)))
      throw new TypeError('i18n locale must be a BCP 47-style tag');
    this.storageKey = storageKey;
    this.preference = locale ?? (storageKey
      ? readLocale(storageKey)
      : undefined);

    for (const locale of BUILT_IN_LOCALES)
      this.catalog.set(localeKey(locale.id), locale);
    this.publishLanguages();

    void this.instance.init({
      fallbackLng: locale => this.fallbackChain(locale),
      initAsync: false,
      interpolation: { escapeValue: false },
      lng: localeKey(this.resolveActive()),
      load: 'currentOnly',
      lowerCaseLng: true,
      react: {
        bindI18n: 'languageChanged languageCatalogChanged',
        bindI18nStore: 'added removed',
      },
      resources: {},
    });
    this.instance.on('languageChanged', this.onLanguageChanged);
    this.syncDocumentLanguage();
  }

  get locale(): Locale {
    const locale = this.instance.language || 'en';
    return this.catalog.get(localeKey(locale))?.id ?? locale;
  }

  get languages(): readonly LocaleDefinition[] {
    return this.languageSnapshot;
  }

  async setLocale(locale: Locale): Promise<void> {
    if (this.disposed)
      return;
    const language = this.catalog.get(localeKey(locale));
    if (!language)
      throw new Error(`locale "${locale}" is not registered`);

    const change = async () => {
      if (this.disposed)
        return;
      if (this.catalog.get(localeKey(language.id)) !== language)
        throw new Error(`locale "${language.id}" is no longer registered`);
      // Host persistence can be asynchronous; publish only after it succeeds.
      if (this.persistLocale)
        await this.persistLocale(language.id);
      if (this.disposed)
        return;
      if (this.catalog.get(localeKey(language.id)) !== language)
        throw new Error(`locale "${language.id}" is no longer registered`);
      this.preference = language.id;
      try {
        if (this.storageKey)
          localStorage.setItem(this.storageKey, language.id);
      }
      catch {}
      await this.instance.changeLanguage(localeKey(language.id));
    };
    if (!this.persistLocale)
      return change();
    const pending = this.localeChange
      ? this.localeChange.then(change, change)
      : change();
    this.localeChange = pending;
    try {
      await pending;
    }
    finally {
      if (this.localeChange === pending)
        this.localeChange = undefined;
    }
  }

  addLanguage(input: LanguageRegistration): () => void {
    if (this.disposed)
      return () => {};
    const language = normalizeLanguage(input);
    const key = localeKey(language.id);
    if (this.catalog.has(key))
      throw new Error(`locale "${language.id}" is already registered`);
    if (!this.catalog.has(localeKey(language.fallback!)))
      throw new Error(`locale fallback "${language.fallback}" is not registered`);

    this.catalog.set(key, language);
    try {
      this.assertFallbackChain(language.id);
    }
    catch (error) {
      this.catalog.delete(key);
      throw error;
    }
    this.publishLanguages();
    this.refreshActiveLocale();
    return () => {
      if (this.disposed || this.catalog.get(key) !== language)
        return;
      this.catalog.delete(key);
      this.publishLanguages();
      this.refreshActiveLocale();
    };
  }

  register<N extends FlatNamespace, D extends Record<string, LocaleResources>>(
    namespace: N,
    dictionaries: D & CheckDictionaries<NoInfer<N>, NoInfer<D>>,
  ): () => void;
  register(namespace: string, dictionaries: Record<string, LocaleResources>): () => void {
    if (this.disposed)
      return () => {};
    if (!namespace)
      throw new Error('locale namespace must not be empty');

    const entries = Object.entries(dictionaries);
    for (const [locale] of entries) {
      if (!LOCALE_ID_PATTERN.test(locale))
        throw new Error(`locale id "${locale}" is not a BCP 47-style tag`);
    }

    let namespaceResources = this.resources.get(namespace);
    if (!namespaceResources) {
      namespaceResources = new Map();
      this.resources.set(namespace, namespaceResources);
    }
    const registered = new Set(namespaceResources.keys());
    for (const [locale] of entries) {
      if (registered.has(localeKey(locale)))
        throw new Error(`locale namespace "${namespace}" already has locale "${locale}"`);
      registered.add(localeKey(locale));
    }
    const added = new Map<string, LocaleResources>();
    const cleanup = () => {
      let failed = false;
      let failure: unknown;
      for (const [key, resources] of added) {
        if (namespaceResources!.get(key) !== resources)
          continue;
        namespaceResources!.delete(key);
        try {
          this.instance.removeResourceBundle(key, namespace);
        }
        catch (error) {
          if (!failed)
            failure = error;
          failed = true;
        }
      }
      if (failed)
        throw failure;
    };
    try {
      for (const [locale, resources] of entries) {
        const key = localeKey(locale);
        if (namespaceResources.has(key))
          throw new Error(`locale namespace "${namespace}" already has locale "${locale}"`);
        added.set(key, resources);
        namespaceResources.set(key, resources);
        this.instance.addResourceBundle(key, namespace, resources);
      }
    }
    catch (error) {
      try {
        cleanup();
      }
      catch {}
      throw error;
    }

    let disposed = false;
    return () => {
      if (this.disposed || disposed)
        return;
      disposed = true;
      cleanup();
    };
  }

  subscribe(listener: () => void): () => void {
    if (!this.disposed)
      this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    if (this.disposed)
      return;
    this.disposed = true;
    this.instance.off('languageChanged', this.onLanguageChanged);
    this.listeners.clear();
  }

  private readonly onLanguageChanged = () => {
    if (this.disposed)
      return;
    this.syncDocumentLanguage();
    this.emitChange();
  };

  private refreshActiveLocale(): void {
    const active = this.resolveActive();
    if (this.locale === active) {
      this.emitChange();
      this.instance.emit('languageCatalogChanged');
    }
    else {
      void this.instance.changeLanguage(localeKey(active));
    }
  }

  private publishLanguages(): void {
    this.languageSnapshot = Object.freeze([
      ...this.catalog.values(),
    ]);
  }

  private resolveActive(): Locale {
    const preferred = this.preference
      ? this.catalog.get(localeKey(this.preference))
      : undefined;
    return preferred?.id ?? detectLocale(this.languages) ?? 'en';
  }

  private assertFallbackChain(start: Locale): void {
    const seen = new Set<string>();
    let current = this.catalog.get(localeKey(start));
    while (current) {
      const key = localeKey(current.id);
      if (seen.has(key))
        throw new Error(`locale fallback cycle includes "${current.id}"`);
      seen.add(key);
      if (key === 'en')
        return;
      if (!current.fallback)
        throw new Error(`locale "${current.id}" fallback chain does not reach "en"`);
      current = this.catalog.get(localeKey(current.fallback));
      if (!current)
        throw new Error('locale fallback is not registered');
    }
  }

  private fallbackChain(start: string | undefined): Locale[] {
    const chain: Locale[] = [];
    const seen = new Set<string>();
    let current = start && this.catalog.get(localeKey(start));
    while (current && !seen.has(localeKey(current.id))) {
      seen.add(localeKey(current.id));
      chain.push(localeKey(current.id));
      current = current.fallback
        ? this.catalog.get(localeKey(current.fallback))
        : undefined;
    }
    if (!seen.has('en'))
      chain.push('en');
    return chain;
  }

  private syncDocumentLanguage(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = this.locale === 'zh'
        ? 'zh-CN'
        : this.locale;
    }
  }

  private emitChange(): void {
    for (const listener of [...this.listeners]) {
      if (this.disposed)
        return;
      try {
        listener();
      }
      catch (error) {
        console.error('i18n subscriber failed:', error);
      }
    }
  }
}

function normalizeLanguage(input: LanguageRegistration): LocaleDefinition {
  if (!LOCALE_ID_PATTERN.test(input.id))
    throw new Error(`locale id "${input.id}" is not a BCP 47-style tag`);
  if (!LOCALE_ID_PATTERN.test(input.fallback))
    throw new Error(`locale fallback "${input.fallback}" is not a BCP 47-style tag`);
  if (!input.label.trim())
    throw new Error('locale label must not be empty');
  return Object.freeze({ ...input });
}

function detectLocale(locales: readonly LocaleDefinition[]): Locale | undefined {
  if (typeof window === 'undefined' || typeof navigator === 'undefined')
    return undefined;
  for (const requested of [
    ...(navigator.languages ?? []),
    navigator.language,
  ]) {
    if (typeof requested !== 'string' || !requested)
      continue;
    const exact = locales.find(locale => localeKey(locale.id) === localeKey(requested));
    if (exact)
      return exact.id;
    const primary = localeKey(requested).split('-')[0];
    const matchingLanguage = locales.find(locale => localeKey(locale.id).split('-')[0] === primary);
    if (matchingLanguage)
      return matchingLanguage.id;
  }
  return undefined;
}

function readLocale(storageKey: string): Locale | undefined {
  try {
    return localStorage.getItem(storageKey) ?? undefined;
  }
  catch {
    return undefined;
  }
}

function localeKey(locale: string): string {
  try {
    return Intl.getCanonicalLocales(locale)[0]!.toLowerCase();
  }
  catch {}
  return locale.toLowerCase();
}
