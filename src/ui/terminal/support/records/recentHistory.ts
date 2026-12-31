import type { HistoryOpenapi } from '@/db/services/historyDbService';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { isHiddenByScamFilter, transformToHistory } from '@/utils/history';

const PAGE_SIZE = 20;
const MAX_PAGES = 5;

/**
 * The address's transactions since a time, in milliseconds, newest first.
 *
 * Asked of the service, not of the stored history: only some pages fill that,
 * and never for a watch-only address, so it cannot tell that there are none.
 * Nothing is stored here either, or the pages that do would miss the news.
 */
export const fetchRecentHistory = async (
  openapi: Pick<HistoryOpenapi, 'listTxHistory'>,
  address: string,
  since: number
): Promise<TxHistoryItemRow[]> => {
  const rows: TxHistoryItemRow[] = [];
  let start = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await openapi.listTxHistory({
      id: address,
      start_time: start,
      page_count: PAGE_SIZE,
    });
    rows.push(...transformToHistory({ data, address }));
    const list = data.history_list;
    const oldest = list[list.length - 1]?.time_at;
    if (
      list.length < PAGE_SIZE ||
      oldest * 1000 < since ||
      // A full page within one second would be asked for again forever.
      oldest === start
    ) {
      break;
    }
    start = oldest;
  }
  const own = new Set([address.toLowerCase()]);
  return rows.filter(
    (row) => row.time_at * 1000 >= since && !isHiddenByScamFilter(row, own)
  );
};
