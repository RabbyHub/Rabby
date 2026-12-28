import {
  TestnetChain,
  TestnetChainBase,
} from '@/background/service/customTestnet';
import { useWallet } from '@/ui/utils';
import { updateChainStore } from '@/utils/chain';
import { useMemoizedFn, useMount, useRequest, useSetState } from 'ahooks';
import { Button, message } from 'antd';
import React from 'react';
import { useTranslation } from 'react-i18next';
import IconSuccess from 'ui/assets/success.svg';
import { PageHeader } from 'ui/component';
import { CustomTestnetItem } from './components/CustomTestnetItem';
import { EditCustomTestnetModal } from './components/EditTestnetModal';
import { Emtpy } from './components/Empty';
import { useNavigate, useLocation } from 'react-router';
import { sortBy } from 'lodash';
import clsx from 'clsx';
import { ignoreCancelledError } from '@/ui/utils/cancelledRequest';

type CustomTestnetState = {
  isShowModal: boolean;
  current?: TestnetChainBase | null;
  isEdit: boolean;
};

export const CustomTestnet = ({
  inModal,
  onChange,
}: {
  inModal?: boolean;
  onChange?(): void;
}) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const navigate = useNavigate();
  const location = useLocation();

  const [state, setState] = useSetState<CustomTestnetState>({
    isShowModal: false,
    current: null,
    isEdit: false,
    // Not `as any`: an `any` argument matches ahooks' no-initial-state
    // overload, which types the state as Partial.
    ...(location?.state as Partial<CustomTestnetState> | undefined),
  });

  const handleAddClick = () => {
    const next = {
      isShowModal: true,
      current: null,
      isEdit: false,
    };
    setState(next);
    if (!inModal) {
      wallet.setPageStateCache({
        path: '/custom-testnet',
        states: {
          ...next,
        },
      });
    }
  };

  const { data: list, runAsync: runGetCustomTestnetList } = useRequest(
    async () => {
      const res = await wallet.getCustomTestnetList();
      return sortBy(res, 'name');
    }
  );

  const handleConfirm = useMemoizedFn(async () => {
    setState({
      isShowModal: false,
      current: null,
      isEdit: false,
    });
    const list = await runGetCustomTestnetList();
    onChange?.();
    updateChainStore({
      testnetList: list,
    });
    wallet.clearPageStateCache();
  });

  const handleRemoveClick = useMemoizedFn(async (item: TestnetChain) => {
    await wallet.removeCustomTestnet(item.id);
    message.success({
      duration: 0.5,
      icon: <i />,
      content: (
        <div>
          <div className="flex gap-4 mb-4">
            <img src={IconSuccess} alt="" />
            {t('global.Deleted')}
          </div>
        </div>
      ),
    });
    const list = await runGetCustomTestnetList();
    onChange?.();
    updateChainStore({
      testnetList: list,
    });
  });

  const handleEditClick = useMemoizedFn(async (item: TestnetChain) => {
    const next = {
      isShowModal: true,
      current: item,
      isEdit: true,
    };
    setState(next);
    if (!inModal) {
      wallet.setPageStateCache({
        path: '/custom-testnet',
        states: {
          ...next,
        },
      });
    }
  });

  useMount(async () => {
    const cache = await wallet.getPageStateCache();
    if (cache?.path === location.pathname) {
      setState({
        ...(cache.states as any),
      });
    }
  });

  return (
    <div
      className={clsx(
        'relative flex flex-col bg-r-neutral-bg-2 overflow-auto',
        // h-full and h-[600px] together leave the winner to CSS order
        inModal ? 'h-[600px]' : 'h-full'
      )}
    >
      <PageHeader
        className="pt-[24px] mx-[20px] mb-16"
        canBack={false}
        closeable={!inModal}
        onClose={() => {
          if (window.history.length > 1) {
            navigate(-1);
          } else {
            navigate('/', { replace: true });
          }
        }}
      >
        {t('page.customTestnet.title')}
      </PageHeader>
      <p className="text-r-neutral-body text-[13px] text-center leading-[16px] mb-20 px-20">
        {t('page.customTestnet.desc')}
      </p>
      {!list?.length ? (
        <Emtpy description={t('page.customTestnet.empty')} />
      ) : (
        <div className="flex flex-col gap-[12px] px-[20px] flex-1 overflow-auto pb-[12px]">
          {list?.map((item) => (
            <CustomTestnetItem
              item={item as any}
              key={item.id}
              className="bg-r-neutral-card1"
              onEdit={handleEditClick}
              onRemove={(item) => {
                handleRemoveClick(item).catch(ignoreCancelledError);
              }}
              editable
            />
          ))}
        </div>
      )}
      <div className="border-t-[0.5px] border-t-r-neutral-line py-18 px-20 flex justify-center">
        <Button
          size="large"
          type="primary"
          className="h-[44px]"
          block
          onClick={handleAddClick}
        >
          {t('page.customTestnet.add')}
        </Button>
      </div>
      <EditCustomTestnetModal
        visible={state.isShowModal}
        data={state.current}
        isEdit={state.isEdit}
        onCancel={() => {
          setState({
            isShowModal: false,
            current: null,
            isEdit: false,
          });
          wallet.clearPageStateCache();
        }}
        onChange={(values) => {
          wallet.setPageStateCache({
            path: '/custom-testnet',
            states: {
              ...state,
              current: values,
            },
          });
        }}
        onConfirm={() => {
          handleConfirm().catch(ignoreCancelledError);
        }}
      />
    </div>
  );
};
