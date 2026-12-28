import { ARB_USDC_TOKEN_ID, HYPE_USDC_TOKEN_ID } from '@/constant/perps';
import en from '../../_raw/locales/en/messages.json';
import zh from '../../_raw/locales/zh-CN/messages.json';

export const KEYRING_CLASS = {
  PRIVATE_KEY: 'Simple Key Pair',
  MNEMONIC: 'HD Key Tree',
};
export const CHAINS_ENUM = { ETH: 'ETH' };
export const ETH_USDT_CONTRACT = '0xdac17f958d2ee523a2206206994597c13d831ec7';
export const isSameAddress = (a, b) => a.toLowerCase() === b.toLowerCase();
export const isSameAccount = (a, b) =>
  isSameAddress(a.address, b.address) &&
  a.type === b.type &&
  a.brandName === b.brandName;
export const ellipsis = (s) => s.slice(0, 6) + '…' + s.slice(-4);
export const formatTokenAmount = String;
export const formatUsdValue = (v) => '$' + v.toFixed(2);
export const findChainByServerID = (id) => ({
  id: { arb: 42161, hyper: 999, eth: 1 }[id],
  name: { arb: 'Arbitrum', hyper: 'HyperEVM', eth: 'Ethereum' }[id],
  enum: id.toUpperCase(),
  nativeTokenAddress: id,
  nativeTokenSymbol: id === 'hyper' ? 'HYPE' : 'ETH',
  nativeTokenDecimals: 18,
});
export const findChain = ({ serverId }) => findChainByServerID(serverId);
export const account = {
  address: '0x' + 'ab'.repeat(20),
  type: KEYRING_CLASS.PRIVATE_KEY,
  brandName: 'test',
  alianName: 'Main Wallet',
};
const state = window.fixture;
const chain = state.chain;
const id = state.native
  ? chain
  : {
      arb: ARB_USDC_TOKEN_ID,
      hyper: HYPE_USDC_TOKEN_ID,
      eth: ETH_USDT_CONTRACT,
    }[chain];
export const token = {
  id,
  _tokenId: id,
  chain,
  symbol: state.native ? 'ETH' : chain === 'eth' ? 'USDT' : 'USDC',
  is_verified: true,
  ...(state.native
    ? { amount: 1, _usdValue: 2000, decimals: 18, price: 2000 }
    : { amount: 20.25, _usdValue: 20.25, decimals: 6, price: 1 }),
};
export const useTranslation = () => ({
  t: (key) =>
    key.split('.').reduce((o, k) => o?.[k], state.zh ? zh : en) ?? key,
});
const hash = '0x' + '01'.repeat(32);
// Synthetic bridge response. Protocol validation is covered separately in service tests.
export const validateDepositQuote = () => ({ pass: true });
const wallet = {
  getAlianName: async () => 'Main Wallet',
  getPerpsHomeBalance: async () => ({
    kind: 'availableBalance',
    value: 1750,
  }),
  getTerminalFundingRevision: async () => state.revision,
  getPerpsCurrentAccount: async () =>
    state.mismatch ? { ...account, address: '0x' + 'cd'.repeat(20) } : null,
  gasMarketV2: async () => [{ level: 'normal', price: 1e9 }],
  getERC20Allowance: async () => state.allowance ?? '1',
  openapi: {
    getToken: async (_, chain, id) =>
      id === chain
        ? { chain, id, amount: state.noGas ? 0 : 1, decimals: 18, price: 2000 }
        : token,
    getPerpsBridgeIsSupportToken: async () => ({ success: !state.unsupported }),
    getPerpBridgeQuote: async (request) => ({
      bridge_id: 'relay',
      duration: 90,
      to_token_amount:
        (Number(request.from_token_raw_amount) / 10 ** token.decimals) *
          token.price -
        0.15,
      protocol_fee: { usd_value: 0.1 },
      rabby_fee: { usd_value: 0.05 },
      approve_contract_id: '0x' + '22'.repeat(20),
      tx: {
        from: account.address,
        chainId: 1,
        to: '0x' + '33'.repeat(20),
        data: '0x1234',
        value: '0x0',
      },
    }),
    postPerpBridgeHistory: async () => {},
  },
  submitPerpsDepositTxs: async ({ txs, useTerminalSigning, assetContext }) => {
    state.calls.push({
      steps: txs.length,
      useTerminalSigning,
      revision: assetContext?.revision,
    });
    if (state.partial)
      throw Error(
        'Perps deposit incomplete. Check transaction history before retrying. Submitted: ' +
          hash
      );
    return txs.map((_, i) => '0x' + ('0' + (i + 1)).repeat(32));
  },
  getTransactionHistory: async () => ({
    completeds: [
      { chainId: 42161, txs: [{ hash, isCompleted: true, failed: false }] },
    ],
  }),
};
export const useWallet = () => wallet;
