import { mockSupportTransport } from '@/ui/terminal/mocks';
import { clientFeedbackTransport } from '@/ui/terminal/support/clientFeedbackTransport';
import {
  DOCK_ENTRY_SIZE,
  fitPlace,
  foldToEntry,
  panelSize,
  placeByEntry,
} from '@/ui/terminal/support/dockPlace';
import {
  MAX_IMAGE_BYTES,
  fitWithin,
  pastedImage,
  shrinkToFit,
} from '@/ui/terminal/support/image';
import { linkedPage, linkedPlace } from '@/ui/terminal/support/pages';
import { matchQuestions } from '@/ui/terminal/support/questionMatch';
import {
  followUp,
  offeredQuestions,
  typedQuestions,
} from '@/ui/terminal/support/questions';
import {
  approvalOptions,
  latestOptions,
  transactionOptions,
} from '@/ui/terminal/support/records';
import { fetchRecentHistory } from '@/ui/terminal/support/records/recentHistory';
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
  const panel = { width: 400, height: 540 };

  // A place outside the window, which was larger, comes back to its edge.
  expect(
    fitPlace({ right: -200, bottom: 5000 }, DOCK_ENTRY_SIZE, viewport)
  ).toEqual({ right: 8, bottom: 848 });
  // By the bottom right corner the conversation shares that corner.
  expect(placeByEntry({ right: 44, bottom: 44 }, panel, viewport)).toEqual({
    right: 44,
    bottom: 44,
  });
  // By the top left one it shares the entry's left and top edges.
  expect(placeByEntry({ right: 1376, bottom: 836 }, panel, viewport)).toEqual({
    right: 1440 - 20 - panel.width,
    bottom: 900 - 20 - panel.height,
  });

  // The conversation follows the window's size, between a least and a most,
  // and never fills a small window.
  expect(panelSize({ width: 1366, height: 650 })).toEqual({
    width: 410,
    height: 560,
  });
  expect(panelSize({ width: 2560, height: 1320 })).toEqual({
    width: 480,
    height: 760,
  });
  expect(panelSize({ width: 420, height: 500 })).toEqual({
    width: 372,
    height: 452,
  });

  // Folded into its entry, the conversation is no longer than the entry,
  // and its middle is on the entry's, wherever the two were left.
  const entry = { right: 44, bottom: 44 };
  const place = { right: 300, bottom: 200 };
  const fold = foldToEntry(entry, place, panel);
  const middleAfter = (still: number, length: number) =>
    still + fold.scale * (length / 2 - still);
  expect(fold.scale * panel.height).toBeCloseTo(44);
  expect(middleAfter(fold.x, panel.width)).toBeCloseTo(
    panel.width + place.right - entry.right - 22
  );
  expect(middleAfter(fold.y, panel.height)).toBeCloseTo(
    panel.height + place.bottom - entry.bottom - 22
  );
});

test('questions follow what was clicked, the record, the hints, then the page', () => {
  const record = {
    kind: 'transaction' as const,
    status: 'failed' as const,
    title: 'Swap',
    amounts: [],
  };
  const base = {
    clicked: null,
    hints: [],
    asked: [],
    passed: [],
    pageId: 'trade/swap',
  };

  expect(offeredQuestions(base)).toEqual(['noQuote', 'slippage']);
  expect(
    offeredQuestions({ ...base, record, hints: ['rpcUnavailable'] })
  ).toEqual([
    'txFailed',
    'txFailedGas',
    'rpcUnavailable',
    'noQuote',
    'slippage',
  ]);
  // Not offered twice, unless the user clicks for it again.
  expect(offeredQuestions({ ...base, asked: ['noQuote'] })).toEqual([
    'slippage',
  ]);
  expect(
    offeredQuestions({ ...base, clicked: 'noQuote', asked: ['noQuote'] })
  ).toEqual(['noQuote', 'slippage']);
  // Nor is what was on offer when a message went, taken or not. Only what
  // is new comes up after that: a click, or what a page says next.
  const passed = ['noQuote', 'slippage'] as const;
  expect(offeredQuestions({ ...base, passed: [...passed] })).toEqual([]);
  expect(
    offeredQuestions({
      ...base,
      passed: [...passed],
      clicked: 'slippage',
      hints: ['rpcUnavailable'],
    })
  ).toEqual(['slippage', 'rpcUnavailable']);
});

