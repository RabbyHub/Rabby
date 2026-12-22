# Network picker

Use [NetworkSwitcher](./NetworkSwitcher.tsx) for a button that shows the current network and opens the picker.

```tsx
import { NetworkSwitcher } from '@/ui/terminal/components/NetworkDialog/NetworkSwitcher';

<NetworkSwitcher
  chainEnum={site.chain}
  address={account.address}
  onSelect={selectChain}
/>;
```

Pass the Dapp’s connected address for balance sorting. Pass `size="small"` for the 28px button of a toolbar. [Handle the switch](../../pages/Dapps/useDappSite.ts) in `onSelect(chain)`.

If you already have a trigger, mount [NetworkDialog](./index.tsx) while open. Pass `value={chain.enum}`, `onClose` and `onSelect`.

- For [asset filters](../../pages/Assets/components/Holdings/HoldingsCard.tsx), pair `allowAll` with `onSelectAll`. Set `value={undefined}` for “All Networks”.
- For balance sorting, set `defaultSortMode="balance"`. Supply `balancesMap` keyed by `chain.serverId` to reuse USD balances.
