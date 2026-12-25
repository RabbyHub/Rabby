import {
  ERC4626_ABI,
  UNIV2_FACTORY_ABI,
  UNIV2_PAIR_ABI,
  UNIV3_FACTORY_ABI,
  UNIV3_NPM_ABI,
  UNIV3_POOL_ABI,
} from '@rabby-wallet/staking-sdk';
import type { Abi } from 'viem';

import { USER, env, fixture, setCurve, setPool, setToken } from './env';

// On-chain and API state for the pools the tests use. Addresses are the real
// mainnet contracts from the staking SDK allowlist; balances and prices are
// made up but consistent, so pool prices stay within the 5% price warning.

export const ADDR = {
  USDS: '0xdc035d45d973e3ec169d2276ddab16f1e407384f',
  USDT: '0xdac17f958d2ee523a2206206994597c13d831ec7',
  USDC: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  WETH: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
  SUSDS_VAULT: '0xa3931d71877c0e7a3148cb7eb4463524fec27fbd',
  SPUSDT_VAULT: '0xe2e7a17dff93280dec073c995595155283e3c372',
  V2_FACTORY: '0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f',
  V2_ROUTER: '0x7a250d5630b4cf539739df2c5dacb4c659f2488d',
  V2_PAIR: '0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc',
  V3_FACTORY: '0x1f98431c8ad98523631ae4a59f267346ea31f984',
  V3_NPM: '0xc36442b4a4522e871399cd717abdd847ab11fe88',
  V3_POOL: '0x8ad599c3a0ff1de082011efddc58f1908eb6e6d8',
} as const;

export const POOL_ID = {
  SUSDS: `eth:${ADDR.SUSDS_VAULT}`,
  SPUSDT: `eth:${ADDR.SPUSDT_VAULT}`,
  UNIV2: `eth:${ADDR.V2_PAIR}`,
  UNIV3: `eth:${ADDR.V3_POOL}`,
} as const;

const units = (amount: string, decimals: number) => {
  const [whole, fraction = ''] = amount.split('.');
  return (
    BigInt(whole) * 10n ** BigInt(decimals) +
    BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0')
  );
};

const balance = (
  id: string,
  symbol: string,
  decimals: number,
  price: number,
  amount: string
) =>
  setToken({
    id,
    chain: 'eth',
    symbol,
    decimals,
    price,
    amount,
    rawAmount: units(amount, decimals).toString(),
  });

const loadPool = (
  name: string,
  overrides: Record<string, unknown> = {}
): { pool: any } => {
  const payload = fixture(name);
  payload.pool = { ...payload.pool, ...overrides };
  setPool(payload);
  return payload;
};

const sameAddress = (left: unknown, right: string) =>
  String(left).toLowerCase() === right.toLowerCase();

// ---------------------------------------------------------------- ERC4626

/** Assets per share, as a fraction of 1e12. */
export const SUSDS_RATE = 1_050_123_456_789n;
export const SUSDS_SHARES = units('1000', 18);

export const setupSusds = ({
  shares = SUSDS_SHARES,
  walletUsds = '2500',
  holding = shares > 0n,
}: { shares?: bigint; walletUsds?: string; holding?: boolean } = {}) => {
  const payload = loadPool('pool_erc4626_susds', { is_holding: holding });
  setCurve(POOL_ID.SUSDS, 'tvl', fixture('curve_erc4626_susds_tvl'));
  setCurve(POOL_ID.SUSDS, 'apr', fixture('curve_erc4626_susds_apr'));
  balance(ADDR.USDS, 'USDS', 18, 0.999976, walletUsds);
  const toAssets = (value: bigint) => (value * SUSDS_RATE) / 10n ** 12n;
  env.chain.contract(ADDR.SUSDS_VAULT, ERC4626_ABI as Abi, {
    balanceOf: ([owner]) => (sameAddress(owner, USER) ? shares : 0n),
    convertToAssets: ([value]) => toAssets(value),
    maxRedeem: ([owner]) => (sameAddress(owner, USER) ? shares : 0n),
    previewRedeem: ([value]) => toAssets(value),
  });
  return payload;
};

export const setupSpUsdt = ({ walletUsdt = '800' } = {}) => {
  const payload = loadPool('pool_erc4626_spusdt', { is_holding: false });
  balance(ADDR.USDT, 'USDT', 6, 0.99882, walletUsdt);
  env.chain.contract(ADDR.SPUSDT_VAULT, ERC4626_ABI as Abi, {
    balanceOf: () => 0n,
    convertToAssets: ([value]) => value,
    maxRedeem: () => 0n,
    previewRedeem: ([value]) => value,
  });
  return payload;
};

// ---------------------------------------------------------------- Uniswap V2

export const V2_RESERVE0 = units('7000000', 6); // USDC
export const V2_RESERVE1 = units('4972.02', 18); // WETH
export const V2_TOTAL_SUPPLY = units('0.15', 18);
export const V2_LP_BALANCE = units('0.00015', 18);

