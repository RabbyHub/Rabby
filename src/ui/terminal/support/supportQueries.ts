import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { createQueryKey } from '@/ui/query';
import {
  getSupportDeviceIdForSending,
  saveSupportDeviceId,
} from './supportSession';
import { supportTransport } from './supportTransport';
import type { SupportMessage, SupportMessagesPage } from './supportTransport';

// The conversation with the team, as the UI reads and writes it. The service
// behind it is chosen in supportTransport.ts.

const RESOURCE = 'terminalSupport';
const PAGE_SIZE = 30;

const supportQueryKey = (
  kind: 'messages' | 'unread',
  deviceId: string | null
) => createQueryKey(RESOURCE, {}, { kind, deviceId });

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

/**
 * Sends one message. Besides its text it carries the page it was sent from
 * and nothing else. The first accepted message starts the conversation.
 */
export const sendSupportMessage = async ({
  content,
  page,
}: {
  content: string;
  page: string;
}) => {
  const deviceId = getSupportDeviceIdForSending();
  const message = await supportTransport.sendMessage({
    deviceId,
    content,
    page,
  });
  saveSupportDeviceId(deviceId);
  return { deviceId, message };
};

/** Whether the service can ask the user to attach something. */
export const supportCanAsk = Boolean(supportTransport.answerAsk);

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

/** The note of a stand-in for the real service, if one is in use. */
export const supportNotice = (language: string) =>
  supportTransport.notice?.(language);

/** Drops the conversation from memory. */
export const clearSupportQueries = (queryClient: QueryClient) =>
  queryClient.removeQueries({ queryKey: ['rabby', RESOURCE] });
