import { z } from 'zod';
import { createPersistStore, patchPersistStore } from 'background/utils';
import { DEFAULT_PERPS_ORDER_CONFIRMATIONS } from '@/constant/perps';

/**
 * The Perps preferences of the workspace page (workspace.html). They mirror the
 * preference fields of the `perps` store, but the workspace keeps its own copy,
 * so a change made there never alters the popup's Perps or Perps Pro.
 *
 * `seeded` turns true once the workspace has copied the extension's values as
 * its starting point; from then on the two copies are independent.
 */
const tpslModeSchema = z.enum(['pnl', 'roi']);

const workspacePerpsStoreSchema = z.object({
  seeded: z.boolean().default(false),
  selectedCoin: z.string().min(1).default('BTC'),
  quoteUnit: z.enum(['base', 'usd']).default('base'),
  favoritedCoins: z.array(z.string()).default(() => []),
  marginModePreferences: z
    .record(z.string(), z.enum(['cross', 'isolated']))
    .default(() => ({})),
  tpslModePreferences: z
    .object({
      tp: tpslModeSchema.default('pnl'),
      sl: tpslModeSchema.default('pnl'),
    })
    .default(() => ({ tp: 'pnl' as const, sl: 'pnl' as const })),
  tpslIntroShown: z
    .object({
      partial: z.boolean().default(false),
      position: z.boolean().default(false),
    })
    .default(() => ({ partial: false, position: false })),
  marketSlippage: z.number().min(0).max(1).default(0.05),
  soundEnabled: z.boolean().default(true),
  skipMarketCloseConfirm: z.boolean().default(false),
  orderConfirmations: z
    .object({
      market: z.boolean().default(true),
      limit: z.boolean().default(true),
      conditional: z.boolean().default(true),
      twap: z.boolean().default(true),
      closeMarket: z.boolean().default(true),
      closeLimit: z.boolean().default(true),
      tpsl: z.boolean().default(true),
    })
    .default(() => ({ ...DEFAULT_PERPS_ORDER_CONFIRMATIONS })),
  showPopularTradings: z.boolean().default(true),
  candleInterval: z.string().min(1).default('15M'),
});

export type WorkspacePerpsServiceStore = z.output<
  typeof workspacePerpsStoreSchema
>;

const createWorkspacePerpsStoreTemplate = (): WorkspacePerpsServiceStore =>
  workspacePerpsStoreSchema.parse({});

class WorkspacePerpsService {
  store: WorkspacePerpsServiceStore = createWorkspacePerpsStoreTemplate();

  init = async () => {
    this.store = await createPersistStore<WorkspacePerpsServiceStore>({
      name: 'workspacePerps',
      template: createWorkspacePerpsStoreTemplate(),
      schema: workspacePerpsStoreSchema,
    });
  };

  patchStore = (partials: Partial<WorkspacePerpsServiceStore>) => {
    patchPersistStore(this.store, partials);
  };
}

export default new WorkspacePerpsService();
