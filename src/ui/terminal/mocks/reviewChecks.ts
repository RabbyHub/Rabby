import BigNumber from 'bignumber.js';
import dayjs from 'dayjs';
import { hexToString } from 'viem';
import type { ParsedTypedDataActionData } from '@rabby-wallet/rabby-action';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { formatAmount } from '@/ui/utils/number';
import { findChainByID } from '@/utils/chain';
import { hostOf } from '../review/host';
import type {
  DecodedRequest,
  ReviewCheck,
  ReviewCheckSource,
} from '../review/reviewChecks';
import { reviewScenarioOf } from '../review/reviewQuestions';
import { later, say, signInOf } from './shared';
import type { Text } from './shared';

// A stand-in for the security engine, to try the review's card before the
// engine is connected. The names, addresses and amounts are the request's
// own; the rules are the prototype's, not the engine's.

type Check = Omit<ReviewCheck, 'result'> & { text: Text };
/** What the wallet found out about the address a request deals with. */
type Known = {
  id?: string;
  protocol?: { name?: string } | null;
  hasInteraction?: boolean;
  isDanger?: boolean | null;
  isEOA?: boolean;
  hasTransfer?: boolean;
  isTokenContract?: boolean;
  onTransferWhitelist?: boolean;
  receiverInWallet?: boolean;
  receiverIsSpoofing?: boolean;
  hasReceiverPrivateKeyInWallet?: boolean;
  hasReceiverMnemonicInWallet?: boolean;
};

const CHECK_DELAY_MS = 500;
/** The most the minimum may be under the quote, in percent. */
const MAX_GAP = 3;
const UNLIMITED = 1e12;
const FAR_AWAY_YEARS = 10;

const NOTICE: Text = { en: 'Demo data', zh: '演示数据' };

const check = (
  id: Check['id'],
  level: Check['level'],
  en: string,
  zh: string
): Check => ({ id, level, text: { en, zh } });

const short = (address: string) =>
  address.length > 14 ? `${address.slice(0, 8)}…${address.slice(-6)}` : address;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** A text to sign often comes as hex. */
const textOf = (message: string) =>
  /^0x([0-9a-f]{2})+$/i.test(message)
    ? hexToString(message as `0x${string}`)
    : message;

const units = (token: TokenItem) =>
  token.raw_amount && token.decimals !== undefined
    ? new BigNumber(token.raw_amount).div(new BigNumber(10).pow(token.decimals))
    : new BigNumber(token.amount ?? 0);
const amountOf = (token: TokenItem, value = units(token)) => {
  // Without the zeros that end a fraction.
  const amount = formatAmount(value.toFixed()).replace(
    /\.0*$|(\.\d*[1-9])0+$/,
    '$1'
  );
  return `${amount} ${
    token.display_symbol || token.optimized_symbol || token.symbol
  }`;
};
const isUnlimited = (token: TokenItem) =>
  Boolean(token.is_infinity) || units(token).gte(UNLIMITED);

const website = (origin: string) => {
  const host = hostOf(origin);
  return origin.startsWith('http://')
    ? check(
        'website',
        'warn',
        `${host}, over a connection that is not secure`,
        `${host}，连接不安全`
      )
    : check('website', 'ok', host, host);
};

const network = (chainId: number) => {
  const name = findChainByID(chainId)?.name ?? String(chainId);
  return check('network', 'ok', name, name);
};

const contract = ({ id, protocol, hasInteraction, isDanger }: Known) => {
  if (!id) {
    return check(
      'contract',
      'unknown',
      'Nothing is known about the contract',
      '没有拿到合约的信息'
    );
  }
  if (isDanger) {
    return check(
      'contract',
      'danger',
      `${short(id)}, flagged as risky`,
      `${short(id)}，被标记为有风险`
    );
  }
  const name = protocol?.name;
  return name || hasInteraction
    ? check(
        'contract',
        'ok',
        [short(id), name, hasInteraction && 'used before']
          .filter(Boolean)
          .join(', '),
        [short(id), name, hasInteraction && '以前交互过']
          .filter(Boolean)
          .join('，')
      )
    : check(
        'contract',
        'warn',
        `${short(id)}, no known protocol, not used before`,
        `${short(id)}，不属于已知协议，以前没有交互过`
      );
};

