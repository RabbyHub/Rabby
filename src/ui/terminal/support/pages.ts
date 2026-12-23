import { matchPath } from 'react-router';
import { MORE_PAGES, PRIMARY_NAV } from '../routes';
import type { TerminalPage } from '../routes';
import type { SpotId } from './spot';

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

/** What a spot is called, and whether it opens over the whole window. */
const SPOTS: Record<SpotId, { labelKey: string; modal?: boolean }> = {
  'assets#pending': {
    labelKey: 'page.terminal.assets.pendingModalTitle',
    modal: true,
  },
  'assets#receive': { labelKey: 'page.terminal.assets.receive', modal: true },
  'more/gas-account#withdraw': { labelKey: 'page.terminal.gas.withdraw' },
};

const isSpot = (id: string): id is SpotId =>
  Object.prototype.hasOwnProperty.call(SPOTS, id);

/**
 * Where an answer leads: a page, or a spot inside one, named `page#spot`.
 * Like the pages, the spots are a list of this file, and a name that is not
 * on it leads nowhere.
 */
export const linkedPlace = (
  id: string
):
  | {
      id: string;
      path: string;
      labelKey: string;
      spot?: SpotId;
      modal?: boolean;
    }
  | undefined => {
  const page = linkedPage(id.split('#')[0]);
  if (!page) return undefined;
  if (!id.includes('#')) {
    return { id, path: page.path, labelKey: page.labelKey };
  }
  return isSpot(id)
    ? { id, path: page.path, spot: id, ...SPOTS[id] }
    : undefined;
};
