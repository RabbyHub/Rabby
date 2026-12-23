import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { createQueryKey } from '@/ui/query';
import {
  getSupportDeviceIdForSending,
  saveSupportDeviceId,
} from './supportSession';
import { supportTransport } from './supportTransport';
import type {
  SupportMessage,
  SupportMessagesPage,
  SupportTransport,
} from './supportTransport';

// The conversation with the team, as the UI reads and writes it. The service
// behind it is chosen in supportTransport.ts.

const RESOURCE = 'terminalSupport';
const PAGE_SIZE = 30;

const supportQueryKey = (
  kind: 'messages' | 'unread',
  deviceId: string | null
) => createQueryKey(RESOURCE, {}, { kind, deviceId });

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

const requireDeviceId = (deviceId: string | null) => {
  if (!deviceId) throw new Error('The conversation has not started');
  return deviceId;
};

/** How many replies came since the conversation was last read. */
export const supportUnreadQueryOptions = (deviceId: string | null) =>
  queryOptions({
    queryKey: supportQueryKey('unread', deviceId),
    queryFn: () => supportTransport.getUnreadCount(requireDeviceId(deviceId)),
    enabled: Boolean(deviceId),
  });

/**
 * The messages, a page at a time. The service counts from the newest
 * message, so the first page is the latest and each further page is older.
 */
export const supportMessagesQueryOptions = (deviceId: string | null) =>
  infiniteQueryOptions({
    queryKey: supportQueryKey('messages', deviceId),
    queryFn: ({ pageParam }) =>
      supportTransport.getMessages({
        deviceId: requireDeviceId(deviceId),
        start: pageParam,
        limit: PAGE_SIZE,
      }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, page) => n + page.messages.length, 0);
      return last.messages.length > 0 && loaded < last.total
        ? loaded
        : undefined;
    },
    enabled: Boolean(deviceId),
  });

/** Every loaded message once, the oldest first. */
export const collectSupportMessages = (pages: SupportMessagesPage[]) => {
  const byId = new Map<string, SupportMessage>();
  for (const page of pages) {
    for (const message of page.messages) byId.set(message.id, message);
  }
  return [...byId.values()].sort((a, b) => a.createdAt - b.createdAt);
};

export type OutgoingMessage = Omit<
  Parameters<SupportTransport['sendMessage']>[0],
  'deviceId'
>;

/**
 * Sends one message. Besides its text it carries the page it was sent from
 * and the record the user attached. The first accepted message starts the
 * conversation.
 */
export const sendSupportMessage = async (outgoing: OutgoingMessage) => {
  const deviceId = getSupportDeviceIdForSending();
  const message = await supportTransport.sendMessage({ deviceId, ...outgoing });
  saveSupportDeviceId(deviceId);
  return { deviceId, message };
};

/** Whether the service can ask the user to attach something. */
export const supportCanAsk = Boolean(supportTransport.answerAsk);

/** Whether a picture can go with a message. */
export const supportSendsImages = Boolean(supportTransport.sendsImages);

/**
 * Answers what a message asks to attach. The answer holds for that one
 * message: nothing is attached later on the strength of it.
 */
export const answerSupportAsk = async (params: {
  deviceId: string;
  messageId: string;
  allow: boolean;
}) => {
  await supportTransport.answerAsk?.(params);
  return params;
};

export const invalidateSupportMessages = (
  queryClient: QueryClient,
  deviceId: string
) =>
  queryClient.invalidateQueries({
    queryKey: supportQueryKey('messages', deviceId),
  });

/** Opening the conversation reads it, without waiting for the next poll. */
export const markSupportRead = (queryClient: QueryClient, deviceId: string) =>
  queryClient.setQueryData(supportUnreadQueryOptions(deviceId).queryKey, 0);

/**
 * Refreshes the conversation as soon as the service tells of a change. Does
 * nothing for a service that can only be polled.
 */
export const subscribeSupportUpdates = (queryClient: QueryClient) =>
  supportTransport.subscribe?.(() => {
    void queryClient.invalidateQueries({ queryKey: ['rabby', RESOURCE] });
  });

/** Drops the conversation from memory. */
export const clearSupportQueries = (queryClient: QueryClient) =>
  queryClient.removeQueries({ queryKey: ['rabby', RESOURCE] });
