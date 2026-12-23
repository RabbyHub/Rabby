import type { ClientFeedbackMessage } from '@rabby-wallet/rabby-api/dist/types';
import { wallet } from '@/ui/wallet';
import type { SupportMessage, SupportTransport } from './supportTransport';

const toMessage = (message: ClientFeedbackMessage): SupportMessage => ({
  id: message.id,
  sender: message.sender === 'user' ? 'user' : 'team',
  content: message.content || '',
  createdAt: message.create_at,
  hasAttachment: Boolean(
    message.image_url_list?.length || message.video_url_list?.length
  ),
});

/**
 * Rabby's client-feedback service, which the mobile app also uses. Not in
 * use yet (see supportTransport.ts), and not tried against the service: that
 * the first page holds the newest messages follows the mobile app's use.
 *
 * It does not say it `sendsImages`, so no picture can be pasted with it. The
 * service has an upload (`uploadClientFeedback`) and takes `image_url_list`
 * with a message: both are to be wired and tried before it says so.
 */
export const clientFeedbackTransport: SupportTransport = {
  async getMessages({ deviceId, start, limit }) {
    const {
      messages,
      total_count,
    } = await wallet.openapi.getClientFeedbackMessages({
      device_id: deviceId,
      start,
      limit,
    });
    return { messages: messages.map(toMessage), total: total_count };
  },

  async getUnreadCount(deviceId) {
    const { unread_count } = await wallet.openapi.getClientFeedbackUnread({
      device_id: deviceId,
    });
    return unread_count;
  },

  async sendMessage({ deviceId, content, page }) {
    const { message } = await wallet.openapi.postClientFeedbackMessage({
      device_id: deviceId,
      content,
      extra: { page },
    });
    return toMessage(message);
  },
};
