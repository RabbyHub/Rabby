import { ExplainTxResponse } from '@/background/service/openapi';
import { Tabs } from 'antd';
import React from 'react';
import { Popup } from 'ui/component';
interface ContentProps {
  abi?: ExplainTxResponse['abi_str'];
  raw: Record<string, string | number>;
}

const stringify = (val: any) => {
  try {
    return JSON.stringify(val, null, 4);
  } catch (e) {
    console.error(e);
  }
};

const Content = ({ abi, raw }: ContentProps) => {
  return (
    <Tabs
      defaultActiveKey="raw"
      items={[
        ...(raw
          ? [{ key: 'raw', label: 'DATA', children: stringify(raw) }]
          : []),
        ...(abi ? [{ key: 'abi', label: 'ABI', children: abi }] : []),
        ...(raw?.data && raw.data !== '0x'
          ? [{ key: 'hex', label: 'HEX', children: raw.data }]
          : []),
      ]}
    />
  );
};

const ViewRawModal = () => {
  return null;
};

ViewRawModal.open = ({ raw, abi }: ContentProps) => {
  Popup.info({
    isNew: true,
    closable: true,
    size: 520,
    content: <Content raw={raw} abi={abi} />,
    className: 'view-raw-detail',
  });
};

export default ViewRawModal;
