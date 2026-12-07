/**
 * Application mode for the web client.
 *
 * `NEXT_PUBLIC_APP_MODE` mirrors the API's `APP_MODE` flag and is inlined at
 * build time. `presentation` is a temporary, clearly-labelled demo mode: the UI
 * shows a persistent banner, offers synthetic demo personas, disables real
 * document uploads and labels payments as demonstrations. A missing value
 * resolves to `standard` — demo behaviour is never enabled implicitly, and the
 * API refuses to run Presentation Mode in production.
 */
export const APP_MODE: string = process.env.NEXT_PUBLIC_APP_MODE ?? "standard";

export const isPresentationMode = APP_MODE === "presentation";
