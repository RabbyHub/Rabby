import { matchPath } from 'react-router';
import { MORE_PAGES, PRIMARY_NAV } from '../routes';
import type { TerminalPage } from '../routes';

const PAGES: TerminalPage[] = [
  ...PRIMARY_NAV.flatMap((section) => section.tabs?.pages ?? [section]),
  ...MORE_PAGES,
];

/** A page's name in the conversation: its path, such as `trade/swap`. */
export const pageIdOf = (page: TerminalPage) => page.path.slice(1);

/** The page behind the conversation. What follows its path is left out. */
export const pageAt = (pathname: string) =>
  PAGES.find((page) => matchPath({ path: page.path, end: false }, pathname));

/**
 * The page an answer leads to. An answer names it by its id, which only finds
 * pages of this list that are built: no answer can lead anywhere else.
 */
export const linkedPage = (id: string) =>
  PAGES.find((page) => page.component && pageIdOf(page) === id);
