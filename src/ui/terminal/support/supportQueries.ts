import { queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { createQueryKey } from '@/ui/query';
import { syncSupportDesk } from './supportDelivery';
import { supportDesk } from './supportTransport';

// What the conversation reads from services. Its sessions are no part of
// this: they live on this page (see ./supportSessions).

const RESOURCE = 'terminalSupport';

/**
 * What the wallet itself knows of an address's transactions and signatures
 * (see ./records/useRecords). It is kept with the conversation, and leaves
 * memory with it.
 */
export const supportRecordsQueryKey = (address: string) =>
  createQueryKey(RESOURCE, { address }, { kind: 'records' });

/**
 * What the service knows of an address's recent transactions, for the list
 * a record is picked from. Kept and dropped with the conversation too.
 */
export const supportHistoryQueryKey = (address: string) =>
  createQueryKey(RESOURCE, { address }, { kind: 'history' });

/**
 * What the team said in a session it took over. Reading it puts it in the
 * session, so every reader of the session has it: what is cached here is
 * only how far it was read.
 */
export const supportDeskQueryOptions = (sessionId: string) =>
  queryOptions({
    queryKey: createQueryKey(RESOURCE, {}, { kind: 'desk', sessionId }),
    queryFn: () => syncSupportDesk(sessionId),
  });

/**
 * Reads from the desk as soon as it tells of a change. Does nothing for a
 * service that can only be polled.
 */
export const subscribeSupportUpdates = (queryClient: QueryClient) =>
  supportDesk.subscribe?.(() => {
    void queryClient.invalidateQueries({
      queryKey: ['rabby', RESOURCE, {}, { kind: 'desk' }],
    });
  });

/** Drops the conversation from memory. */
export const clearSupportQueries = (queryClient: QueryClient) =>
  queryClient.removeQueries({ queryKey: ['rabby', RESOURCE] });
