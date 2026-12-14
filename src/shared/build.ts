// Which version of the app this is (the commit it was built from), shown on
// the screens and in connection logs so a test can be matched to the code.

declare const __BUILD__: string;

export const BUILD: string = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
