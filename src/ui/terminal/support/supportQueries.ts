import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type {
  ClientFeedbackMessage,
  GetClientFeedbackMessagesResponse,
} from '@rabby-wallet/rabby-api/dist/types';
import { createQueryKey } from '@/ui/query';
import { wallet } from '@/ui/wallet';
import {
  getSupportDeviceIdForSending,
  saveSupportDeviceId,
} from './supportSession';

// The conversation with the team, on Rabby's client-feedback service, which
// the mobile app also uses. Only this file calls the service.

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

/** Whether the team has replied since the conversation was last read. */
export const supportUnreadQueryOptions = (deviceId: string | null) =>
  queryOptions({
    queryKey: supportQueryKey('unread', deviceId),
    queryFn: () =>
      wallet.openapi.getClientFeedbackUnread({
        device_id: requireDeviceId(deviceId),
      }),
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
      wallet.openapi.getClientFeedbackMessages({
        device_id: requireDeviceId(deviceId),
        start: pageParam,
        limit: PAGE_SIZE,
      }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, page) => n + page.messages.length, 0);
      return last.messages.length > 0 && loaded < last.total_count
        ? loaded
        : undefined;
    },
    enabled: Boolean(deviceId),
  });

/** Every loaded message once, the oldest first. */
export const collectSupportMessages = (
  pages: GetClientFeedbackMessagesResponse[]
) => {
  const byId = new Map<string, ClientFeedbackMessage>();
  for (const page of pages) {
    for (const message of page.messages) byId.set(message.id, message);
  }
  return [...byId.values()].sort((a, b) => a.create_at - b.create_at);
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
  const { message } = await wallet.openapi.postClientFeedbackMessage({
    device_id: deviceId,
    content,
    extra: { page },
  });
  saveSupportDeviceId(deviceId);
  return { deviceId, message };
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
  queryClient.setQueryData(
    supportUnreadQueryOptions(deviceId).queryKey,
    (unread) => unread && { ...unread, unread_count: 0 }
  );

/** Drops the conversation from memory. */
export const clearSupportQueries = (queryClient: QueryClient) =>
  queryClient.removeQueries({ queryKey: ['rabby', RESOURCE] });
