import { clientFeedbackTransport } from '@/ui/terminal/support/clientFeedbackTransport';
import { layoutDock } from '@/ui/terminal/support/dockPlace';
import { mockSupportTransport } from '@/ui/terminal/support/mockSupportTransport';
import { looksLikeSecret } from '@/ui/terminal/support/secret';
import { sendSupportMessage } from '@/ui/terminal/support/supportQueries';
import { readSupportDeviceId } from '@/ui/terminal/support/supportSession';
import { supportTransport } from '@/ui/terminal/support/supportTransport';
import { wallet } from '@/ui/wallet';

jest.mock('@/ui/wallet', () => ({
  wallet: { openapi: { postClientFeedbackMessage: jest.fn() } },
}));
jest.mock('@/ui/terminal/support/supportTransport', () => ({
  supportTransport: { sendMessage: jest.fn() },
}));

const post = wallet.openapi.postClientFeedbackMessage as jest.Mock;
const send = supportTransport.sendMessage as jest.Mock;

test('a seed phrase or a bare private key is refused, a transaction hash is not', () => {
  const phrase =
    'legal winner thank year wave sausage worth useful legal winner thank yellow';
  const numbered = phrase
    .split(' ')
    .map((word, index) => `${index + 1}. ${word}`)
    .join('\n');
  const hex = 'a1'.repeat(32);

  expect(looksLikeSecret(phrase)).toBe(true);
  expect(looksLikeSecret(numbered)).toBe(true);
  expect(looksLikeSecret(`my key is ${hex}`)).toBe(true);
  expect(looksLikeSecret(`the transaction 0x${hex} is stuck`)).toBe(false);
  expect(
    looksLikeSecret('The swap failed after I approved the token. What now?')
  ).toBe(false);
});

test('the dock stays inside the window and opens away from the nearest corner', () => {
  const viewport = { width: 1440, height: 900 };

  expect(layoutDock({ place: { right: 44, bottom: 44 }, viewport })).toEqual({
    x: 44,
    y: 44,
    atLeft: false,
    atTop: false,
  });
  // Left at the top left: tied to those two edges instead.
  expect(
    layoutDock({ place: { right: 1380, bottom: 840 }, viewport })
  ).toEqual({ x: 20, y: 20, atLeft: true, atTop: true });
  // A place outside the window, which was larger, comes back to its edge.
  expect(
    layoutDock({ place: { right: -200, bottom: 5000 }, viewport })
  ).toEqual({ x: 8, y: 8, atLeft: false, atTop: true });
  // The conversation is moved in as far as it needs to fit.
  expect(
    layoutDock({
      place: { right: 44, bottom: 44 },
      viewport: { width: 420, height: 500 },
      open: { width: 372, height: 452 },
    })
  ).toMatchObject({ x: 40, y: 40 });
});

test('a conversation id exists only once a first message was accepted', async () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  // jsdom lacks crypto.randomUUID; extension pages have it.
  Object.assign(crypto, { randomUUID: () => id });

  send.mockRejectedValueOnce(new Error('offline'));
  await expect(
    sendSupportMessage({ content: 'hello', page: 'assets' })
  ).rejects.toThrow('offline');
  expect(readSupportDeviceId()).toBeNull();

  send.mockResolvedValueOnce({ id: 'm1' });
  await sendSupportMessage({ content: 'hello', page: 'assets' });
  expect(send).toHaveBeenLastCalledWith({
    deviceId: id,
    content: 'hello',
    page: 'assets',
  });
  expect(readSupportDeviceId()).toBe(id);
});

test('the real service is sent the text and the page, nothing else', async () => {
  post.mockResolvedValueOnce({
    message: { id: 'm1', sender: 'user', content: 'hello', create_at: 1 },
  });
  await expect(
    clientFeedbackTransport.sendMessage({
      deviceId: 'device',
      content: 'hello',
      page: 'assets',
    })
  ).resolves.toMatchObject({ id: 'm1', sender: 'user', hasAttachment: false });
  expect(post).toHaveBeenCalledWith({
    device_id: 'device',
    content: 'hello',
    extra: { page: 'assets' },
  });
});

test('the stand-in asks to attach after the first message and keeps the answer', async () => {
  const deviceId = 'device';
  const load = () =>
    mockSupportTransport.getMessages({ deviceId, start: 0, limit: 10 });
  jest.useFakeTimers();
  try {
    await mockSupportTransport.sendMessage({
      deviceId,
      content: 'hello',
      page: 'trade',
    });
    jest.runAllTimers();
    expect(await mockSupportTransport.getUnreadCount(deviceId)).toBe(1);
    const [asked] = (await load()).messages;
    expect(asked.ask).toEqual({
      label: 'The sending address and its latest trade record',
    });
    // Loading the conversation reads it.
    expect(await mockSupportTransport.getUnreadCount(deviceId)).toBe(0);

    await mockSupportTransport.answerAsk!({
      deviceId,
      messageId: asked.id,
      allow: false,
    });
    jest.runAllTimers();
    const { messages } = await load();
    expect(messages.map(({ sender }) => sender)).toEqual([
      'team',
      'team',
      'user',
    ]);
    expect(messages[1].ask?.answer).toBe('declined');
  } finally {
    jest.useRealTimers();
  }
});
