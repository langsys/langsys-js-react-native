/**
 * Test-only: components as a React Native app writes them, with values interpolated into `t()`
 * text. `vitest.config.mts` runs the placeholder transform (`src/transform/babel.ts`) on this file,
 * as Metro runs it from an app's Babel config. `transform-app.untransformed.ts` is the same source,
 * left as written.
 */
import { createElement, type ReactElement } from 'react';
import { Text } from 'react-native';
import { useT } from 'langsys-js-react-native';

export interface User {
    firstName: string;
}

export function Greeting({ user }: { user: User }): ReactElement {
    const t = useT();
    return createElement(Text, null, t(`Welcome back, ${user.firstName}`, 'Account'));
}

export function Cart({ items }: { items: string[] }): ReactElement {
    const t = useT();
    return createElement(Text, null, t('You have ' + items.length + ' items in your cart', 'Cart'));
}
