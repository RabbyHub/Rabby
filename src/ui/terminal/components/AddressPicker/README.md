# Address picker

Use [WalletAddressPicker](./WalletAddressPicker.tsx) to list all visible accounts, as in [Connected Dapps](../../pages/More/ConnectedSites/index.tsx).

```tsx
import { WalletAddressPicker } from '@/ui/terminal/components/AddressPicker/WalletAddressPicker';

<WalletAddressPicker
  value={account}
  onClose={() => setOpen(false)}
  onSelect={setAccount}
/>;
```

Mount the picker only while open. It closes before passing the selected `Account` to `onSelect`.

- For a filtered list, pass `options` to [AddressPicker](./index.tsx). Each row takes an `account` and optional `detail`, such as a [withdrawal limit](../../pages/More/GasAccount/Withdraw.tsx).
- For a dropdown, use [AddressMenu](./AddressMenu.tsx). Pass `size="small"` for the 28px button of a toolbar.
