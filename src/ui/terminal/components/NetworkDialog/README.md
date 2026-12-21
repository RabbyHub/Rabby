# 终端链选择组件

| 使用场景                         | 组件                                          | 页面负责的部分                     |
| -------------------------------- | --------------------------------------------- | ---------------------------------- |
| 展示当前网络，点击后打开网络列表 | [NetworkSwitcher](./NetworkSwitcher.tsx)      | 提供当前网络和地址，处理切换结果   |
| 页面已有触发按钮，只需要网络弹窗 | [NetworkDialog](./index.tsx)                  | 控制弹窗挂载、选中值和回调         |
| 只允许选择业务指定的网络         | [SelectorDialog](../SelectorDialog/index.tsx) | 提供候选网络、排序、限额和禁用规则 |

## 在 Dapp 页面切换网络

[Dapp 页面](../../pages/Dapps/SiteSwitch.tsx) 和 [Connected Dapps](../../pages/More/ConnectedSites/index.tsx) 使用同一个按钮。按钮会展示网络图标和名称，在弹窗关闭时恢复焦点。

```tsx
import { NetworkSwitcher } from '@/ui/terminal/components/NetworkDialog/NetworkSwitcher';

<NetworkSwitcher
  chainEnum={chainEnum}
  address={account.address}
  disabled={busy}
  onSelect={selectChain}
/>;
```

- `chainEnum` 必填，传 `Chain['enum']`。组件按它查找当前网络，找不到时显示枚举值。
- `address` 可选，传入该 Dapp 实际使用的地址，用于按资产余额排序。启用独立地址后，该地址可能与钱包主地址不同。
- `disabled` 可选，设为 `true` 时禁用触发按钮。
- `onSelect(chain: Chain)` 必填。点击当前网络也会触发，调用方应先比较 `chain.enum` 和当前值。

选择组件只返回所选网络。实际切链由页面处理，包括拒绝旧网络的待审批请求、检查连接状态、写入新网络和刷新页面。可参考 [useDappSite](../../pages/Dapps/useDappSite.ts) 和 [useSetDappNetwork](../../hooks/useSetDappNetwork.ts)。

## 单独使用网络弹窗

下面的示例仅更新页面筛选条件。要切换 Dapp 连接的网络，请使用页面已有的切链回调。

```tsx
import { useState } from 'react';
import type { Chain } from '@/types/chain';
import { NetworkDialog } from '@/ui/terminal/components/NetworkDialog';

// 页面组件内
const [open, setOpen] = useState(false);
const [network, setNetwork] = useState<Chain['enum']>();

return (
  <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {t('page.terminal.network.title')}
    </button>
    {open && (
      <NetworkDialog
        value={network}
        address={account?.address}
        onClose={() => setOpen(false)}
        onSelect={(chain) => setNetwork(chain.enum)}
      />
    )}
  </>
);
```

| 常用参数   | 类型                     | 说明                                       |
| ---------- | ------------------------ | ------------------------------------------ |
| `value?`   | `string`                 | 当前网络的 `chain.enum`，用于高亮          |
| `address?` | `string`                 | 按余额排序时使用的钱包地址                 |
| `onClose`  | `() => void`             | 关闭后由页面卸载弹窗                       |
| `onSelect` | `(chain: Chain) => void` | 返回完整网络对象，类型来自 `@/types/chain` |

### 资产页的全部网络筛选

[资产持仓列表](../../pages/Assets/components/Holdings/HoldingsCard.tsx) 通过以下可选参数复用同一个弹窗。

- `allowAll` 默认为 `false`。启用后，列表顶部会提供「全部网络」，此时 `value={undefined}` 表示选中全部。
- `onSelectAll` 处理「全部网络」的选择。弹窗关闭后只触发这个回调，页面可调用 `onSelectChainEnum(undefined)` 清除筛选。选择单条链仍走 `onSelect`。
- `defaultSortMode` 指定打开时的排序方式。默认值为 `'popularity'`，资产页传 `'balance'`。
- `balancesMap` 的类型为 `Map<string, number>`，键是 `chain.serverId`，值是该链资产的美元价值。传入后弹窗直接使用这份数据，跳过内部余额查询。

### 搜索、排序和关闭

- 列表展示主网。搜索忽略首尾空格和大小写，按网络名称包含匹配、十进制链 ID 前缀匹配。原生代币符号也参与匹配，输入框只提示网络名称和链 ID。
- 热门排序先展示置顶网络，再按网络排名和名称排列。置顶操作会更新钱包偏好，弹窗保持打开。余额排序按各链的美元资产价值降序排列。
- 弹窗打开时聚焦搜索框，用 ↑ / ↓ 移动焦点，按 Enter 选择。选中后等待关闭动画结束，先执行 `onClose`，再执行 `onSelect`。按 Esc、点击遮罩或关闭按钮只执行 `onClose`。

## 受限网络列表

[Gas Account 提现](../../pages/More/GasAccount/Withdraw.tsx) 的 `WithdrawNetworkPicker` 使用通用 `SelectorDialog`。候选项来自当前接收地址的提现网络列表，按提现限额降序排列，限额为零的行禁用。更换接收地址时，页面重置已选网络。

接入时注意区分三个字段。弹窗用 `chain.enum` 标记选中项，用户搜索的是数字 `chain.id`，提现接口使用服务端标识 `chain_id`，对应 `chain.serverId`。
