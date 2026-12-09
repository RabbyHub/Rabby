import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { Account } from '@/background/service/preference';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sleep, useWallet } from '@/ui/utils';
import {
  destroyPerpsSDK,
  getPerpsSDK,
  applyPerpsSigner,
  isSelfSignPerpsAccount,
  initPerpsAgentAccount,
} from '../sdkManager';
import { waitForInitialWsData, checkSelfSignBuilderFee } from '../utils';
import { capturePerpsError } from '../sentry';
import {
  Abstraction,
  UserAbstractionResp,
} from '@rabby-wallet/hyperliquid-sdk';
import {
  PERPS_AGENT_NAME,
  PERPS_BUILD_FEE,
  PERPS_BUILD_FEE_RECEIVE_ADDRESS,
  PERPS_REFERENCE_CODE,
  DELETE_AGENT_EMPTY_ADDRESS,
  HYPE_EVM_BRIDGE_ADDRESS_MAP,
  HYPE_SEND_ASSET_TOKEN_MAP,
  PerpsQuoteAsset,
} from '../constants';
import { isSameAddress } from '@/ui/utils';
import { findAccountByPriority } from '@/utils/account';
import { KEYRING_CLASS, KEYRING_TYPE } from '@/constant';
import { useInterval, useMemoizedFn } from 'ahooks';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { message, Modal } from 'antd';
import { MiniTypedData } from '../../Approval/components/MiniSignTypedData/useTypedDataTask';
import {
  supportedDirectSign,
  useStartDirectSigning,
} from '@/ui/hooks/useMiniApprovalDirectSign';
import { create, maxBy, minBy } from 'lodash';
import { useEnterPassphraseModal } from '@/ui/hooks/useEnterPassphraseModal';
import { typedDataSignatureStore } from '@/ui/component/MiniSignV2';
import { useShallow } from 'zustand/react/shallow';
type SignActionType = 'approveAgent' | 'approveBuilderFee';

interface SignAction {
  action: any;
  type: SignActionType;
  signature: string;
}

// Module-level coordination shared across all usePerpsState callers in the
// same window so concurrent init/login/approve flows cannot overwrite an
// in-flight agent wallet while hardware signing is pending.
let isHandlingApproveStatus = false;
let approvingAccountAddress: string | null = null;
let approveFlowVersion = 0;

export const usePerpsInitial = () => {
  const dispatch = useRabbyDispatch();
  const wallet = useWallet();
  const { accountsList } = useRabbySelector(
    useShallow((s) => ({
      accountsList: s.accountToDisplay.accountsList,
    }))
  );
  const perpsState = useRabbySelector((state) => state.perps);
  const {
    isInitialized,
    currentPerpsAccount,
    isLogin,
    accountSummary,
  } = perpsState;

  const safeCheckBuilderFee = useMemoizedFn(async () => {
    try {
      const sdk = getPerpsSDK();
      const res = await sdk.info.getMaxBuilderFee(
        PERPS_BUILD_FEE_RECEIVE_ADDRESS
      );
      if (!res && currentPerpsAccount?.address) {
        logout(currentPerpsAccount?.address);
        wallet.createPerpsAgentWallet(currentPerpsAccount?.address);
        console.error('Failed to set builder fee');
        capturePerpsError('set builder fee error, no max builder fee', null, {
          accountType: currentPerpsAccount?.type,
        });
      }
    } catch (error) {
      console.error('Failed to set builder fee:', error);
    }
  });

  const logout = useMemoizedFn((address: string) => {
    dispatch.perps.logout();
    wallet.setPerpsCurrentAccount(null);
    wallet.setSendApproveAfterDeposit(address, []);
  });

  const positionAndOpenOrders = useMemo(() => {
    if (!perpsState.clearinghouseState || !perpsState.openOrders) {
      return [];
    }

    return perpsState.clearinghouseState.assetPositions.map((position) => {
      return {
        ...position,
        openOrders: perpsState.openOrders.filter(
          (item) => item.coin === position.position.coin
        ),
      };
    });
  }, [perpsState.clearinghouseState, perpsState.openOrders]);

  const perpsPositionInfo = useMemo(() => {
    if (
      !isLogin ||
      !positionAndOpenOrders ||
      positionAndOpenOrders.length === 0
    ) {
      return {
        pnl: 0,
        show: false,
      };
    }

    const pnl = positionAndOpenOrders.reduce((acc, order) => {
      return acc + Number(order.position.unrealizedPnl);
    }, 0);

    return {
      pnl,
      show: true,
    };
  }, [positionAndOpenOrders, isLogin]);

  return {
    accountSummary,
    isLogin,
    safeCheckBuilderFee,
    perpsPositionInfo,
    positionAndOpenOrders,
  };
};

