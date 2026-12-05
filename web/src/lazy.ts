import { lazy, type ComponentType } from "react";

/**
 * Loads a page module only when one of its screens is first opened, so phones on site download the
 * start screen first and the rest on demand. `const page = lazyFrom(() => import("./pages/X"))`,
 * then `const Screen = page("Screen")`.
 */
export function lazyFrom<M extends Record<string, unknown>>(load: () => Promise<M>) {
  return <K extends keyof M & string>(key: K) => lazy(() => load().then((m) => ({ default: m[key] as ComponentType<any> }))) as unknown as M[K];
}
