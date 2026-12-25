# Token picker

[TokenPicker](./index.tsx) shows options in the order you pass them. Search matches token symbols and names.

```tsx
import { TokenPicker, tokenKey } from '@/ui/terminal/components/TokenPicker';

<TokenPicker
  title={title}
  placeholder={placeholder}
  options={options}
  value={token && tokenKey(token)}
  onClose={() => setOpen(false)}
  onSelect={setToken}
/>;
```

- For [multiple wallets](../../pages/More/GasAccount/Deposit.tsx), keep `token.owner_addr` so `tokenKey` distinguishes the same asset across wallets.
- Set `disabledReason` to disable a row and show why.