export const setupUniv2 = ({
  lpBalance = V2_LP_BALANCE,
  holding = lpBalance > 0n,
}: { lpBalance?: bigint; holding?: boolean } = {}) => {
  const payload = loadPool('pool_univ2_usdc_weth', { is_holding: holding });
  setCurve(POOL_ID.UNIV2, 'tvl', fixture('curve_univ2_usdc_weth_tvl'));
  setCurve(POOL_ID.UNIV2, 'apr', fixture('curve_univ2_usdc_weth_apr'));
  balance(ADDR.USDC, 'USDC', 6, 1.0011012113324658, '25000');
  balance(ADDR.WETH, 'WETH', 18, 1409.44, '12.5');
  env.chain.contract(ADDR.V2_FACTORY, UNIV2_FACTORY_ABI as Abi, {
    getPair: ([tokenA, tokenB]) =>
      [tokenA, tokenB].every(
        (token) =>
          sameAddress(token, ADDR.USDC) || sameAddress(token, ADDR.WETH)
      )
        ? ADDR.V2_PAIR
        : '0x0000000000000000000000000000000000000000',
  });
  env.chain.contract(ADDR.V2_PAIR, UNIV2_PAIR_ABI as Abi, {
    factory: () => ADDR.V2_FACTORY,
    token0: () => ADDR.USDC,
    token1: () => ADDR.WETH,
    getReserves: () => [V2_RESERVE0, V2_RESERVE1, 1796342400],
    totalSupply: () => V2_TOTAL_SUPPLY,
    balanceOf: ([owner]) => (sameAddress(owner, USER) ? lpBalance : 0n),
  });
  return payload;
};

// ---------------------------------------------------------------- Uniswap V3

export const V3_TICK = 203822;
export const V3_SQRT_PRICE = 2111527763297635282349770620510844n;

export interface V3Position {
  tokenId: string;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  tokensOwed0?: bigint;
  tokensOwed1?: bigint;
  /** What a static `collect` returns: fees owed plus fees accrued. */
  claimable0?: bigint;
  claimable1?: bigint;
}

/** In range around the current tick, no fees. */
export const V3_IN_RANGE: V3Position = {
  tokenId: '1001',
  tickLower: 203400,
  tickUpper: 204240,
  liquidity: 2_000_000_000_000_000n,
};

/** Above the current price (all USDC), with fees to claim. */
export const V3_WITH_FEES: V3Position = {
  tokenId: '1002',
  tickLower: 204600,
  tickUpper: 205200,
  liquidity: 900_000_000_000_000n,
  tokensOwed0: 1_000_000n,
  tokensOwed1: 0n,
  claimable0: 12_345_678n,
  claimable1: units('0.0042', 18),
};

export const setupUniv3 = ({
  positions = [V3_IN_RANGE, V3_WITH_FEES],
  holding = positions.length > 0,
}: { positions?: V3Position[]; holding?: boolean } = {}) => {
  const payload = loadPool('pool_univ3_usdc_weth_3000', {
    is_holding: holding,
    user_position_indexes: positions.map((position) => position.tokenId),
  });
  setCurve(POOL_ID.UNIV3, 'tvl', fixture('curve_univ3_usdc_weth_3000_tvl'));
  setCurve(POOL_ID.UNIV3, 'apr', fixture('curve_univ3_usdc_weth_3000_apr'));
  balance(ADDR.USDC, 'USDC', 6, 1.0011012113324658, '25000');
  balance(ADDR.WETH, 'WETH', 18, 1409.43, '12.5');
  env.chain.contract(ADDR.V3_FACTORY, UNIV3_FACTORY_ABI as Abi, {
    getPool: ([tokenA, tokenB, fee]) =>
      Number(fee) === 3000 &&
      [tokenA, tokenB].every(
        (token) =>
          sameAddress(token, ADDR.USDC) || sameAddress(token, ADDR.WETH)
      )
        ? ADDR.V3_POOL
        : '0x0000000000000000000000000000000000000000',
  });
  env.chain.contract(ADDR.V3_POOL, UNIV3_POOL_ABI as Abi, {
    factory: () => ADDR.V3_FACTORY,
    token0: () => ADDR.USDC,
    token1: () => ADDR.WETH,
    fee: () => 3000,
    tickSpacing: () => 60,
    slot0: () => [V3_SQRT_PRICE, V3_TICK, 0, 1, 1, 0, true],
  });
  const byId = new Map(
    positions.map((position) => [BigInt(position.tokenId), position])
  );
  const find = (tokenId: unknown) => {
    const position = byId.get(BigInt(tokenId as bigint));
    if (!position) {
      throw new Error(
        'execution reverted: ERC721: owner query for nonexistent token'
      );
    }
    return position;
  };
  env.chain.contract(ADDR.V3_NPM, UNIV3_NPM_ABI as Abi, {
    ownerOf: ([tokenId]) => {
      find(tokenId);
      return USER;
    },
    positions: ([tokenId]) => {
      const position = find(tokenId);
      return [
        0n,
        '0x0000000000000000000000000000000000000000',
        ADDR.USDC,
        ADDR.WETH,
        3000,
        position.tickLower,
        position.tickUpper,
        position.liquidity,
        0n,
        0n,
        position.tokensOwed0 || 0n,
        position.tokensOwed1 || 0n,
      ];
    },
    collect: ([params]) => {
      const position = find(params.tokenId);
      return [position.claimable0 || 0n, position.claimable1 || 0n];
    },
  });
  return payload;
};
