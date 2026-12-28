import { z } from 'zod';
import type { SupportedChain } from '../service/openapi';

const supportedChainSchema: z.ZodType<SupportedChain> = z.looseObject({
  id: z.string().min(1),
  community_id: z.number().int().positive(),
  name: z.string(),
  native_token: z.looseObject({
    id: z.string(),
    symbol: z.string(),
    logo: z.string(),
    decimals: z.number(),
  }),
  logo_url: z.string(),
  white_logo_url: z.string().optional().catch(undefined),
  need_estimate_gas: z.boolean().optional().catch(undefined),
  eip_1559: z.boolean(),
  is_disabled: z.boolean(),
  explorer_host: z.string(),
  block_interval: z.number(),
  severity: z.number().optional().catch(undefined),
});

/**
 * Reads the chain list the server sent. A chain missing from the result is
 * treated as removed, which disconnects its dapps, so a broken entry must not
 * look like that: it stays as it is in `known`. Throws when the response does
 * not tell which chains are supported.
 */
export const parseSupportedChains = (
  response: unknown,
  known: SupportedChain[]
): SupportedChain[] => {
  const list = z
    .array(z.looseObject({ id: z.string() }))
    .parse(response)
    .flatMap((item) => {
      const { data, error } = supportedChainSchema.safeParse(item);
      if (data) return data;
      console.error(`invalid chain in the chain list: ${item.id}`, error);
      return known.filter((chain) => chain.id === item.id);
    });

  // ETH is the fallback chain everywhere, a list without it is broken
  if (!list.some((item) => item.id === 'eth' && !item.is_disabled)) {
    throw new Error('invalid mainnet chain list');
  }
  return list;
};
