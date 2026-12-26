/**
 * The Vialo brand, drawn from job-platform-docs/brand: a transit line from a start station to an amber
 * destination, plus the outlined wordmark. Strokes and letters follow `color`; the destination stays amber.
 * Decorative: the surrounding link carries the accessible name.
 */
const WORDMARK =
  "M88.55 49 78.95 22.5H87.45L93.1 39.5L98.55 22.5H107.05L97.4 49ZM114.4 19.35Q112.25 19.35 110.85 17.95Q109.45 16.55 109.45 14.65Q109.45 12.65 110.85 11.25Q112.25 9.85 114.4 9.85Q116.55 9.85 117.95 11.25Q119.35 12.65 119.35 14.65Q119.35 16.55 117.95 17.95Q116.55 19.35 114.4 19.35ZM110.1 49V22.5H118.65V49ZM134.7 22Q137.3 22 138.93 22.85Q140.55 23.7 141.38 24.57Q142.2 25.45 142.3 25.65H142.7V22.5H151.25V49H142.7V45.85H142.3Q142.2 46.05 141.38 46.95Q140.55 47.85 138.93 48.67Q137.3 49.5 134.7 49.5Q131.8 49.5 129.65 48.33Q127.5 47.15 126.05 45.17Q124.6 43.2 123.9 40.75Q123.2 38.3 123.2 35.75Q123.2 33.2 123.9 30.75Q124.6 28.3 126.05 26.32Q127.5 24.35 129.65 23.17Q131.8 22 134.7 22ZM137.4 28.85Q135.55 28.85 134.3 29.88Q133.05 30.9 132.45 32.47Q131.85 34.05 131.85 35.75Q131.85 37.45 132.45 39.03Q133.05 40.6 134.3 41.62Q135.55 42.65 137.4 42.65Q139.25 42.65 140.47 41.62Q141.7 40.6 142.32 39.03Q142.95 37.45 142.95 35.75Q142.95 34.05 142.32 32.47Q141.7 30.9 140.47 29.88Q139.25 28.85 137.4 28.85ZM155.9 49V11H164.45V49ZM182.95 49.5Q178.45 49.5 175.3 47.6Q172.15 45.7 170.47 42.55Q168.8 39.4 168.8 35.75Q168.8 32.1 170.47 28.95Q172.15 25.8 175.3 23.9Q178.45 22 182.95 22Q187.5 22 190.65 23.9Q193.8 25.8 195.47 28.95Q197.15 32.1 197.15 35.75Q197.15 39.4 195.47 42.55Q193.8 45.7 190.65 47.6Q187.5 49.5 182.95 49.5ZM182.95 42.6Q185.6 42.6 187.07 40.58Q188.55 38.55 188.55 35.75Q188.55 32.95 187.07 30.93Q185.6 28.9 182.95 28.9Q180.35 28.9 178.85 30.93Q177.35 32.95 177.35 35.75Q177.35 38.55 178.85 40.58Q180.35 42.6 182.95 42.6Z";

function Mark() {
  return (
    <>
      <path
        d="M17 42.5V37L27 27H37L47 17"
        fill="none"
        stroke="currentColor"
        strokeWidth="7.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="17" cy="49" r="5" fill="none" stroke="currentColor" strokeWidth="4" />
      <circle cx="47" cy="17" r="8" fill="#f5b400" />
    </>
  );
}

/** Mark and wordmark. */
export function BrandLogo({ height = 30 }: { height?: number }) {
  return (
    <svg
      className="jp-brand"
      viewBox="10 6 188 52"
      height={height}
      width={(height * 188) / 52}
      aria-hidden="true"
      focusable="false"
    >
      <Mark />
      <path d={WORDMARK} fill="currentColor" />
    </svg>
  );
}

/** The mark alone, for spaces too small for the name. */
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg viewBox="6 6 52 52" width={size} height={size} aria-hidden="true" focusable="false">
      <Mark />
    </svg>
  );
}