test('a typed text brings up the questions it is heading for', () => {
  const questions = [
    {
      id: 'slippage',
      text: 'How much slippage should I set?',
      keywords: ['slippage', '滑点'],
    },
    {
      id: 'topUp',
      text: 'How do I top up Gas Account?',
      keywords: ['top up', '充值'],
    },
    { id: 'missing', text: '充值没到账怎么办？', keywords: ['没到账'] },
  ];
  const found = (input: string) =>
    matchQuestions(input, questions).map(({ question, ranges }) => [
      question.id,
      ranges,
    ]);

  // Too short, and the beginning that every question shares.
  expect(found('to')).toEqual([]);
  expect(found('how do i')).toEqual([]);
  // The word being typed stands for the keyword it begins.
  expect(found('how much sli')).toEqual([['slippage', [[0, 12]]]]);
  // A keyword finds a question in whatever language the question is shown.
  expect(found('充值没到')).toEqual([
    ['missing', [[0, 4]]],
    ['topUp', []],
  ]);

  // A question about a record is completed only for such a record.
  const pending = {
    kind: 'transaction' as const,
    status: 'pending' as const,
    title: 'Send',
    amounts: [],
  };
  expect(typedQuestions(undefined)).not.toContain('txPending');
  expect(typedQuestions(pending)).toContain('txSpeedUp');
  expect(typedQuestions(pending)).not.toContain('txFailed');
  expect(typedQuestions(pending)).not.toContain('unknownError');

  // The same holds for the question an answer leaves open, asked once.
  expect(followUp({ covered: 'txPending', asked: [] })).toBe('gasShort');
  expect(followUp({ covered: 'txPending', record: pending, asked: [] })).toBe(
    'txSpeedUp'
  );
  expect(
    followUp({ covered: 'gasTopUp', asked: ['gasTopUpMissing'] })
  ).toBeUndefined();
});

test('an answer leads only to pages of the terminal that are built, and to the listed spots in them', () => {
  expect(linkedPage('more/language')?.path).toBe('/more/language');
  expect(linkedPage('https://example.com')).toBeUndefined();
  expect(linkedPage('nowhere')).toBeUndefined();

  expect(linkedPlace('more/language')?.path).toBe('/more/language');
  expect(linkedPlace('assets#pending')).toMatchObject({
    path: '/assets',
    spot: 'assets#pending',
    modal: true,
  });
  expect(linkedPlace('assets#send')).toBeUndefined();
  expect(linkedPlace('assets#')).toBeUndefined();
  expect(linkedPlace('nowhere#pending')).toBeUndefined();
});

test('recent transactions are asked for until two days are covered', async () => {
  const since = 1_000_000;
  const item = (id: number, time_at: number, is_scam = false) => ({
    id: `0x${id}`,
    chain: 'eth',
    time_at,
    is_scam,
    sends: [],
    receives: [],
    tx: { from_addr: '0xabc' },
  });
  const pages = [
    Array.from({ length: 20 }, (_, i) => item(i, 1100 - i, i === 0)),
    [item(20, 1080), item(21, 999)],
  ];
  const listTxHistory = jest.fn(async ({ start_time }) => ({
    history_list: pages[start_time ? 1 : 0],
    project_dict: {},
    token_dict: {},
  }));
  const rows = await fetchRecentHistory(
    { listTxHistory } as any,
    '0xabc',
    since
  );

  expect(
    listTxHistory.mock.calls.map(([{ start_time }]) => start_time)
  ).toEqual([0, 1081]);
  // Without the scam and without the one that is too old.
  expect(rows.map(({ time_at }) => time_at)).toEqual([
    ...Array.from({ length: 19 }, (_, i) => 1099 - i),
    1080,
  ]);
});

test('an attached record names no address and no hash', () => {
  const t = ((key: string) => key) as any;
  const hash = `0x${'ab'.repeat(32)}`;
  const address = `0x${'cd'.repeat(20)}`;
  const at = Date.now();
  const group = {
    chainId: 1,
    nonce: 1,
    isPending: true,
    isFailed: false,
    createdAt: at,
    txs: [
      {
        hash,
        createdAt: at,
        rawTx: { from: address, to: address, value: '0x1' },
      },
    ],
  } as any;
  const row = {
    id: hash,
    chain: 'eth',
    cate_id: 'send',
    time_at: at / 1000,
    sends: [{ amount: 2, token_id: address, token: { symbol: 'USDC' } }],
    receives: [],
    other_addr: address,
    tx: { status: 0, from_addr: address },
  } as any;

  const options = transactionOptions(
    { pendings: [group], completeds: [] },
    [row, { ...row, id: '0xold', time_at: 1 }],
    at - 1000,
    t
  );
  // The indexed row replaces the wallet's own; the old one is left out.
  expect(options).toHaveLength(1);
  expect(options[0].record).toMatchObject({
    status: 'failed',
    amounts: ['-2 USDC'],
  });

  const [risky] = approvalOptions(
    [
      {
        id: address,
        chain: 'eth',
        symbol: 'USDC',
        spenders: [
          { id: '0x1', value: 5, exposure_usd: 900, risk_level: 'safe' },
          { id: address, value: 1e30, exposure_usd: 1, risk_level: 'danger' },
        ],
      },
    ] as any,
    t
  );
  expect(risky.record.risk).toBe('danger');
  const sent = JSON.stringify([options[0].record, risky.record]);
  expect(sent).not.toContain(hash);
  expect(sent).not.toContain(address);
});

