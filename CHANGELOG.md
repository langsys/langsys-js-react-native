# Changelog

## 0.1.0 — Unreleased (experimental)

Hooks-first binding over `langsys-js-typescript` 0.7.5 or later, graded against SDK spec 8.8.1
(`CONFORMANCE.md`).

- `useT`, `useCurrentLocale`, `useTranslations`, `useLocaleStore`, `useSignal`,
  `createLocaleStore` — identical implementations to the web React binding
  (`useSyncExternalStore` is core React). `useWriteEnabled` surfaces the server's write
  decision unchanged.
- `langsys-js-react-native/babel`, a Babel plugin for Metro and Expo: a value interpolated into
  `t()` text, or into a `` t`…` `` tag, becomes a named placeholder, with the value as its param,
  so one sentence registers once for every user. Values are evaluated in the order written, and
  the plugin runs before later plugins such as React Compiler. Optional.
- `inCategory`, for a `t()` call moved to another category: the previous category's translation
  renders until the new category has one, and Langsys copies it across.
- `localeHeaders()`, the `Accept-Language` header for the user's locale, for an app's own API.
- `useServerMessage`, with `resolveServerMessages`, for messages an API returns; a renamed
  messages category through `messagesPreviousCategory`.
- Pending registrations are sent when the app leaves the foreground (`AppState`).
- An app with no credentials boots and renders source text; `requireCredentials: true` makes the
  first `t()` throw `LangsysConfigurationError` instead.
- Re-exported from the core by reference: `LangsysApp` (reference lists, `loadSnapshot`,
  `seedCatalog`, `setWriteGrant`, `isConfigured`, …), `setPersistStorage` with an MMKV recipe,
  the write-capability signals, `isCategoryRef`, `SnapshotError`, `LegacyFormatError`.
- `<DontTranslate>` as an API-parity `<Text>` pass-through. No `<Translate>` or `<Phrase>`: they
  walk a DOM, which React Native does not have.
