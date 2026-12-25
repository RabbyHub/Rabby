import { TestnetChainBase } from '@/background/service/customTestnet';
import { CustomTestnetForm } from '@/ui/views/CustomTestnet/components/CustomTestnetForm';
import { useRequest } from 'ahooks';
import { isCancelledError } from '@/ui/utils/cancelledRequest';
import { Button } from 'antd';
import { useForm } from 'antd/es/form/Form';
import clsx from 'clsx';
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { bindApproval, useApproval, useWallet } from 'ui/utils';
import { AddEthereumChainParams } from './type';

interface AddChainProps {
  data: AddEthereumChainParams[];
  session: {
    origin: string;
    icon: string;
    name: string;
  };
}

const AddChain = ({
  params,
  approvalId,
}: {
  params: AddChainProps;
  approvalId?: string;
}) => {
  const wallet = useWallet();
  const [, resolveApproval, rejectApproval] = useApproval(
    bindApproval(approvalId, 'AddChain')
  );
  const { t } = useTranslation();

  const { data } = params;
  const [addChainParams] = data;

  const [form] = useForm<TestnetChainBase>();
  useEffect(() => {
    form.setFieldsValue({
      id: +addChainParams.chainId,
      name: addChainParams.chainName,
      rpcUrl: addChainParams.rpcUrls?.[0],
      nativeTokenSymbol: addChainParams.nativeCurrency?.symbol,
      scanLink: addChainParams.blockExplorerUrls?.[0],
    });
  }, [form, addChainParams]);

  const { loading, runAsync: runAddChain } = useRequest(
    async () => {
      const values = form.getFieldsValue();

      const res = await wallet.addCustomTestnetFromApproval(values, {
        id: approvalId!,
        component: 'AddChain',
      });
      if ('error' in res) {
        form.setFields([
          {
            name: res.error.key as keyof TestnetChainBase,
            errors: [res.error.message],
          },
        ]);
        return false;
      }
      return true;
    },
    {
      manual: true,
    }
  );

  const handleConfirm = async () => {
    try {
      await form.validateFields();
    } catch {
      // The form shows the error; the approval stays pending.
      return;
    }
    let added: boolean;
    try {
      added = await runAddChain();
    } catch (error) {
      // Dropped mid-request (the approval unmounted, or a second click took
      // over): leave the approval to whoever is still handling it.
      if (error?.code === 4001 || isCancelledError(error)) return;
      throw error;
    }
    // The form shows the RPC error; the approval stays pending.
    if (!added) return;
    resolveApproval();
  };

  return (
    <div className="h-[100vh] relative flex flex-col ">
      <div className="p-[20px] text-center bg-r-blue-default text-r-neutral-title2 text-[20px] leading-[24px] font-medium">
        {t('page.addChain.title')}
      </div>
      <div className="p-[20px] flex-1 overflow-auto">
        <div className="text-center text-r-neutral-body text-[13px] leading-[16px] mb-[20px] p-[10px] bg-r-neutral-card2 rounded-[6px]">
          {t('page.addChain.desc')}
        </div>
        <CustomTestnetForm form={form} idDisabled />
      </div>
      <div
        className={clsx(
          'flex items-center px-[20px] py-[18px] gap-[16px]',
          // 'absolute left-0 right-0 bottom-0',
          'bg-r-neutral-bg1 border-t-[0.5px] border-t-rabby-neutral-line'
        )}
      >
        <Button
          type="primary"
          size="large"
          ghost
          className="rabby-btn-ghost w-[172px]"
          onClick={() => rejectApproval()}
        >
          {t('global.cancelButton')}
        </Button>

        <Button
          type="primary"
          className="w-[172px]"
          size="large"
          loading={loading}
          onClick={handleConfirm}
        >
          {t('global.addButton')}
        </Button>
      </div>
    </div>
  );
};

export default AddChain;
