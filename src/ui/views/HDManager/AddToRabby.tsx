import React from 'react';
import RcSwitch from '@rc-component/switch';
import { ReactComponent as RabbySVG } from 'ui/assets/ledger/rabby.svg';
import { ReactComponent as RabbyGraySVG } from 'ui/assets/ledger/rabby-gray.svg';
import { ReactComponent as LoadingSVG } from '@/ui/assets/swap/loading.svg';

interface Props {
  onChange?: (value: boolean) => Promise<void>;
  checked?: boolean;
}
export const AddToRabby: React.FC<Props> = ({ checked, onChange }) => {
  const [locked, setLocked] = React.useState(false);

  const handleOnChange = React.useCallback(
    async (value: boolean) => {
      setLocked(true);
      try {
        await onChange?.(value);
      } finally {
        setLocked(false);
      }
    },
    [onChange]
  );
  return (
    <RcSwitch
      disabled={locked}
      onChange={handleOnChange}
      prefixCls="ant-switch"
      className="AddToRabby rabby-switch-root"
      checked={checked}
      loadingIcon={
        <div className="ant-switch-handle rabby-switch-indicator">
          {locked ? (
            <LoadingSVG className="icon-loading animate-spin" />
          ) : checked ? (
            <RabbySVG className="icon" />
          ) : (
            <RabbyGraySVG className="icon" />
          )}
        </div>
      }
    />
  );
};
