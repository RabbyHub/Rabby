# 终端地址选择组件

基础弹窗从目录入口导入。钱包弹窗和下拉菜单从各自的文件导入，按需加载钱包状态。

| 使用场景                     | 组件                                             | 地址来源                                                                                |
| ---------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------- |
| 从钱包的全部可见账户中选择   | [WalletAddressPicker](./WalletAddressPicker.tsx) | 打开时调用 `fetchAllAccounts()` 刷新，沿用 `useAccounts()` 的排序、置顶、复制和余额展示 |
| 仅允许选择符合业务条件的地址 | [AddressPicker](./index.tsx)                     | 调用方提供排好序的 `options`，可在每行右侧显示限额等信息                                |
| 在触发按钮下展开地址菜单     | [AddressMenu](./AddressMenu.tsx)                 | 默认使用钱包列表，也可通过 `menu` 传入独立列表和余额                                    |

两个弹窗共用搜索、选中态和弹窗动效。页面控制弹窗的挂载和卸载。选择后，组件返回完整的 `Account`，由页面决定是否切换钱包、更新表单或请求确认。

## 从钱包选择地址

[Connected Dapps](../../pages/More/ConnectedSites/index.tsx) 用当前 Dapp 生效的账户作为 `value`。只有打开「为每个 Dapp 单独切换地址」后才展示选择入口。页面在切换前检查连接和钱包状态。

```tsx
import { useState } from 'react';
import { isSameAccount } from '@/utils/account';
import { WalletAddressPicker } from '@/ui/terminal/components/AddressPicker/WalletAddressPicker';

// 在页面组件内
const [addressOpen, setAddressOpen] = useState(false);

return perSite ? (
  <>
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={addressOpen}
      aria-label={t('page.terminal.addressSwitcher.label')}
      disabled={!account || disabled || confirming}
      onClick={() => setAddressOpen(true)}
    >
      <ConnectedAddress account={account} />
    </button>
    {addressOpen && account && (
      <WalletAddressPicker
        value={account}
        onClose={() => setAddressOpen(false)}
        onSelect={(picked) => {
          if (isSameAccount(account, picked)) return;
          switchConnection(async () => {
            await wallet.setSiteAccount({
              origin: site.origin,
              account: picked,
            });
          });
        }}
      />
    )}
  </>
) : (
  <span>{t('page.terminal.settings.followCurrent')}</span>
);
```

`WalletAddressPicker` 只接收 `value`、`onClose` 和 `onSelect`，三项都必填。账户类型从 `@/background/service/preference` 导入。

## 从业务列表选择地址

[Gas Account 提现](../../pages/More/GasAccount/Withdraw.tsx) 先匹配本地账户，过滤无额度的接收地址，再按可提现额度降序排列。只有更换接收地址时才重置网络。

```tsx
import { AddressPicker } from '@/ui/terminal/components/AddressPicker';

// 在表单中渲染 {addressPicker}
const addressPicker = picker === 'address' && (
  <AddressPicker
    title={t('page.gasAccount.withdrawPopup.selectRecipientAddress')}
    options={destinations.map((item) => ({
      account: item.account,
      detail: usd(item.total_withdraw_limit),
    }))}
    value={destination?.account}
    onClose={() => setPicker(undefined)}
    onSelect={(next) => {
      if (next.address === destination?.account.address) return;
      setRecipient(next.address);
      setNetwork('');
    }}
  />
);
```

### AddressPicker 参数

| 参数         | 类型                                                   | 用法                                                     |
| ------------ | ------------------------------------------------------ | -------------------------------------------------------- |
| `title`      | `string`                                               | 弹窗标题，传入翻译后的文本                               |
| `options`    | `{ account: Account; detail?: React.ReactNode }[]`     | 每个账户传一项，默认行显示账户图标、名称和可选的右侧内容 |
| `value?`     | `Account`                                              | 当前选中账户，省略时不高亮任何行                         |
| `loading?`   | `boolean`                                              | 无匹配行时显示加载提示，已有匹配行仍然可选               |
| `onClose`    | `() => void`                                           | 清除页面的打开状态                                       |
| `onSelect`   | `(account: Account) => void`                           | 用户选中一行后执行，点击当前行也会触发                   |
| `renderRow?` | `({ account, selected, onSelect }) => React.ReactNode` | 替换整行，传入后由自定义行负责展示所有内容               |

## 在按钮下展开菜单

[终端顶部地址切换](../../layout/AddressSwitcher.tsx) 使用钱包列表。传入当前账户和回调，组件自行管理菜单的展开和关闭。

```tsx
import { AddressMenu } from '@/ui/terminal/components/AddressPicker/AddressMenu';

<AddressMenu account={currentAccount} onSelect={switchTo} disabled={busy} />;
```

[Gas Account 切换](../../pages/More/GasAccount/AccountSwitcher.tsx) 使用 `menu` 传入独立列表。每行的 `account` 是登录账户，`balance` 是页面格式化后的 Gas 余额。页面通过 `onOpen` 刷新列表，并提供 `label`、`balanceLabel`、`triggerFallback` 三个文案。

## 弹窗交互与接入注意事项

- 打开时聚焦搜索框。搜索匹配地址和备注（`alianName`），忽略关键词首尾空格和大小写。选中态通过 `isSameAccount` 比对地址、`type` 和 `brandName`。
- 用 ↑ / ↓ 移动焦点，按 Enter 选中聚焦的行。选择后先完成关闭动画，再依次调用 `onClose` 和 `onSelect`。按 Esc、点击遮罩或关闭按钮只触发 `onClose`。
- 自定义行可参考 [AddressRow](./AddressRow.tsx)。返回 `<li>`，主按钮加 `data-option`，点击时调用行参数里的 `onSelect(account)`，让弹窗处理关闭顺序。复制、置顶等辅助按钮独立放置，保留 Tab 导航。
- 锁定钱包、切换账户或网络导致当前选择失效时，页面应卸载弹窗并清空待确认的选择。卸载会取消等待关闭动画的回调。提交前由业务层重新校验会话、权限和额度。
