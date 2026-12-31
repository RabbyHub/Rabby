import type { ClientFeedbackMessage } from '@rabby-wallet/rabby-api/dist/types';
import { wallet } from '@/ui/wallet';
import type { SupportDesk, SupportMessage } from './supportTransport';

/** The service gives the newest messages first, this many at a time. */
const READ_LIMIT = 30;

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
 * Rabby's client-feedback service, which the mobile app also uses, as the
 * desk. Not in use yet (see supportTransport.ts), and not tried against the
 * service. Still to be agreed with it:
 *
 * - A session is given to the service as a device of its own, so that the
 *   service's one conversation per device is one session, and its `closed`
 *   is the team ending it.
 * - Taking a session over, the service gets the question the agent had no
 *   answer to as its first message, and what was said before in `extra`.
 * - It has no way for the user to end a session, so there is no `end`: the
 *   page stops reading the session, and the team is not told.
 * - It does not say it `sendsImages`, so no picture can be pasted with it.
 *   The service has an upload (`uploadClientFeedback`) and takes
 *   `image_url_list` with a message: both are to be wired and tried first.
 */
export const clientFeedbackDesk: SupportDesk = {
  async open({ sessionId, context, page }) {
    const asked = [...context]
      .reverse()
      .find(({ sender }) => sender === 'user');
    await wallet.openapi.postClientFeedbackMessage({
      device_id: sessionId,
      content: asked?.content ?? '',
      extra: { page, context },
    });
  },

  async send({ sessionId, message: { content, page } }) {
    await wallet.openapi.postClientFeedbackMessage({
      device_id: sessionId,
      content,
      extra: { page },
    });
  },

  async read({ sessionId, after }) {
    const {
      conversation,
      messages,
    } = await wallet.openapi.getClientFeedbackMessages({
      device_id: sessionId,
      start: 0,
      limit: READ_LIMIT,
    });
    const said = messages.filter(({ sender }) => sender !== 'user');
    const known = said.findIndex(({ id }) => id === after);
    return {
      messages: (known < 0 ? said : said.slice(0, known))
        .map(toMessage)
        .reverse(),
      ended: conversation?.status === 'closed',
    };
  },
};
