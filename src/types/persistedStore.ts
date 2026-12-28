import type { BridgeServiceStore } from '@/background/service/bridge';
import type { ContactBookStore } from '@/background/service/contactBook';
import type { CurrencyStore } from '@/background/service/currency';
import type { ExtensionUpdateStore } from '@/background/service/extensionUpdate';
import type { CustomRPCServiceStore } from '@/background/service/rpc';
import type { RemovedTokensServiceStore } from '@/background/service/removedTokens';
import type { SwapServiceStore } from '@/background/service/swap';
import type { WhitelistStore } from '@/background/service/whitelist';
import type { PublicOpenapiStore } from '@/services/openapi';
import type { ChainLists } from '@/utils/chain';

export type PersistedStoreMap = {
  bridge: BridgeServiceStore;
  /** Read-only in the UI, and derived in the background rather than stored. */
  chains: ChainLists;
  contactBook: ContactBookStore;
  currency: CurrencyStore;
  pendingExtensionUpdate: ExtensionUpdateStore;
  openapi: PublicOpenapiStore;
  rpc: CustomRPCServiceStore;
  removedTokens: RemovedTokensServiceStore;
  swap: SwapServiceStore;
  whitelist: WhitelistStore;
};

export type PersistedStoreKey = keyof PersistedStoreMap;

export type PersistedStorePatch<Key extends PersistedStoreKey> = Partial<
  PersistedStoreMap[Key]
>;

export type PersistedStoreSnapshot<Key extends PersistedStoreKey> = {
  origin: string;
  revision: number;
  state: PersistedStoreMap[Key];
};
