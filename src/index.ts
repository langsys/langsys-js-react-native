/**
 * langsys-js-react-native — React Native binding over `langsys-js-typescript`.
 * EXPERIMENTAL (hooks-first).
 *
 * The whole `t()` pipeline runs on Hermes: catalog fetch through global
 * `fetch`, locale switching, plural and gender forms through Hermes `Intl`, and
 * registration from write-enabled sessions, behind the same hooks as the web
 * React binding (`useSyncExternalStore` is core React, not DOM).
 *
 * Absent by design: `<Translate>` and `<Phrase>`, which walk a DOM tree that
 * React Native does not have. Coverage is explicit: what an app passes to
 * `t()` translates. `<DontTranslate>` ships as an API-parity `<Text>`
 * pass-through.
 *
 * Storage: React Native has no `localStorage`, so out of the box the catalog
 * cache is in memory and a cold start refetches it. Inject a synchronous adapter
 * at startup (MMKV fits) through `setPersistStorage`:
 *
 *   import { MMKV } from 'react-native-mmkv';
 *   import { setPersistStorage } from 'langsys-js-react-native';
 *
 *   const storage = new MMKV({ id: 'langsys' });
 *   setPersistStorage({
 *       getItem: (key) => storage.getString(key) ?? null,
 *       setItem: (key, value) => storage.set(key, value),
 *   });
 *   // then LangsysApp.init(...) as usual
 *
 * Values in `t()` text become placeholders through the build transform,
 * `langsys-js-react-native/babel` (see `./transform/babel.ts`).
 */

// Wires React Native's AppState to the core's teardown flush (see ./teardown.ts).
import './teardown.js';

import {
    LangsysApp as _LangsysApp,
    type CatalogSnapshot,
    type CategoryMoveOptions,
    type CategoryRef,
    type ExtractParamKeys,
    type LegacyKeyFile,
    type ParamPrimitive,
    type ParamsFor,
    type PersistStorage,
    type Signal,
    type TArgs,
    type TFunction,
    type TranslationParams,
    type WriteGrant,
    type iCategories,
    type iCountry,
    type iCountryDialCode,
    type iCountryList,
    type iCurrency,
    type iCurrencyList,
    type iLangsysInitConfig as iVanillaInitConfig,
    type iLangsysResponse,
    type iLanguageName,
    type iLocaleData,
    type iLocaleDefault,
    type iLocaleFlat,
    type iTranslations,
    type RegistrationReason,
    type RegistrationResult,
} from 'langsys-js-typescript';

// Reactive primitives (raw signals) — re-exported for advanced/direct
// subscription. `tSignal` is exposed under the friendlier name `t`.
export { currentlyLoadedLocale, createSignal, sTranslations, tSignal as t } from 'langsys-js-typescript';

// Server-computed session state, by reference and unadapted. The web React
// binding withholds the raw `writeEnabled` because a server render would read
// it before hydration; React Native has no server render and no hydration pass,
// so there is nothing to adapt and BIND-6 says re-export. Surface these, never
// branch on them (BIND-2). Pinned by `src/surface.test.ts`.
export { autoDiscovery, writeEnabled } from 'langsys-js-typescript';

// Write grant — supply a short-lived token after `init()` (e.g. once the user
// logs in). Standalone alias for `LangsysApp.setWriteGrant`; both re-authorize.
export { setWriteGrant } from 'langsys-js-typescript';

// Server messages (MSG): resolve entries from a response body at the key the
// server attached them under (or through a resolver the app supplies), and
// render them — the template through `t()` when the catalog holds it, the
// entry's own `message` otherwise. In components, `useServerMessage` keeps one
// current.
export {
    DEFAULT_SERVER_MESSAGE_CATEGORY,
    fillTemplate,
    renderServerMessage,
    resolveServerMessages,
    templateMarkers,
    toServerMessage,
    type ResolveServerMessagesOptions,
    type ServerMessage,
    type ServerMessagePieces,
} from 'langsys-js-typescript';

