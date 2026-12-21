# 终端代币选择弹窗

[Gas Account 充值](../../pages/More/GasAccount/Deposit.tsx) 使用 [TokenPicker](./index.tsx) 从多个钱包中选择付款代币。页面计算可用性、美元价值和顺序，弹窗按传入的顺序展示选项。

```tsx
import { TokenPicker, tokenKey } from '@/ui/terminal/components/TokenPicker';

const dialog = picker && (
  <TokenPicker
    title={t('page.terminal.gas.select')}
    placeholder={t('page.dashboard.assets.searchTokenPlaceholder')}
    options={options}
    value={token && tokenKey(token)}
    loading={isCheckingAvailability}
    onRetry={unavailable ? () => void refreshAvailableTokens(true) : undefined}
    onClose={() => setPicker(false)}
    onSelect={(item) => choose(tokenKey(item))}
  />
);
```

- `options` 的类型为 `TokenOption[]`。每项包含 `token`，可提供 `owner`、`usdValue` 和 `disabledReason`。存在禁用原因时，该行会显示原因并禁止选择。
- `value` 用 `tokenKey(token)` 生成。多钱包场景要保留 `token.owner_addr`，以区分不同地址下的同链同币。传入的 `owner` 用于展示账户图标和备注。
- 搜索只匹配代币符号和名称，忽略大小写和首尾空格。网络名称不参与搜索。
- 加载中传入 `loading`，请求失败时传入 `onRetry`。恢复正常后移除 `onRetry`，否则会继续显示重试按钮。
- 关闭时页面通过 `onClose` 卸载弹窗。用户选中后 `onSelect` 收到原始代币对象，页面决定如何更新付款地址和代币。