test('what the wallet did last is offered for three hours, a pending transaction first', () => {
  const t = ((key: string) => key) as any;
  const hour = 60 * 60 * 1000;
  const now = 10 * hour;
  const group = (nonce: number, createdAt: number, isPending: boolean) =>
    ({
      chainId: 1,
      nonce,
      isPending,
      isFailed: false,
      createdAt,
      txs: [{ hash: `0x${nonce}`, createdAt, rawTx: { value: '0x1' } }],
    } as any);
  const signed = (createAt: number) =>
    ({ type: 'personalSign', site: { name: 'App' }, createAt } as any);

  const options = latestOptions(
    {
      pendings: [group(1, now - 5 * hour, true)],
      completeds: [group(2, now - hour, false)],
    },
    [signed(now - 4 * hour), signed(now - 2 * hour)],
    now,
    t
  );
  expect(options.map(({ record }) => [record.status, record.at])).toEqual([
    ['pending', now - 5 * hour],
    ['signed', now - 2 * hour],
  ]);
  expect(
    latestOptions(
      { pendings: [], completeds: [group(2, now - 4 * hour, false)] },
      [signed(now - 4 * hour)],
      now,
      t
    )
  ).toEqual([]);
});

test('a pasted picture is taken where it came alone, brought down in size, and not sent while still too heavy', async () => {
  // Copied text that comes with a picture of itself stays text.
  const image = new File(['x'], 'shot.png', { type: 'image/png' });
  const pasted = (text: string) =>
    pastedImage({ files: [image], getData: () => text } as any);
  expect(pasted('cell')).toBeUndefined();
  expect(pasted('')).toBe(image);
  expect(pastedImage(null)).toBeUndefined();

  const size = { width: 3200, height: 1800 };
  expect(fitWithin(size, 1600)).toEqual({ width: 1600, height: 900 });
  // Never enlarged.
  expect(fitWithin({ width: 400, height: 300 }, 1600)).toEqual({
    width: 400,
    height: 300,
  });

  const heavy = { size: MAX_IMAGE_BYTES + 1 } as Blob;
  const light = { size: MAX_IMAGE_BYTES } as Blob;
  const draw = jest.fn(async ({ width }) => (width > 1080 ? heavy : light));
  await expect(shrinkToFit(size, draw)).resolves.toBe(light);
  expect(draw.mock.calls.map(([drawn]) => drawn.width)).toEqual([1600, 1080]);
  await expect(shrinkToFit(size, async () => heavy)).resolves.toBeNull();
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

test('the stand-in answers, leads to a page, and asks for a record only when it needs one', async () => {
  const deviceId = 'device';
  const load = () =>
    mockSupportTransport.getMessages({ deviceId, start: 0, limit: 10 });
  const ask = async (content: string) => {
    await mockSupportTransport.sendMessage({
      deviceId,
      content,
      page: 'trade/swap',
    });
    jest.runAllTimers();
    return (await load()).messages[0];
  };
  jest.useFakeTimers();
  try {
    const where = await ask('Where is the language setting?');
    expect(where.pages).toEqual(['more/language']);
    expect(where.ask).toBeUndefined();
    // An answer to a question says which, for the next one to follow.
    expect(where.covers).toBeUndefined();
    expect((await ask('How much slippage?')).covers).toBe('slippage');

    await mockSupportTransport.sendMessage({
      deviceId,
      content: 'My swap failed',
      page: 'trade/swap',
    });
    jest.runAllTimers();
    expect(await mockSupportTransport.getUnreadCount(deviceId)).toBe(1);
    const [asked] = (await load()).messages;
    expect(asked.ask).toEqual({ label: 'The transaction in question' });
    // Loading the conversation reads it.
    expect(await mockSupportTransport.getUnreadCount(deviceId)).toBe(0);

    await mockSupportTransport.answerAsk!({
      deviceId,
      messageId: asked.id,
      allow: false,
    });
    jest.runAllTimers();
    const { messages } = await load();
    expect(messages.slice(0, 3).map(({ sender }) => sender)).toEqual([
      'team',
      'team',
      'user',
    ]);
    expect(messages[1].ask?.answer).toBe('declined');

    // A picture comes as an attachment, and is answered as one.
    await mockSupportTransport.sendMessage({
      deviceId,
      content: 'Look',
      page: 'assets',
      image: new Blob(['x']),
    });
    jest.runAllTimers();
    const [reply, pictured] = (await load()).messages;
    expect(pictured.hasAttachment).toBe(true);
    expect(reply.covers).toBe('screenshotMeaning');
  } finally {
    jest.useRealTimers();
  }
});