// Bundled catalog snapshots (SNAP): `LangsysApp.loadSnapshot` seeds the catalog
// synchronously from a snapshot shipped with the app, and throws `SnapshotError`,
// naming the reason, for one that was edited or is not a snapshot.
export { SnapshotError, type SnapshotRefusal } from 'langsys-js-typescript';

// Content moved between categories (MOVE): `t('Buy now', inCategory('Checkout', { previousCategory: 'Header' }))`
// renders and registers under `Checkout`, and shows `Header`'s translation until `Checkout` has one.
export { inCategory, isCategoryRef } from 'langsys-js-typescript';

// The request header naming the user's language, for an app's calls to its own API (FRM-6):
// `fetch(url, { headers: { ...localeHeaders() } })`.
export { localeHeaders } from 'langsys-js-typescript';

// Thrown at first use under `requireCredentials` when `init()` had no key or project id (WIRE-4);
// a legacy key file the core cannot read throws `LegacyFormatError` from `init()` (MIG).
export { LangsysConfigurationError, LegacyFormatError } from 'langsys-js-typescript';

// Storage injection (see module docs above) + locale canonicalization + API client.
export { canonicalizeLocale, LangsysAppAPI, setPersistStorage } from 'langsys-js-typescript';

// Hooks — the React-idiomatic reactive layer (same surface as langsys-js-react).
export {
    createLocaleStore,
    useCurrentLocale,
    useLocaleStore,
    useSignal,
    useServerMessage,
    useT,
    useTranslations,
    useWriteEnabled,
} from './hooks.js';

// Components
export { DontTranslate, type DontTranslateProps } from './components/DontTranslate.js';

// Type re-exports.
export type {
    CatalogSnapshot,
    CategoryMoveOptions,
    CategoryRef,
    ExtractParamKeys,
    LegacyKeyFile,
    ParamPrimitive,
    ParamsFor,
    PersistStorage,
    Signal,
    TArgs,
    TFunction,
    TranslationParams,
    RegistrationReason,
    RegistrationResult,
    WriteGrant,
    iCategories,
    iCountry,
    iCountryDialCode,
    iCountryList,
    iCurrency,
    iCurrencyList,
    iLangsysResponse,
    iLanguageName,
    iLocaleData,
    iLocaleDefault,
    iLocaleFlat,
    iTranslations,
};

/**
 * RN-flavored init config. Identical to the base SDK's config except
 * `UserLocaleStore` is typed as a `Signal<string>` — create one with
 * `createLocaleStore()` or get one from `useLocaleStore`.
 */
export interface iLangsysInitConfig extends Omit<iVanillaInitConfig, 'UserLocaleStore'> {
    UserLocaleStore: Signal<string>;
}

/**
 * RN SDK entry point — the core singleton itself, re-exported **by reference**,
 * with `init` narrowed to the RN-flavoured config.
 *
 * Not a wrapper class that delegates each core method: a list of methods goes
 * stale silently, and a member the core adds later is unreachable here until
 * someone adds it too. A by-reference export cannot fall behind — a public
 * member added to the core is reachable the moment it exists — and it
 * preserves identity: `LangsysApp.x` is the core's own member, called on the
 * core's own object. Its methods read `this`, so call them on `LangsysApp`,
 * not destructured. Sound because the binding overrides no core behaviour.
 *
 * `Omit<typeof _LangsysApp, 'init'>` is keyof-mapped, so it does not widen the
 * core's `private` members. Pinned by `src/surface.test.ts`.
 */
export const LangsysApp: Omit<typeof _LangsysApp, 'init'> & {
    /** Initialize Langsys. Pass a `Signal<string>` (from `createLocaleStore`) as `UserLocaleStore`. */
    init(config: iLangsysInitConfig): Promise<iLangsysResponse>;
} = _LangsysApp;
