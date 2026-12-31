import {
  ASI_UNIVERSAL_RESOLVER,
  resolveEnsAddressByName,
} from '@/ui/utils/ens';
import type { WalletControllerType } from '@/ui/utils';

jest.mock('@/utils/chain', () => ({
  findChainByID: () => ({ serverId: 'eth' }),
}));

// viem's default ENS UniversalResolver on mainnet.
const ENS_UNIVERSAL_RESOLVER = '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe';
const X402_ASI_OWNER = '0x0104c88Ea4f55c26df89F5cd3eC62F3C8288D69b';
// Recorded mainnet reply of the .asi UniversalResolver for x402.asi:
// (bytes result = abi.encode(owner), address resolver = .asi PublicResolver)
const X402_ASI_REPLY =
  '0x0000000000000000000000000000000000000000000000000000000000000040' +
  '000000000000000000000000f8583956da77f2f69162056de9c029d264dc761e' +
  '0000000000000000000000000000000000000000000000000000000000000020' +
  '0000000000000000000000000104c88ea4f55c26df89f5cd3ec62f3c8288d69b';

const walletReplying = (reply: (to: string) => string) => {
  const calls: { method: string; to?: string }[] = [];
  const wallet = ({
    requestETHRpc: jest.fn(async ({ method, params }) => {
      const to = params?.[0]?.to as string | undefined;
      calls.push({ method, to });
      return reply(to ?? '');
    }),
  } as unknown) as WalletControllerType;
  return { wallet, calls };
};

const notFound = () => {
  throw new Error('execution reverted');
};

describe('resolveEnsAddressByName', () => {
  test('resolves .asi names through the .asi UniversalResolver', async () => {
    const { wallet, calls } = walletReplying((to) =>
      to.toLowerCase() === ASI_UNIVERSAL_RESOLVER.toLowerCase()
        ? X402_ASI_REPLY
        : notFound()
    );
    await expect(resolveEnsAddressByName('x402.asi', wallet)).resolves.toEqual({
      addr: X402_ASI_OWNER,
      name: 'x402.asi',
    });
    expect(calls.map((c) => c.to?.toLowerCase())).toEqual([
      ASI_UNIVERSAL_RESOLVER.toLowerCase(),
    ]);
  });

  test('normalizes before routing, so mixed-case .ASI input also uses it', async () => {
    const { wallet, calls } = walletReplying(() => X402_ASI_REPLY);
    await expect(
      resolveEnsAddressByName(' X402.ASI ', wallet)
    ).resolves.toEqual({ addr: X402_ASI_OWNER, name: 'x402.asi' });
    expect(calls[0].to?.toLowerCase()).toBe(
      ASI_UNIVERSAL_RESOLVER.toLowerCase()
    );
  });

  test.each(['alice.eth', 'janbenes.zk.money', 'asi.eth', 'notasi'])(
    'keeps the default ENS UniversalResolver for %p',
    async (name) => {
      const { wallet, calls } = walletReplying(notFound);
      await resolveEnsAddressByName(name, wallet);
      for (const c of calls) {
        expect(c.to?.toLowerCase()).not.toBe(
          ASI_UNIVERSAL_RESOLVER.toLowerCase()
        );
      }
      if (calls.length) {
        expect(calls[0].to?.toLowerCase()).toBe(
          ENS_UNIVERSAL_RESOLVER.toLowerCase()
        );
      }
    }
  );

  test('returns null when a .asi name does not resolve', async () => {
    const { wallet } = walletReplying(notFound);
    await expect(
      resolveEnsAddressByName('not-registered.asi', wallet)
    ).resolves.toBeNull();
  });
});