/** `expected`: the tokens the action itself pays with. */
const assets = (
  decoded: DecodedRequest,
  settled: boolean,
  expected?: string[]
): Check[] => {
  if (decoded.status === 'text') return [];
  const change = decoded.balanceChange;
  if (!change) {
    if (settled) return [];
    return [
      check(
        'assets',
        'unknown',
        'No simulated result came back',
        '没有拿到模拟结果'
      ),
    ];
  }
  if (!change.success) {
    return [check('assets', 'warn', 'The simulation failed', '模拟执行失败')];
  }
  const sent = change.send_token_list ?? [];
  const sentNfts = change.send_nft_list ?? [];
  const received = change.receive_token_list ?? [];
  const receivedNfts = change.receive_nft_list ?? [];
  const moves = [
    ...sent.map((token) => `−${amountOf(token)}`),
    ...sentNfts.map((nft) => `−${nft.amount} ${nft.name || 'NFT'}`),
    ...received.map((token) => `+${amountOf(token)}`),
    ...receivedNfts.map((nft) => `+${nft.amount} ${nft.name || 'NFT'}`),
  ].join(', ');
  if (!moves) {
    return [
      check(
        'assets',
        'ok',
        'The simulation moves no assets',
        '模拟结果中没有资产变化'
      ),
    ];
  }
  const surprising =
    expected &&
    (sentNfts.length > 0 ||
      sent.some((token) => !expected.some((id) => same(id, token.id))));
  return [
    surprising
      ? check(
          'assets',
          'warn',
          `${moves}: more leaves than the action says`,
          `${moves}，转出的资产比操作写明的多`
        )
      : check(
          'assets',
          'ok',
          `${moves}, as simulated`,
          `${moves}，来自模拟结果`
        ),
  ];
};

const minimum = (receive: TokenItem, floor?: number) => {
  const quote = units(receive);
  if (floor === undefined || !quote.gt(0)) {
    return check(
      'minimum',
      'unknown',
      'No quote to compare it with',
      '没有可以比较的报价'
    );
  }
  const least = new BigNumber(floor);
  const gap = BigNumber.max(0, quote.minus(least).div(quote).times(100));
  const amount = amountOf(receive, least);
  return check(
    'minimum',
    gap.gt(MAX_GAP) ? 'warn' : 'ok',
    `${amount}, ${gap.toFixed(1)}% under the quote`,
    `${amount}，比报价少 ${gap.toFixed(1)}%`
  );
};

const recipient = (to: string, known: Known) => {
  if (known.receiverIsSpoofing) {
    return check(
      'recipient',
      'danger',
      `${short(to)}, flagged as a scam address`,
      `${short(to)}，被标记为诈骗地址`
    );
  }
  if (known.isTokenContract) {
    return check(
      'recipient',
      'danger',
      `${short(to)} is a token contract, not a wallet`,
      `${short(to)} 是代币合约，不是钱包地址`
    );
  }
  if (
    known.hasReceiverPrivateKeyInWallet ||
    known.hasReceiverMnemonicInWallet
  ) {
    return check(
      'recipient',
      'ok',
      `${short(to)}, one of your addresses`,
      `${short(to)}，是你自己的地址`
    );
  }
  if (known.onTransferWhitelist) {
    return check(
      'recipient',
      'ok',
      `${short(to)}, in your whitelist`,
      `${short(to)}，在你的白名单里`
    );
  }
  return known.hasTransfer
    ? check(
        'recipient',
        'ok',
        `${short(to)}, sent to before`,
        `${short(to)}，以前转过`
      )
    : check(
        'recipient',
        'warn',
        `${short(to)}, not one of yours and never sent to before`,
        `${short(to)}，不是你的地址，以前也没有转过`
      );
};

