# langsys-js-react-native

React Native binding for [Langsys](https://langsys.dev) — realtime, continuous
translations with automatic token discovery. The phrase in your code is the
lookup key **and** the base-language default: no keys file, no extraction step.

> **Status: experimental, hooks-first.** The full `t()` pipeline runs on
> Hermes, behind the same hooks as
> [`langsys-js-react`](https://github.com/langsys/langsys-js-react). The
> DOM-oriented components, `<Translate>` and `<Phrase>`, are not part of this
> package (see [Not in this package](#not-in-this-package)). Built on
> [`langsys-js-typescript`](https://github.com/langsys/langsys-js-typescript)
> 0.7.5 or later, installed with it.

## Setup

```sh
npm install langsys-js-react-native
```

Add the placeholder transform to your Babel config, which Metro and Expo both
read. It is one line, and optional (see
[Values in your text](#values-in-your-text)):

```js
// babel.config.js
module.exports = {
    presets: ['module:@react-native/babel-preset'], // or 'babel-preset-expo'
    plugins: ['langsys-js-react-native/babel'],
};
```

## Translating text

The base SDK's `t()` path is platform-clean: transport is global `fetch`,
formatting is `Intl` (Hermes ships it), and every browser-global touch is
guarded. So the hooks work as they do on the web:

```tsx
import { Text, View } from 'react-native';
import { LangsysApp, useLocaleStore, useT } from 'langsys-js-react-native';

function Greeting({ name }: { name: string }) {
    const t = useT();
    return <Text>{t('Hello, {name}!', 'Greetings', { name })}</Text>;
}

export default function App() {
    const [locale, setLocale, store] = useLocaleStore('en-US');
    // init once (module scope or a top-level effect):
    // LangsysApp.init({ projectid, key, UserLocaleStore: store });
    return (
        <View>
            <Greeting name="Sarah" />
        </View>
    );
}
```

Locale-aware number and date params, category disambiguation, and registration
from write-enabled sessions behave like the web SDKs. Two things differ on React
Native — see [Known limitations](#known-limitations).

Content waiting to be registered is sent when the app leaves the foreground —
`AppState` leaving `active` — so it isn't stranded when the OS suspends or
kills the app. The package wires this up itself when it loads; there is
nothing to call.

## Write phrases flat

Write a phrase as the sentence reads, each value a `{placeholder}`, and pass the
values as params. Langsys makes the plural and gender forms every language
needs, the base language included, so a count needs nothing more than the
count:

```tsx
t('You have {count} new messages', 'Inbox', { count }); // ✅ the plural forms are Langsys's to make
t('{count, plural, one {# new message} other {# new messages}}', 'Inbox', { count }); // ❌ grammar written by hand
```

Two sentences that only look like one are two phrases, chosen in code: a
sentence that says something different at zero (`Your inbox is empty.` beside
`You have {count} new messages`), and one that differs in the source language
itself (his or her, iOS or Android).

## Values in your text

A value from a variable is a placeholder, never part of the phrase: `Hello
{name}` registers once, while `Hello Ana` and `Hello Luis` would register one
phrase per user, each translated and charged on its own, and none of them can
be given plural or gendered forms.

With the Babel plugin in your config, write the value into the text and the
build turns it into a placeholder and its param:

```tsx
t(`Welcome back, ${user.firstName}`, 'Account');
// builds as t('Welcome back, {first_name}', 'Account', { first_name: user.firstName })

t('You have ' + items.length + ' items in your cart', 'Cart');
// builds as t('You have {items_count} items in your cart', 'Cart', { items_count: items.length })

t`Welcome back, ${user.firstName}`;
// builds as t`Welcome back, ${{ first_name: user.firstName }}`
```

- **Which calls.** A `t` that `useT()` returned (`const t = useT()`, or
  `useT()` called or used as the tag directly), with `useT` imported from
  `langsys-js-react-native`. Another function named `t` is left alone, and a
  file that does not import `useT` from this package is not touched. The
  plugin rewrites them as the build begins, so a plugin later in the build,
  such as React Compiler, sees the rewritten calls.
- **The tag form**, `` t`…` ``, names a value written as a one-key object,
  `${{ name }}`, by its key. The plugin writes every other value that way,
  with its derived name. It reads only what the tag holds as written: a
  one-key object kept in a variable, `${greeting}`, is a value like any other,
  named `greeting`.
- **Names** come from the expression: `user.firstName` → `first_name`,
  `items.length` → `items_count`, `price.value` → `price`,
  `formatDate(order.date)` → `date`. A name you write yourself always wins: a
  `{name}` or `%name%` in the text with `name` in the params.
- **An expression no name can be derived from** (a sum, a condition, a call with
  several arguments) is named `value`, `value_2`, …, and the build prints a
  warning naming the file, line and column. Name it yourself to silence it:
  write `{total}` in the text and pass `{ total: a + b }`.
- **A key built in the call** is left as built, since a legacy key file looks
  it up that way: a text whose written parts hold only letters, digits, `_`,
  `.`, `:` and `-`, such as `errors.${code}` or `status_${status}`. That
  includes `${a}-${b}` and `${label}:`, which hold nothing else to translate.
- **Order of evaluation.** The values run first, as written, then the category
  and the params.
- **A second argument held in a variable**, `t(text, options)`, may be a
  category, an `inCategory()` reference or params, which the build cannot
  tell. The plugin leaves the choice to the call, as `t()` itself makes it,
  and adds `isCategoryRef` to the file's import from this package for that.

Without the plugin, `t()` registers the text it is given, as it renders: a
value written into the text becomes part of the phrase. A tag holding a value
that is not a one-key object renders its text as written and registers
nothing, and a debug notice says the plugin is needed. Pass values as params
yourself, `t('Welcome back, {first_name}', 'Account', { first_name: user.firstName })`,
and the phrase is the same one the plugin produces.

## Moving a phrase to another category

A category is part of a phrase's identity, so a `t()` call moved into a better
category registers as new content. Name the category it was registered under
before, and Langsys copies its translations to the new one instead of
translating it again:

```tsx
import { inCategory, useT } from 'langsys-js-react-native';

const t = useT();
t('Buy now', inCategory('Checkout', { previousCategory: 'Header' }));
t('Hi {name}', inCategory('Account', { previousCategory: '' }), { name }); // '' = it had no category
```

Until the catalog has a translation under the new category, the previous
category's translation renders, so the first release after the move shows no
flash of source text. Move every use of the text at once: one item stands for
every call registering it in a category.

## Storage: make the catalog survive cold starts

React Native has no `localStorage`, so by default the catalog cache is in memory
and a cold start refetches it. Inject any synchronous key-value storage at
startup — [MMKV](https://github.com/mrousavy/react-native-mmkv) is the natural
fit:

```ts
import { MMKV } from 'react-native-mmkv';
import { setPersistStorage } from 'langsys-js-react-native';

const storage = new MMKV({ id: 'langsys' });
setPersistStorage({
    getItem: (key) => storage.getString(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
});
// then LangsysApp.init(...) as usual
```

Call it before (or after — it re-hydrates) `init`; the last-loaded catalog then
paints instantly on the next launch while the fresh one fetches.

## A catalog shipped with the app

`LangsysApp.loadSnapshot(snapshot, locale)` puts a catalog snapshot bundled with
the app in place synchronously, so the first render is translated before
`init()` runs or anything is fetched. A snapshot that fails its checksum is
refused with `SnapshotError`. Once `init()` fetches the live catalog, it
replaces the snapshot.

## Write capability, grants and seeding

Whether a session may register content is decided by the server, per session —
the same key can be write-enabled from one network and read-only from another.
Read it with `useWriteEnabled()`: `undefined` until authorization lands, then
`false` or `true`. Render for all three, and don't default `undefined` to
`false`.

```tsx
import { useWriteEnabled } from 'langsys-js-react-native';

const writeEnabled = useWriteEnabled();
```

The raw `writeEnabled` and `autoDiscovery` signals are re-exported unchanged for
use outside components. `LangsysApp` is the base SDK's singleton itself, so
every core method is on it, including:

- `setWriteGrant(grant)` (also exported standalone) — supply a short-lived write
  grant after `init()`, e.g. once the user logs in. Pass a provider function so
  the token is fetched fresh per request.
- `seedCatalog(catalog, locale)` — put a catalog in place synchronously, with no
  network.

## Migrating from a key file

An app moving off key-based i18n passes its source-language file to `init`, and
its existing keys keep working while the code moves to phrases:

```ts
import en from './locales/en.json';

LangsysApp.init({
    projectid,
    key,
    UserLocaleStore: store,
    legacyKeys: [{ name: 'locales/en.json', format: 'i18next', data: en }],
});

t('checkout.submit'); // the translation of the file's "Place order", registered under "checkout"
t('Welcome back!'); // not a key: source text, as always
```

On a hit, the key's value is the phrase, and the key itself never reaches
Langsys. The key's first segment is the category unless the call passes one. A
value's placeholders are read in the file's own spelling and become Langsys
placeholders, and a plural entry becomes the plural forms Langsys holds for the
phrase, with `count` as its param. The formats read are `i18next`, `vue-i18n` and
`plain`; any other makes `init` throw `LegacyFormatError`. Leave `legacyKeys`
unset once the migration is done.

## Server messages

Validation errors and other messages your API returns can be translated like any
other phrase. Your server attaches translatable entries beside its framework's
own error body; find them with `resolveServerMessages`, naming the key they sit
under, then render each with `useServerMessage`. It shows the translation of the
entry's template when the catalog has one, the entry's own `message` otherwise,
and re-renders when the catalog or locale changes.

```tsx
import { Text } from 'react-native';
import { resolveServerMessages, useServerMessage, type ServerMessage } from 'langsys-js-react-native';

function FieldError({ entry }: { entry: ServerMessage }) {
    return <Text>{useServerMessage(entry)}</Text>;
}

const body = await response.json();
const entries = resolveServerMessages(body, { key: 'langsys_errors' });
```

`key` is the dotted path your server attaches the entries under (`langsys_errors`
is the Laravel package's default). When they arrive some other way, pass a
`resolver` that maps the body to entries instead; when your server names the
entries' pieces differently, pass `pieces`. The body itself is never changed.

Entries are looked up under the `Errors` category unless you set
`messagesCategory` in `init`, the same category your server uses. When the server
moves its templates to a new category, set the old one as
`messagesPreviousCategory` too: a template with no translation under the new
category then renders the old category's translation before falling back to
`message`.

## Your own API, in the user's language

```ts
import { localeHeaders } from 'langsys-js-react-native';

await fetch(`${API}/orders`, { headers: { ...localeHeaders() } }); // { 'Accept-Language': 'es-es' }
```

`localeHeaders()` names the locale the user chose, so an API that answers in the
negotiated language answers in theirs.

## Country, currency and locale lists

```ts
const countries = await LangsysApp.getCountries(); // [{ code, label, eu }, ...]
const dialCodes = await LangsysApp.getDialCodes(); // [{ country_code, dial_code, name }, ...]
const currencies = await LangsysApp.getCurrencies(); // [{ code, name, symbol, ... }, ...]
const locales = await LangsysApp.getLocales(); // { LanguageName: [{ code, name }] }
```

Each list is named in the current locale, or in the display locale you pass. A
list is read once per display locale and held for the app's lifetime; later
calls answer the held list with no request. No call throws: a failed read
answers an empty list and logs why.

## Running without credentials

`init()` without a project id or an API key does not throw: it resolves
`{ status: false, errors }` and leaves the client unconfigured, so a preview
build or a test run without secrets still renders. `t()` shows the source text
with its params filled and makes no request. `LangsysApp.isConfigured()` reports
the state.

To fail loudly in production instead, pass `requireCredentials: true` to
`init()`. The app still boots; the first `t()` call while the client is
unconfigured throws `LangsysConfigurationError`, which a component's error
boundary catches.

## Configuration: pointing at another API

The SDK talks to `https://api.langsys.dev/api` by default. To run against a local
instance, a staging host or a test double, pass `apiUrl` to `init`:

```ts
LangsysApp.init({
    projectid: '...',
    key: '...',
    UserLocaleStore: store,
    apiUrl: 'http://10.0.2.2:8000/api', // the host machine, from an Android emulator
});
```

Prefer `apiUrl` over `LangsysAppAPI.setBaseUrl()`. `setBaseUrl` must run
**before** `init()`: called after it, the SDK has already authorized against the
default host and stays inert for the life of the app, with nothing thrown.
`apiUrl` is applied inside `init()` before authorization, so the ordering cannot
be got wrong. Check what `init()` returns — a failed authorization is reported
there and nowhere else.

## Known limitations

- **The departure send is dispatched, not guaranteed.** React Native's `fetch`
  has no `keepalive`, so whether that last request completes depends on how
  long the OS lets the app run after leaving the foreground.
- **No discovery reporting.** On the web, a read-only session reports the page's
  URL so Langsys can visit it and register what it finds. An app has no URL, so a
  read-only key on React Native registers nothing and reports nothing. Use a
  write-enabled session (or a write grant) to register content from the app.

## Not in this package

- **`<Translate>` and `<Phrase>`** walk a rendered HTML tree, which React Native
  does not have. Coverage on React Native is explicit: what you pass to `t()`
  translates.
- **`<DontTranslate>`** ships as an API-parity `<Text>` pass-through.

## Learn more

- The Langsys Learning Center — [docs.langsys.dev/learn](https://docs.langsys.dev/learn)
- Base SDK: [`langsys-js-typescript`](https://github.com/langsys/langsys-js-typescript)
- API docs: [docs.langsys.dev](https://docs.langsys.dev)