export const usePerpsState = ({
  setDeleteAgentModalVisible,
}: {
  setDeleteAgentModalVisible?: (visible: boolean) => void;
}) => {
  const dispatch = useRabbyDispatch();

  const deleteAgentCbRef = useRef<(() => Promise<void>) | null>(null);

  const perpsState = useRabbySelector((state) => state.perps);
  const {
    isInitialized,
    currentPerpsAccount,
    isLogin,
    hasPermission,
    accountNeedApproveAgent,
    accountNeedApproveBuilderFee,
  } = perpsState;

  const wallet = useWallet();

  const judgeIsUserAgentIsExpired = useMemoizedFn(
    async (errorMessage: string) => {
      const masterAddress = currentPerpsAccount?.address;
      if (!masterAddress) {
        return false;
      }
      // self-sign master signs its own orders — there is no agent to expire.
      if (isSelfSignPerpsAccount(currentPerpsAccount?.type)) {
        return false;
      }

      const agentWalletPreference = await wallet.getAgentWalletPreference(
        masterAddress
      );
      const agentAddress = agentWalletPreference?.agentAddress;
      if (agentAddress && errorMessage.includes(agentAddress)) {
        console.warn('handle action agent is expired, logout');
        message.error({
          // className: 'toast-message-2025-center',
          duration: 1.5,
          content: 'Agent is expired, please login again',
        });
        dispatch.perps.setAccountNeedApproveAgent(true);
        return true;
      }
    }
  );

  const handleDeleteAgent = useMemoizedFn(async () => {
    if (deleteAgentCbRef.current) {
      try {
        await deleteAgentCbRef.current();
      } catch (error) {
        message.error({
          // className: 'toast-message-2025-center',
          duration: 1.5,
          content: error.message || 'Delete agent failed',
        });
      }
      deleteAgentCbRef.current = null;
    }
  });

  const checkExtraAgent = useMemoizedFn(
    async (account, agentAddress: string) => {
      // self-sign: master signs its own orders, there is no agent to expire.
      if (
        isSelfSignPerpsAccount(account.type) ||
        account.type === KEYRING_CLASS.WATCH
      ) {
        return { isExpired: false };
      }
      const sdk = getPerpsSDK();
      const extraAgents = await sdk.info.extraAgents(account.address);
      const item = extraAgents.find((agent) =>
        isSameAddress(agent.address, agentAddress)
      );
      if (!item) {
        const existAgentName = extraAgents.find(
          (agent) => agent.name === PERPS_AGENT_NAME
        );
        if (!existAgentName && extraAgents.length >= 3) {
          // 超过3个，需要删除一个
          deleteAgentCbRef.current = async () => {
            const deleteItem = minBy(extraAgents, (agent) => agent.validUntil);
            if (deleteItem) {
              initPerpsAgentAccount(
                account.address,
                DELETE_AGENT_EMPTY_ADDRESS,
                DELETE_AGENT_EMPTY_ADDRESS,
                deleteItem.name
              );
              const action = sdk.exchange?.prepareApproveAgent();
              const signActions: SignAction[] = [
                {
                  action,
                  type: 'approveAgent',
                  signature: '',
                },
              ];
              await executeSignatures(signActions, account);
              const res = await sdk.exchange?.sendApproveAgent({
                action: action?.message,
                nonce: action?.nonce || 0,
                signature: signActions[0].signature,
              });
              console.log('deleteAgent res', res);
            }
          };
          setDeleteAgentModalVisible?.(true);
          return {
            needDelete: true,
            isExpired: true,
          };
        }
        return {
          isExpired: true,
        };
      }

      const expiredAt = item?.validUntil;
      const oneDayAfter = Date.now() + 24 * 60 * 60 * 1000;
      const isExpired = expiredAt ? expiredAt < oneDayAfter : true;
      return {
        isExpired,
      };
    }
  );

  const checkBuilderFee = useMemoizedFn(async (address) => {
    try {
      const sdk = getPerpsSDK();
      const res = await sdk.info.getMaxBuilderFee(
        PERPS_BUILD_FEE_RECEIVE_ADDRESS
      );
      if (!res) {
        dispatch.perps.setAccountNeedApproveBuilderFee(true);
        console.error('Failed to set builder fee');
        capturePerpsError('set builder fee error, no max builder fee', null);
      }
    } catch (error) {
      console.error('Failed to set builder fee:', error);
    }
  });

  const prepareSignActions = useMemoizedFn(
    async (): Promise<SignAction[]> => {
      const sdk = getPerpsSDK();

      const signActions: SignAction[] = [
        {
          action: sdk.exchange?.prepareApproveAgent(),
          type: 'approveAgent',
          signature: '',
        },
      ];

      const maxFee = await sdk.info.getMaxBuilderFee(
        PERPS_BUILD_FEE_RECEIVE_ADDRESS
      );
      if (!maxFee) {
        const buildAction = sdk.exchange?.prepareApproveBuilderFee({
          builder: PERPS_BUILD_FEE_RECEIVE_ADDRESS,
        });
        signActions.push({
          action: buildAction,
          type: 'approveBuilderFee',
          signature: '',
        });
      }

      return signActions;
    }
  );

  const executeSignTypedData = useMemoizedFn(
    async (actions: any[], account: Account) => {
      if (!actions || actions.length === 0) {
        throw new Error('no signature, try later');
      }

      let result: string[] = [];
      // await dispatch.account.changeAccountAsync(account);

      if (supportedDirectSign(account.type)) {
        const isLocalWallet =
          account.type === KEYRING_TYPE.SimpleKeyring ||
          account.type === KEYRING_TYPE.HdKeyring;
        typedDataSignatureStore.close();
        result = await typedDataSignatureStore.start(
          {
            txs: actions.map((item) => {
              return {
                data: item,
                from: account.address,
                version: 'V4',
              };
            }),
            config: {
              account: account,
              mode: isLocalWallet ? undefined : 'UI',
            },
            wallet,
          },
          {}
        );
        typedDataSignatureStore.close();
      } else {
        result = await Promise.all(
          actions.map((actionObj) =>
            wallet.sendRequest<string>(
              {
                method: 'eth_signTypedDataV4',
                params: [account.address, JSON.stringify(actionObj)],
              },
              {
                account,
              }
            )
          )
        );
      }
      return result;
    }
  );

  const executeSignatures = useMemoizedFn(
    async (signActions: SignAction[], account: Account): Promise<void> => {
      const result = await executeSignTypedData(
        signActions.map((item) => item.action),
        account
      );
      signActions.forEach((item, idx) => {
        item.signature = result[idx];
      });
    }
  );

  // useEffect(() => {
  //   if (
  //     perpsState.accountSummary?.withdrawable &&
  //     Number(perpsState.accountSummary.withdrawable) > 0 &&
  //     currentPerpsAccount?.address &&
  //     perpsState.approveSignatures.length > 0
  //   ) {
  //     const directSendApprove = async () => {
  //       const data = perpsState.approveSignatures;
  //       dispatch.perps.setApproveSignatures([]);
  //       await handleDirectApprove(data);
  //       wallet.setSendApproveAfterDeposit(currentPerpsAccount.address, []);
  //     };
  //     directSendApprove();
  //   }
  // }, [perpsState.accountSummary]);

  const handleSafeSetReference = useCallback(async () => {
    try {
      const sdk = getPerpsSDK();
      const res = await sdk.exchange?.setReferrer(PERPS_REFERENCE_CODE);
      console.log('setReference res', res);
    } catch (e) {
      console.log('Failed to set reference:', e);
    }
  }, []);

  const handleSafeSetUnifiedAccount = useMemoizedFn(async () => {
    try {
      const sdk = getPerpsSDK();
      await sdk.exchange?.agentSetAbstraction(Abstraction.UNIFIED_ACCOUNT);
      // Only refresh on success — refreshing after a failure shows stale
      // state as if the operation succeeded.
      setTimeout(() => {
        // empty address makes perps sdk use current address
        dispatch.perps.fetchUserAbstraction('');
      }, 100);
    } catch (e: any) {
      console.log('Failed to agentSetAbstraction:', e);
    }
  });

  const handleDirectApprove = useCallback(
    async (
      signActions: SignAction[]
    ): Promise<{
      succeededTypes: SignActionType[];
      errors: { type: SignActionType; error: unknown }[];
    }> => {
      const sdk = getPerpsSDK();

      const settled = await Promise.allSettled(
        signActions.map(async (actionObj) => {
          const { action, type, signature } = actionObj;

          if (type === 'approveAgent') {
            const res = await sdk.exchange?.sendApproveAgent({
              action: action?.message,
              nonce: action?.nonce || 0,
              signature,
            });
            console.log('sendApproveAgentRes', res);
            return { type, res };
          } else if (type === 'approveBuilderFee') {
            const res = await sdk.exchange?.sendApproveBuilderFee({
              action: action?.message,
              nonce: action?.nonce || 0,
              signature: signature || '',
            });
            console.log('sendApproveBuilderFeeRes', res);
            return { type, res };
          }
          return { type, res: undefined };
        })
      );

      const succeededTypes: SignActionType[] = [];
      const errors: { type: SignActionType; error: unknown }[] = [];

      settled.forEach((result, idx) => {
        const type = signActions[idx].type;
        if (result.status === 'fulfilled') {
          succeededTypes.push(type);
        } else {
          errors.push({ type, error: result.reason });
        }
      });

      if (errors.length === 0) {
        // wait 100ms for backend to process approve, then setUnifiedAccount
        await sleep(100);
        handleSafeSetUnifiedAccount();
        setTimeout(() => {
          handleSafeSetReference();
        }, 100);
      }

      return { succeededTypes, errors };
    },
    [handleSafeSetReference, handleSafeSetUnifiedAccount]
  );

  const ensureLoginApproveSign = useMemoizedFn(
    async (account: Account, agentAddress: string) => {
      const flowVersion = approveFlowVersion;
      const isStale = () =>
        flowVersion !== approveFlowVersion || isHandlingApproveStatus;
      try {
        // self-sign has no agent; builder fee handled in login.
        if (isSelfSignPerpsAccount(account.type) || isStale()) {
          return;
        }
        const sdk = getPerpsSDK();

        const signActions: SignAction[] = [];

        const [checkResult, maxFee] = await Promise.all([
          checkExtraAgent(account, agentAddress),
          sdk.info.getMaxBuilderFee(PERPS_BUILD_FEE_RECEIVE_ADDRESS),
        ]);
        if (isStale()) {
          return;
        }
        if (checkResult.needDelete) {
          // 需要删除agent，且重新approve agent和builder fee
          dispatch.perps.setAccountNeedApproveAgent(true);
          !maxFee && dispatch.perps.setAccountNeedApproveBuilderFee(true);
          return;
        }

        if (checkResult.isExpired) {
          const {
            agentAddress: newAgentAddress,
            vault,
          } = await wallet.createPerpsAgentWallet(account.address);
          if (isStale()) {
            return;
          }
          sdk.initOrUpdateAgent(vault, newAgentAddress, PERPS_AGENT_NAME);
          signActions.push({
            action: sdk.exchange?.prepareApproveAgent(),
            type: 'approveAgent',
            signature: '',
          });
        }

        if (!maxFee) {
          const buildAction = sdk.exchange?.prepareApproveBuilderFee({
            builder: PERPS_BUILD_FEE_RECEIVE_ADDRESS,
          });
          signActions.push({
            action: buildAction,
            type: 'approveBuilderFee',
            signature: '',
          });
        }

        if (isStale()) {
          return;
        }

        if (signActions.length === 0) {
          dispatch.perps.setAccountNeedApproveAgent(false);
          dispatch.perps.setAccountNeedApproveBuilderFee(false);
          return;
        }

        if (
          account.type === KEYRING_CLASS.PRIVATE_KEY ||
          account.type === KEYRING_CLASS.MNEMONIC
        ) {
          for (const actionObj of signActions) {
            let signature = '';

            signature = await wallet.signTypedData(
              account.type,
              account.address,
              actionObj.action,
              { version: 'V4' }
            );
            actionObj.signature = signature;
          }
          const { errors } = await handleDirectApprove(signActions);
          if (errors.length > 0) {
            throw errors[0].error;
          }
          dispatch.perps.setAccountNeedApproveAgent(false);
          dispatch.perps.setAccountNeedApproveBuilderFee(false);
        } else {
          let needApproveAgent = false;
          let needApproveBuilderFee = false;
          signActions.forEach((item) => {
            if (item.type === 'approveAgent') {
              needApproveAgent = true;
            } else if (item.type === 'approveBuilderFee') {
              needApproveBuilderFee = true;
            }
          });
          dispatch.perps.setAccountNeedApproveAgent(needApproveAgent);
          dispatch.perps.setAccountNeedApproveBuilderFee(needApproveBuilderFee);
        }
      } catch (e) {
        if (isStale()) {
          return;
        }
        // showToast(String(e), 'error');
        dispatch.perps.setAccountNeedApproveAgent(true);
        dispatch.perps.setAccountNeedApproveBuilderFee(true);
        capturePerpsError('ensure login approve sign failed', e, {
          accountType: account.type,
        });
      }
    }
  );

  const handleActionApproveStatus = useMemoizedFn(async () => {
    if (!currentPerpsAccount) {
        const error = new Error('No currentPerpsAccount');
        console.error('Failed to handle action approve status:', error);
        message.error(error.message);
        capturePerpsError('failed to handle action approve status', error, {
          accountType: undefined,
        });
        throw error;
      }

      const isSelfSign = isSelfSignPerpsAccount(currentPerpsAccount.type);
      const needsApproveAgent = accountNeedApproveAgent && !isSelfSign;
      const needsApproveBuilderFee = accountNeedApproveBuilderFee;

      if (!needsApproveAgent && !needsApproveBuilderFee) {
        // self-sign never needs approveAgent; clear any stale flag.
        if (isSelfSign && accountNeedApproveAgent) {
          dispatch.perps.setAccountNeedApproveAgent(false);
        }
        return;
      }

      if (isHandlingApproveStatus) {
        const error = new Error('Already handling approve status');
        console.error('Failed to handle action approve status:', error);
        message.error(error.message);
        throw error;
      }

      isHandlingApproveStatus = true;
      approvingAccountAddress = currentPerpsAccount.address;
      try {
        const targetAccountAddress = currentPerpsAccount.address;
        const signActions: SignAction[] = [];
        const sdk = getPerpsSDK();
        let signedAgentAddress = '';

        approveFlowVersion += 1;
        const approveVersion = approveFlowVersion;

        // self-sign master is its own signer — never approveAgent.
        if (needsApproveAgent) {
          // Sync SDK with the latest stored agent before preparing signing
          // data so the user does not sign an already-replaced agent address.
          const storedAgentWallet = await wallet.getPerpsAgentWallet(
            targetAccountAddress
          );
          if (approveVersion !== approveFlowVersion) {
            return;
          }
          if (
            storedAgentWallet?.vault &&
            storedAgentWallet.preference?.agentAddress
          ) {
            initPerpsAgentAccount(
              targetAccountAddress,
              storedAgentWallet.vault,
              storedAgentWallet.preference.agentAddress
            );
          }
          const approveAgentAction = sdk.exchange?.prepareApproveAgent();
          const rawAgentAddress = approveAgentAction?.message?.agentAddress;
          signedAgentAddress =
            typeof rawAgentAddress === 'string' ? rawAgentAddress : '';
          signActions.push({
            action: approveAgentAction,
            type: 'approveAgent',
            signature: '',
          });
        }

        if (needsApproveBuilderFee) {
          await sleep(10);
          if (approveVersion !== approveFlowVersion) {
            return;
          }
          signActions.push({
            action: sdk.exchange?.prepareApproveBuilderFee({
              builder: PERPS_BUILD_FEE_RECEIVE_ADDRESS,
            }),
            type: 'approveBuilderFee',
            signature: '',
          });
        }

        await executeSignatures(signActions, currentPerpsAccount);
        if (approveVersion !== approveFlowVersion) {
          return;
        }

        if (signedAgentAddress) {
          const latestAgentWallet = await wallet.getPerpsAgentWallet(
            targetAccountAddress
          );
          if (approveVersion !== approveFlowVersion) {
            return;
          }
          const latestAgentAddress =
            latestAgentWallet?.preference?.agentAddress || '';
          if (
            !latestAgentAddress ||
            !isSameAddress(latestAgentAddress, signedAgentAddress)
          ) {
            if (latestAgentWallet && latestAgentAddress) {
              initPerpsAgentAccount(
                targetAccountAddress,
                latestAgentWallet.vault,
                latestAgentAddress
              );
            }
            throw new Error(
              'Agent address changed during signing, please retry'
            );
          }
        }

        const { succeededTypes, errors } = await handleDirectApprove(
          signActions
        );
        if (approveVersion === approveFlowVersion) {
          if (succeededTypes.includes('approveAgent')) {
            dispatch.perps.setAccountNeedApproveAgent(false);
          }
          if (succeededTypes.includes('approveBuilderFee')) {
            dispatch.perps.setAccountNeedApproveBuilderFee(false);
          }
        }
        if (errors.length > 0) {
          throw errors[0].error instanceof Error
            ? errors[0].error
            : new Error(String(errors[0].error));
        }
      } catch (error) {
        console.error('Failed to handle action approve status:', error);
        // todo fixme maybe no need show toast in prod
        message.error('message' in error ? error.message : String(error));
        capturePerpsError('failed to handle action approve status', error, {
          accountType: currentPerpsAccount?.type,
        });
        throw error;
      } finally {
        isHandlingApproveStatus = false;
        approvingAccountAddress = null;
      }
  });

  const handleSetLaterApproveStatus = useMemoizedFn(
    (signActions: SignAction[]) => {
      signActions.forEach((action) => {
        if (action.type === 'approveAgent') {
          dispatch.perps.setAccountNeedApproveAgent(true);
        } else if (action.type === 'approveBuilderFee') {
          dispatch.perps.setAccountNeedApproveBuilderFee(true);
        }
      });
    }
  );

  const handleLoginWithSignApprove = useMemoizedFn(async (account: Account) => {
    const { agentAddress, vault } = await wallet.createPerpsAgentWallet(
      account.address
    );
    const sdk = getPerpsSDK();
    initPerpsAgentAccount(account.address, vault, agentAddress);

    const signActions = await prepareSignActions();

    if (
      account.type === KEYRING_CLASS.PRIVATE_KEY ||
      account.type === KEYRING_CLASS.MNEMONIC
    ) {
      let isNeedDepositBeforeApprove = true;
      const info = await sdk.info.getClearingHouseState(account.address);
      if ((Number(info?.marginSummary.accountValue) || 0) > 0) {
        isNeedDepositBeforeApprove = false;
      } else {
        const { role } = await sdk.info.getUserRole();
        isNeedDepositBeforeApprove = role === 'missing';
      }

      if (isNeedDepositBeforeApprove) {
        handleSetLaterApproveStatus(signActions);
      } else {
        await executeSignatures(signActions, account);
        const { errors } = await handleDirectApprove(signActions);
        if (errors.length > 0) {
          throw errors[0].error;
        }
        dispatch.perps.setAccountNeedApproveAgent(false);
        dispatch.perps.setAccountNeedApproveBuilderFee(false);
      }
    } else {
      let needApproveAgent = false;
      let needApproveBuilderFee = false;
      signActions.forEach((item) => {
        if (item.type === 'approveAgent') {
          needApproveAgent = true;
        } else if (item.type === 'approveBuilderFee') {
          needApproveBuilderFee = true;
        }
      });
      dispatch.perps.setAccountNeedApproveAgent(needApproveAgent);
      dispatch.perps.setAccountNeedApproveBuilderFee(needApproveBuilderFee);
    }

    dispatch.perps.setCurrentPerpsAccount(account);
    await dispatch.perps.loginPerpsAccount({
      account,
      isPro: false,
    });
  });

  const login = useMemoizedFn(async (account: Account) => {
    try {
      // Do not overwrite an in-flight agent while the same account is waiting
      // for hardware wallet approval signing.
      if (
        isHandlingApproveStatus &&
        approvingAccountAddress &&
        isSameAddress(approvingAccountAddress, account.address)
      ) {
        return true;
      }
      const sdk = getPerpsSDK();
      // self-sign (pk/mnemonic): no agent — install externalSign, log in, then
      // silently approve the builder fee if missing.
      if (isSelfSignPerpsAccount(account.type)) {
        approveFlowVersion += 1;
        await applyPerpsSigner(account, wallet);
        dispatch.perps.setCurrentPerpsAccount(account);
        await dispatch.perps.loginPerpsAccount({ account, isPro: false });
        dispatch.perps.setAccountNeedApproveAgent(false);
        try {
          const maxFee = await sdk.info.getMaxBuilderFee(
            PERPS_BUILD_FEE_RECEIVE_ADDRESS
          );
          if (maxFee) {
            dispatch.perps.setAccountNeedApproveBuilderFee(false);
          } else {
            const signActions: SignAction[] = [
              {
                action: sdk.exchange?.prepareApproveBuilderFee({
                  builder: PERPS_BUILD_FEE_RECEIVE_ADDRESS,
                }),
                type: 'approveBuilderFee',
                signature: '',
              },
            ];
            signActions[0].signature = await wallet.signTypedData(
              account.type,
              account.address,
              signActions[0].action,
              { version: 'V4' }
            );
            const { errors } = await handleDirectApprove(signActions);
            if (errors.length > 0) {
              throw errors[0].error;
            }
            dispatch.perps.setAccountNeedApproveBuilderFee(false);
          }
        } catch (e) {
          dispatch.perps.setAccountNeedApproveBuilderFee(true);
        }
        dispatch.perps.clearLocalLoadingHistory();
        return true;
      }
      const res = await wallet.getPerpsAgentWallet(account.address);
      const agentAddress = res?.preference?.agentAddress || '';
      const { isExpired, needDelete } = await checkExtraAgent(
        account,
        agentAddress
      );

      if (needDelete) {
        // 先不登录，防止hl服务状态不同步 return
        return false;
      }

      // Check again after async extraAgents query in case signing started.
      if (
        isHandlingApproveStatus &&
        approvingAccountAddress &&
        isSameAddress(approvingAccountAddress, account.address)
      ) {
        return true;
      }

      approveFlowVersion += 1;

      if (res) {
        // 如果存在 agent wallet, 则检查是否过期
        if (!isExpired) {
          initPerpsAgentAccount(
            account.address,
            res.vault,
            res.preference.agentAddress
          );
          // 未到过期时间无需签名直接登录即可
          dispatch.perps.setCurrentPerpsAccount(account);
          await dispatch.perps.loginPerpsAccount({
            account,
            isPro: false,
          });
          dispatch.perps.setAccountNeedApproveAgent(false);
          dispatch.perps.setAccountNeedApproveBuilderFee(false);
          // safeCheckBuilderFee();
          checkBuilderFee(account.address);
        } else {
          // 过期或者没sendApprove过，需要创建新的agent，同时签名
          await handleLoginWithSignApprove(account);
        }
      } else {
        // 不存在agent wallet,，需要创建新的，同时签名
        await handleLoginWithSignApprove(account);
      }
      // todo 重构这里的逻辑
      // 切换账号后，清空本地历史记录，避免数据错乱
      dispatch.perps.clearLocalLoadingHistory();
      return true;
    } catch (error: any) {
      console.error('Failed to login Perps account:', error);
      message.error({
        // className: 'toast-message-2025-center',
        duration: 1.5,
        content: error.message || 'Login failed',
      });
      capturePerpsError('login failed', error, {
        accountType: account.type,
      });
    }
  });

  const logout = useMemoizedFn((address: string) => {
    approveFlowVersion += 1;
    dispatch.perps.logout();
    wallet.setPerpsCurrentAccount(null);
    deleteAgentCbRef.current = null;
    wallet.setSendApproveAfterDeposit(address, []);
  });

  const handleWithdraw = useMemoizedFn(
    async (
      amount: number,
      isHypeWithdraw = false,
      targetAsset: PerpsQuoteAsset = 'USDC'
    ): Promise<boolean> => {
      try {
        console.log('handleWithdraw', amount, isHypeWithdraw, targetAsset);
        const sdk = getPerpsSDK();

        if (!currentPerpsAccount) {
          throw new Error('No currentPerpsAccount address');
        }

        if (!sdk.exchange) {
          throw new Error('Hyperliquid no exchange client');
        }

        const isUnified =
          perpsState.userAbstraction === UserAbstractionResp.unifiedAccount;

        const time = Date.now();
        let res: any;
        if (isHypeWithdraw) {
          const action = sdk.exchange.prepareSendAsset({
            destination: HYPE_EVM_BRIDGE_ADDRESS_MAP[targetAsset],
            amount: amount.toString(),
            token: HYPE_SEND_ASSET_TOKEN_MAP[targetAsset],
            sourceDex: isUnified ? 'spot' : '',
            destinationDex: 'spot',
          });
          console.log('withdraw sendAsset action', action);

          const [signature] = await executeSignTypedData(
            [action],
            currentPerpsAccount
          );

          res = await sdk.exchange.sendSendAsset({
            action: action.message as any,
            nonce: action.nonce || 0,
            signature: signature as string,
          });
        } else {
          const action = sdk.exchange.prepareWithdraw({
            amount: amount.toString(),
            destination: currentPerpsAccount.address,
          });
          console.log('withdraw action', action);

          const [signature] = await executeSignTypedData(
            [action],
            currentPerpsAccount
          );

          console.log('withdraw signature', signature);
          res = await sdk.exchange.sendWithdraw({
            action: action.message as any,
            nonce: action.nonce || 0,
            signature: signature as string,
          });
        }
        console.log('withdraw res', res);
        dispatch.perps.setLocalLoadingHistory([
          {
            // HYPE withdraw goes through `send` ledger update whose server-
            // side timestamp can be a few dozen ms earlier than the client
            // clock, leaving the time-based pending filter unable to clear
            // it. Backdate by 1s to absorb the drift (matches the desktop
            // deposit handler's `Date.now() - 1000` trick).
            time: isHypeWithdraw ? time - 1000 : time,
            hash: res.hash || '',
            type: 'withdraw',
            status: 'pending',
            usdValue: isHypeWithdraw
              ? amount.toString()
              : (amount - 1).toString(),
          },
        ]);
        return true;
      } catch (error) {
        console.error('Failed to withdraw:', error);
        message.error({
          // className: 'toast-message-2025-center',
          duration: 1.5,
          content: error.message || 'Withdraw failed',
        });
        capturePerpsError('withdraw failed', error, {
          accountType: currentPerpsAccount?.type,
          amount,
        });
        return false;
      }
    }
  );

  const homeHistoryList = useMemo(() => {
    const list = [
      ...perpsState.localLoadingHistory,
      ...perpsState.userAccountHistory,
      ...perpsState.userFills,
    ];

    return list.sort((a, b) => b.time - a.time);
  }, [
    perpsState.userAccountHistory,
    perpsState.userFills,
    perpsState.localLoadingHistory,
  ]);

  useEffect(() => {
    if (isInitialized) {
      return;
    }

    const initIsLogin = async () => {
      try {
        const initAccount = perpsState.currentPerpsAccount;
        console.log('initIsLogin', initAccount);
        if (!initAccount) {
          return false;
        }
        // self-sign passive init: install externalSign, log in, mark builder-fee
        // status. No signing — signs lazily on the first user action.
        if (isSelfSignPerpsAccount(initAccount.type)) {
          await applyPerpsSigner(initAccount, wallet);
          await dispatch.perps.loginPerpsAccount({
            account: initAccount,
            isPro: false,
          });
          checkSelfSignBuilderFee();
          await Promise.all([
            dispatch.perps.fetchMarketData(undefined),
            waitForInitialWsData(),
          ]);
          dispatch.perps.setInitialized(true);
          return true;
        }
        const {
          vault,
          agentAddress,
        } = await wallet.getOrCreatePerpsAgentWallet(initAccount.address);
        // 开始恢复登录态
        initPerpsAgentAccount(initAccount.address, vault, agentAddress);
        await dispatch.perps.loginPerpsAccount({
          account: initAccount,
          isPro: false,
        });
        // checkIsNeedAutoLoginOut(initAccount.address, agentAddress);
        ensureLoginApproveSign(initAccount, agentAddress);

        // Run HTTP meta fetch and WS first-frame wait in parallel.
        // `waitForInitialWsData` resolves on the first push of both the
        // user clearinghouseState and the global asset ticker, or on
        // timeout — keeps init aligned with the mobile flow.
        await Promise.all([
          dispatch.perps.fetchMarketData(undefined),
          waitForInitialWsData(),
        ]);

        dispatch.perps.setInitialized(true);
        return true;
      } catch (error) {
        console.error('Failed to init Perps state:', error);
      }
    };

    initIsLogin();
  }, [wallet, dispatch, isInitialized]);

  const positionAndOpenOrders = useMemo(() => {
    if (!perpsState.clearinghouseState || !perpsState.openOrders) {
      return [];
    }

    return perpsState.clearinghouseState.assetPositions.map((position) => {
      return {
        ...position,
        openOrders: perpsState.openOrders.filter(
          (item) => item.coin === position.position.coin
        ),
      };
    });
  }, [perpsState.clearinghouseState, perpsState.openOrders]);

  return {
    // State
    marketData: perpsState.marketData,
    marketDataMap: perpsState.marketDataMap,
    positionAndOpenOrders: positionAndOpenOrders,
    accountSummary: perpsState.accountSummary,
    currentPerpsAccount: perpsState.currentPerpsAccount,
    isLogin: perpsState.isLogin,
    isInitialized: perpsState.isInitialized,
    userFills: perpsState.userFills,
    hasPermission: perpsState.hasPermission,
    homeHistoryList,
    localLoadingHistory: perpsState.localLoadingHistory,
    perpFee: perpsState.perpFee,
    accountNeedApproveAgent: perpsState.accountNeedApproveAgent,
    accountNeedApproveBuilderFee: perpsState.accountNeedApproveBuilderFee,

    // Actions
    login,
    logout,
    handleWithdraw,

    handleDeleteAgent,

    judgeIsUserAgentIsExpired,
    handleActionApproveStatus,
    handleSafeSetReference,
  };
};

export default usePerpsState;