const spender = (address: string, known: Known) => {
  if (known.isDanger || known.isEOA) {
    return check(
      'spender',
      'danger',
      known.isDanger
        ? `${short(address)}, flagged as risky`
        : `${short(address)} is a personal address, not a contract`,
      known.isDanger
        ? `${short(address)}，被标记为有风险`
        : `${short(address)} 是个人地址，不是合约`
    );
  }
  const name = known.protocol?.name;
  return name || known.hasInteraction
    ? check(
        'spender',
        'ok',
        [short(address), name, known.hasInteraction && 'used before']
          .filter(Boolean)
          .join(', '),
        [short(address), name, known.hasInteraction && '以前交互过']
          .filter(Boolean)
          .join('，')
      )
    : check(
        'spender',
        'warn',
        `${short(address)}, no known protocol, not used before`,
        `${short(address)}，不属于已知协议，以前没有交互过`
      );
};

const allowance = (tokens: TokenItem[]) => {
  const unlimited = tokens.filter(isUnlimited);
  if (unlimited.length) {
    const names = unlimited.map(({ symbol }) => symbol).join(', ');
    return check(
      'allowance',
      'danger',
      `${names}: unlimited`,
      `${names}：无限额度`
    );
  }
  const amounts = tokens.map((token) => amountOf(token)).join(', ');
  return check(
    'allowance',
    'ok',
    `${amounts}, not unlimited`,
    `${amounts}，不是无限额度`
  );
};

const deadline = (expiresAt?: number | null) => {
  if (!expiresAt) {
    return check('deadline', 'warn', 'None', '没有截止时间');
  }
  const now = dayjs();
  const nowSeconds = now.unix();
  if (expiresAt - nowSeconds > FAR_AWAY_YEARS * 365 * 24 * 3600) {
    return check(
      'deadline',
      'warn',
      'So far away that it never really expires',
      '远到几乎不会过期'
    );
  }
  const time = dayjs(expiresAt * 1000).format('YYYY-MM-DD HH:mm');
  return expiresAt < nowSeconds
    ? check('deadline', 'warn', `${time}, already passed`, `${time}，已经过期`)
    : check('deadline', 'ok', time, time);
};

const noAllowance = check(
  'allowance',
  'ok',
  'Gives no address a new allowance',
  '不会给任何地址新的授权'
);

