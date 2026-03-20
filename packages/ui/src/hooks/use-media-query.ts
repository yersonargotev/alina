import { useMediaQuery as useBaseMediaQuery } from "@base-ui/react/unstable-use-media-query";

/**
 * Hook that returns whether a CSS media query matches.
 * Wraps base-ui's useMediaQuery with client-only defaults.
 *
 * @param query - CSS media query string (e.g., "(min-width: 768px)")
 * @returns Whether the media query matches
 */
export function useMediaQuery(query: string): boolean {
  return useBaseMediaQuery(query, { noSsr: true });
}
