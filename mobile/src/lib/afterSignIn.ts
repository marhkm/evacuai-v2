/** Where to go once the user has signed in (a QR sticker opened while signed out). Memory only: it dies with the app. */
let target: string | null = null;
export const rememberAfterSignIn = (href: string) => { target = href; };
export const takeAfterSignIn = (): string | null => { const t = target; target = null; return t; };