const checksOf = (
  decoded: DecodedRequest,
  origin: string,
  accountRef: string,
  settled: boolean
): Check[] => {
  const site = website(origin);

  if (decoded.status === 'text') {
    const coded = /\b(challenge|nonce|(one-time|verification) code)\b|验证码/i.test(
      textOf(decoded.message)
    );
    const signInHost = signInOf(decoded.message);
    const movesAssets = decoded.data?.common?.is_asset_changed;
    return [
      movesAssets
        ? check(
            'kind',
            'warn',
            'A text signature that can affect assets',
            '文本签名，可能影响资产'
          )
        : check(
            'kind',
            'ok',
            'A text signature: not a transaction, no network fee',
            '文本签名：不是交易，不花网络费'
          ),
      signInHost && signInHost.toLowerCase() !== hostOf(origin).toLowerCase()
        ? check(
            'text',
            'danger',
            `Signs you in to ${signInHost}, not to the website that asked`,
            `用于登录 ${signInHost}，不是发起请求的网站`
          )
        : coded
        ? check('text', 'ok', 'Carries a one-time code', '带一次性验证码')
        : check(
            'text',
            'warn',
            'Carries no one-time code, so it could be used again',
            '没有一次性验证码，可能被重复使用'
          ),
      site,
    ];
  }

  const scenario = reviewScenarioOf(decoded, undefined);
  const action = decoded.actions[0];
  const data = (action?.data ?? {}) as Partial<ParsedTypedDataActionData>;
  const known = (action?.requireData ?? {}) as Known;

  if (scenario === 'swap') {
    const swap = (data.swap ?? data.crossToken ?? data.crossSwapToken)!;
    const elsewhere =
      swap.receiver &&
      !same(swap.receiver, accountRef) &&
      !known.receiverInWallet;
    return [
      site,
      contract(known),
      ...(elsewhere
        ? [
            check(
              'recipient',
              'danger',
              `${short(swap.receiver)}, not the address that signs`,
              `${short(swap.receiver)}，不是签名的地址`
            ),
          ]
        : []),
      ...assets(decoded, settled, [swap.payToken.id]),
      minimum(
        swap.receiveToken,
        data.swap?.minReceive?.amount ?? swap.receiveToken.min_amount
      ),
      noAllowance,
    ];
  }

  if (scenario === 'send') {
    const to = (data.send ?? data.sendNFT)!.to;
    const amount = data.send
      ? amountOf(data.send.token)
      : `${data.sendNFT!.nft.amount} ${data.sendNFT!.nft.name || 'NFT'}`;
    return [
      site,
      recipient(to, known),
      check('amount', 'ok', amount, amount),
      network(decoded.chainId),
      noAllowance,
    ];
  }

  if (scenario === 'approve') {
    const approved = (data.approveToken ??
      data.approveNFT ??
      data.approveNFTCollection)!;
    return [
      site,
      spender(approved.spender, known),
      data.approveToken
        ? allowance([data.approveToken.token])
        : data.approveNFT
        ? check('allowance', 'ok', 'One NFT', '一个 NFT')
        : check(
            'allowance',
            'danger',
            'Every NFT of the collection',
            '整个系列的全部 NFT'
          ),
      check('lasts', 'warn', 'Until you revoke it', '一直有效，直到你撤销'),
    ];
  }

  if (scenario === 'permit') {
    const permit = (data.permit ?? data.permit2 ?? data.batchPermit2)!;
    return [
      check(
        'kind',
        'warn',
        'A permit: whoever holds the signature can submit it',
        '许可签名：谁拿到签名都能提交，让额度生效'
      ),
      spender(permit.spender, known),
      allowance('token_list' in permit ? permit.token_list : [permit.token]),
      deadline(
        data.permit
          ? data.permit.expire_at
          : (data.permit2 ?? data.batchPermit2)!.sig_expire_at
      ),
      site,
    ];
  }

  if (scenario === 'typedData') {
    const harmless =
      data.verifyAddress ||
      data.createKey ||
      (data.common && !data.common.is_asset_changed);
    return [
      harmless
        ? check(
            'kind',
            'ok',
            'Typed data that names no assets',
            '结构化数据，不涉及资产'
          )
        : check(
            'kind',
            'warn',
            'Typed data that can take effect without a transaction of yours',
            '结构化数据，不需要你再发交易就可能生效'
          ),
      network(Number(data.chainId) || decoded.chainId),
      site,
    ];
  }

  const count = decoded.actions.length;
  return [
    site,
    count > 1
      ? check(
          'kind',
          'warn',
          `${count} actions in one request: check each of them`,
          `一笔请求里有 ${count} 个操作，请逐个核对`
        )
      : count
      ? check(
          'kind',
          'unknown',
          'There is no check for this kind of action yet',
          '这类操作还没有对应的检查'
        )
      : check(
          'kind',
          'warn',
          'What it does could not be read',
          '无法读出它要做什么'
        ),
    ...(count === 1 && known.id ? [contract(known)] : []),
    ...assets(decoded, settled),
  ];
};

export const mockReviewChecks: ReviewCheckSource = {
  run: ({ decoded, origin, accountRef, settled, language }) =>
    later(
      () =>
        checksOf(decoded, origin, accountRef, settled).map(
          ({ id, level, text }) => ({
            id,
            level,
            result: say(text, language),
          })
        ),
      CHECK_DELAY_MS
    ),
  notice: (language) => say(NOTICE, language),
};
