import clsx, { ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// tailwind-merge only knows Tailwind's default scales. Rabby's numeric font
// sizes (`text-12`) would otherwise be read as colors and dropped next to
// `text-r-*`, so every custom key in the `@theme` block of
// src/ui/style/tailwind.css, and in the terminal's
// src/ui/terminal/style/tailwind-theme.css, must be listed here.
const twMerge = extendTailwindMerge({
  // The default (500) is smaller than Rabby's set of class strings, so the
  // cache would keep evicting and every call would re-parse.
  cacheSize: 20000,
  extend: {
    theme: {
      radius: ['term-page', 'term-card', 'term-element'],
      shadow: ['term-pop'],
    },
    classGroups: {
      'font-size': [
        {
          text: [
            '12',
            '13',
            '14',
            '15',
            '18',
            '20',
            '24',
            '28',
            'term-tag-label',
            'term-caption-1',
            'term-caption-2',
            'term-body-14',
            'term-body-16',
            'term-subtitle-17',
            'term-subtitle-18',
            'term-title-20',
            'term-title-22',
            'term-title-24',
            'term-data-28',
            'term-data-36',
          ],
        },
      ],
    },
  },
  override: {
    // By default a font size drops any earlier `leading-*`. In Tailwind v4 a
    // font size only sets a fallback (`line-height: var(--tw-leading, 14px)`),
    // so `leading-*` wins in either order and must be kept. A size with a
    // line-height modifier (`text-12/[20px]`) still replaces it.
    conflictingClassGroups: { 'font-size': [] },
  },
});

/**
 * Join class names and resolve Tailwind conflicts; later classes win.
 * Use it whenever a component lets callers override its own classes.
 */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
