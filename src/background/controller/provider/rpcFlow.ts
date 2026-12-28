import { ethErrors } from 'eth-rpc-errors';
import {
  keyringService,
  notificationService,
  permissionService,
  preferenceService,
} from 'background/service';
import { PromiseFlow, underline2Camelcase } from 'background/utils';
import getOwnMethod from 'background/utils/getOwnMethod';
import {
  EVENTS,
  INTERNAL_REQUEST_ORIGIN,
  KEYRING_CLASS,
  KEYRING_TYPE,
  SUPPORT_1559_KEYRING_TYPE,
} from 'consts';
import providerController from './controller';
import eventBus from '@/eventBus';
import { resemblesETHAddress } from '@/utils';
import { ProviderRequest } from './type';
import * as Sentry from '@sentry/browser';
import { intToHex, isHexString } from '@ethereumjs/util';
import { normalizeSignText } from '@/utils/signText';
import { findChain } from '@/utils/chain';
import {
  createSigningOperation,
  waitSignComponentAmounted,
} from '@/utils/signEvent';
import { gnosisController } from './gnosisController';
import { bgRetryTxMethods } from '@/background/utils/errorTxRetry';
import { hexToNumber } from 'viem';
import BigNumber from 'bignumber.js';
import {
  buildSignTx,
  normalizeTxParams,
  shouldUpdateNonce,
} from '@/utils/transaction';
import type { Tx } from 'background/service/openapi';
import {
  cancelSignTxPreparation,
  startSignTxPreparation,
} from '@/background/service/signTxPreparation';
import { v4 as uuidv4 } from 'uuid';
import { isSigningCarrierReported, takeSigningCarrier } from '@/utils/sentry';
import { isUserCancelledSigningError } from '@/background/utils/signingCancellation';
import {
  consumeTerminalSignedReceipt,
  takeTerminalHandoff,
} from '@/background/service/terminalSigning/signedReceiptVault';
import {
  bindApprovalCallerSurface,
  enforceTerminalPrePopupGuard,
} from '@/background/service/terminalSigning/websiteGuard';

const isSignApproval = (type: string) => {
  const SIGN_APPROVALS = ['SignText', 'SignTypedData', 'SignTx'];
  return SIGN_APPROVALS.includes(type);
};

// A node's JSON-RPC error arrives as the plain `error` object of its response
// (RPCService and the Rabby API rethrow `data.error`). Errors Rabby raises
// itself are Error instances.
const isNodeRpcError = (e: unknown) =>
  !!e &&
  typeof e === 'object' &&
  !(e instanceof Error) &&
  Number.isInteger((e as { code?: unknown }).code) &&
  typeof (e as { message?: unknown }).message === 'string';

const lockedOrigins = new Set<string>();
const connectOrigins = new Set<string>();

const getScreenAvailHeight = async () => {
  return 1000;
};

const normalizeDappSignTx = (params: unknown): Tx => {
  const tx = Array.isArray(params) ? params[0] : undefined;
  if (typeof tx?.from !== 'string') {
    throw ethErrors.rpc.invalidParams('Invalid transaction parameters');
  }

  const { value } = tx;
  if (value != null && typeof value !== 'string' && typeof value !== 'number') {
    throw ethErrors.rpc.invalidParams('Invalid transaction value');
  }

  let normalizedTx: Tx;
  try {
    normalizedTx = normalizeTxParams(tx, true);
  } catch {
    throw ethErrors.rpc.invalidParams('Invalid transaction parameters');
  }

  if ('value' in tx) {
    const normalizedValue = normalizedTx.value;
    if (typeof normalizedValue !== 'string' || !isHexString(normalizedValue)) {
      throw ethErrors.rpc.invalidParams('Invalid transaction value');
    }
    // Legacy transactions can use an empty hex value to represent zero.
    normalizedTx.value =
      normalizedValue === '0x' ? '0x0' : normalizedValue.toLowerCase();
  }

  return normalizedTx;
};

const flow = new PromiseFlow<{
  request: ProviderRequest & {
    session: Exclude<ProviderRequest, void>;
  };
  mapMethod: string;
  controllerMethod: (...args: any[]) => any;
  approvalRes: any;
  normalizedDappTx?: Tx;
}>();
const flowContext = flow
  .use(async (ctx, next) => {
    // check method
    const { data, session } = ctx.request;
    const { method } = data;
    ctx.mapMethod = underline2Camelcase(method);
    if (Reflect.getMetadata('PRIVATE', providerController, ctx.mapMethod)) {
      // Reject when dapp try to call private controller function
      throw ethErrors.rpc.methodNotFound({
        message: `method [${method}] doesn't has corresponding handler`,
        data: ctx.request.data,
      });
    }
    const controllerMethod = getOwnMethod(providerController, ctx.mapMethod);
    if (!controllerMethod) {
      // TODO: make rpc whitelist
      if (method.startsWith('eth_') || method === 'net_version') {
        return providerController.ethRpc(ctx.request);
      }

      throw ethErrors.rpc.methodNotFound({
        message: `method [${method}] doesn't has corresponding handler`,
        data: ctx.request.data,
      });
    }
    ctx.controllerMethod = controllerMethod;

    if (
      ctx.mapMethod === 'ethSendTransaction' &&
      session &&
      !session.isFromRabby &&
      session.origin !== INTERNAL_REQUEST_ORIGIN
    ) {
      const normalizedTx = normalizeDappSignTx(data.params);
      ctx.normalizedDappTx = normalizedTx;
      const [tx, ...otherParams] = data.params;
      if ('value' in tx) {
        // Use the same amount for preparation, approval, and signing.
        ctx.request.data = {
          ...data,
          params: [{ ...tx, value: normalizedTx.value }, ...otherParams],
        };
      }
    }

    return next();
  })
  .use(async (ctx, next) => {
    const {
      mapMethod,
      request: {
        session: { origin },
        data,
      },
    } = ctx;

    if (!Reflect.getMetadata('SAFE', providerController, mapMethod)) {
      // check lock
      const isUnlock = keyringService.memStore.getState().isUnlocked;
      const isConnected = permissionService.hasPermission(origin);
      const hasOtherProvider = !!data?.$ctx?.providers?.length;

      /**
       * if not connected and has other provider ignore lock check
       */
      if (!isConnected && hasOtherProvider) {
        return next();
      }
      if (!isUnlock) {
        if (ctx.request.onApproval) {
          throw ethErrors.provider.userRejectedRequest('Wallet is locked.');
        }
        if (lockedOrigins.has(origin)) {
          throw ethErrors.rpc.resourceNotFound(
            'Already processing unlock. Please wait.'
          );
        }
        ctx.request.requestedApproval = true;
        lockedOrigins.add(origin);
        try {
          await notificationService.requestApproval(
            { lock: true, approvalComponent: 'Unlock' },
            { height: 628 }
          );
          lockedOrigins.delete(origin);
        } catch (e) {
          lockedOrigins.delete(origin);
          throw e;
        }
      }
    }

    return next();
  })
  .use(async (ctx, next) => {
    // check connect
    const {
      request: {
        session: { origin, name, icon },
        data,
      },
      mapMethod,
    } = ctx;
    if (!Reflect.getMetadata('SAFE', providerController, mapMethod)) {
      if (!permissionService.hasPermission(origin)) {
        if (connectOrigins.has(origin)) {
          throw ethErrors.rpc.resourceNotFound(
            'Already processing connect. Please wait.'
          );
        }
        ctx.request.requestedApproval = true;
        connectOrigins.add(origin);

        try {
          const isUnlock = keyringService.memStore.getState().isUnlocked;

          const {
            defaultChain,
            defaultAccount,
          } = await notificationService.requestApproval(
            {
              params: { origin, name, icon, $ctx: data.$ctx },
              account: ctx.request.account,
              approvalComponent: 'Connect',
            },
            { height: isUnlock ? 800 : 628 }
          );

          const isEnabledDappAccount = preferenceService.getPreference(
            'isEnabledDappAccount'
          );

          if (!isEnabledDappAccount) {
            preferenceService.setCurrentAccount(defaultAccount!);
          }
          connectOrigins.delete(origin);
          permissionService.addConnectedSiteV2({
            origin,
            name,
            icon,
            defaultChain,
            defaultAccount: isEnabledDappAccount
              ? defaultAccount || preferenceService.getCurrentAccount()
              : undefined,
          });
          ctx.request.account =
            defaultAccount || preferenceService.getCurrentAccount();
        } catch (e) {
          console.error(e);
          connectOrigins.delete(origin);
          throw e;
        }
      }
    }

    return next();
  })
  .use(async (ctx, next) => {
    // check need approval
    const {
      request: {
        data: { params, method },
        session: { origin, name, icon, isFromRabby },
      },
      mapMethod,
    } = ctx;

    const [approvalType, condition, options = {}] =
      Reflect.getMetadata('APPROVAL', providerController, mapMethod) || [];

    let windowHeight = 800;
    if ('height' in options) {
      windowHeight = options.height;
    } else {
      const minHeight = 500;
      const screenAvailHeight = await getScreenAvailHeight();
      if (screenAvailHeight < 880) {
        windowHeight = screenAvailHeight;
      }
      if (windowHeight < minHeight) {
        windowHeight = minHeight;
      }
    }
    if (approvalType === 'SignText') {
      let from, message;
      const [first, second] = params;
      // Compatible with wrong params order
      // ref: https://github.com/MetaMask/eth-json-rpc-middleware/blob/53c7361944c380e011f5f4ee1e184db746e26d73/src/wallet.ts#L284
      if (resemblesETHAddress(first) && !resemblesETHAddress(second)) {
        from = first;
        message = second;
      } else {
        from = second;
        message = first;
      }
      ctx.request.data.params[0] = normalizeSignText(message);
      ctx.request.data.params[1] = from;
    }
    if (approvalType && (!condition || !condition(ctx.request))) {
      ctx.request.requestedApproval = true;
      if (approvalType === 'SignTx' && !('chainId' in params[0])) {
        const site = permissionService.getConnectedSite(origin);
        if (site) {
          const chain = findChain({
            enum: site.chain,
          });
          if (chain) {
            params[0].chainId = chain.id;
          }
        }
      }

      const approvalCtx = ctx?.request?.data?.$ctx;
      // `params` is not always a tx array - wallet_watchAsset passes an object,
      // so params[0] must only be read on the SignTx path.
      const signTx = approvalType === 'SignTx' ? params[0] : undefined;
      let normalizedSignTx: (Tx & Record<string, any>) | undefined =
        ctx.normalizedDappTx;
      if (normalizedSignTx) {
        // The connected chain may have been filled in after dApp validation.
        normalizedSignTx = { ...normalizedSignTx, chainId: signTx.chainId };
      } else if (signTx) {
        try {
          normalizedSignTx = normalizeTxParams(
            signTx,
            !isFromRabby && origin !== INTERNAL_REQUEST_ORIGIN
          );
        } catch (e) {
          Sentry.captureException(e);
        }
      }
      const hasEip7702Authorization = Boolean(
        (Array.isArray(signTx?.authorizationList) &&
          signTx.authorizationList.length > 0) ||
          approvalCtx?.eip7702Revoke ||
          approvalCtx?.eip7702RevokeAuthorization
      );
      const signTxChain = signTx
        ? findChain({ id: Number(signTx.chainId) })
        : undefined;
      const isSafeAccount =
        ctx.request.account?.type === KEYRING_TYPE.GnosisKeyring ||
        ctx.request.account?.type === KEYRING_TYPE.CoboArgusKeyring;
      // SignTx sends its own parse/pre-exec requests with the approval
      // account's address, not the dapp-supplied `from`, so the preparation
      // has to use the same one or the two describe the request differently.
      const preparationAddress = ctx.request.account?.address;
      const canPrepareNonce = normalizedSignTx
        ? shouldUpdateNonce({
            nonce: normalizedSignTx.nonce,
            from: normalizedSignTx.from,
            to: normalizedSignTx.to,
            isSpeedUp: normalizedSignTx.isSpeedUp,
            isCancel: normalizedSignTx.isCancel,
          }) || normalizedSignTx.nonce != null
        : false;
      let signTxPreparationId: string | undefined;
      if (
        signTx &&
        normalizedSignTx &&
        preparationAddress &&
        signTxChain &&
        !signTxChain.isTestnet &&
        !isSafeAccount &&
        canPrepareNonce &&
        !hasEip7702Authorization
      ) {
        signTxPreparationId = uuidv4();
      }
      try {
        // Inline confirmation belongs to the initiating view. Do not queue it
        // behind another view or carry its consent across an unlock.
        if (
          ctx.request.onApproval &&
          (notificationService.getApproval() || !keyringService.isUnlocked())
        ) {
          throw ethErrors.provider.userRejectedRequest(
            'please request after current approval resolve'
          );
        }
        const callerSurface =
          ctx.request.terminalCallerSurface ?? 'browserDapp';
        if (
          isSignApproval(approvalType) &&
          !isFromRabby &&
          origin !== INTERNAL_REQUEST_ORIGIN
        ) {
          const connectedSite =
            permissionService.getConnectedSite?.(origin) ??
            permissionService.getWithoutUpdate?.(origin);
          const siteChainId = connectedSite?.chain
            ? findChain({ enum: connectedSite.chain })?.id
            : undefined;
          const guardResult = enforceTerminalPrePopupGuard({
            approvalType,
            method,
            params,
            origin,
            account: ctx.request.account,
            chainId: siteChainId,
            callerSurface,
          });
          if (guardResult.blocked) {
            throw ethErrors.provider.userRejectedRequest(
              `Blocked by Rabby Secure Terminal policy${
                guardResult.reason ? `: ${guardResult.reason}` : ''
              }`
            );
          }
        }
        const approvalData = {
          approvalComponent: approvalType,
          params: {
            $ctx: approvalCtx,
            method,
            data:
              (method === 'personal_sign' ||
                method === 'eth_signTypedData' ||
                method === 'eth_signTypedData_v1' ||
                method === 'eth_signTypedData_v3' ||
                method === 'eth_signTypedData_v4') &&
              Array.isArray(params)
                ? [...params]
                : ctx.request.data.params,
            session: { origin, name, icon, isFromRabby },
          },
          account: ctx.request.account,
          origin,
        };
        if (
          isSignApproval(approvalType) &&
          !isFromRabby &&
          origin !== INTERNAL_REQUEST_ORIGIN
        ) {
          bindApprovalCallerSurface(approvalData, callerSurface);
        }
        const approvalPromise = notificationService.requestApproval(
          approvalData,
          { height: windowHeight },
          {
            onCurrent: (approval) => {
              ctx.request.onApproval?.(approval);
              if (
                !signTxPreparationId ||
                !signTx ||
                !normalizedSignTx ||
                !preparationAddress ||
                !signTxChain
              ) {
                return;
              }
              Object.assign(approvalData.params, { signTxPreparationId });
              startSignTxPreparation({
                id: signTxPreparationId,
                // must match how SignTx builds the tx it renders and signs -
                // the prepared pre-exec result is shown as that tx's asset
                // change. enable7702 is always false here, preparation is
                // skipped for any 7702 authorization.
                tx: buildSignTx({
                  tx: normalizedSignTx,
                  chainId: Number(signTx.chainId),
                  gasLimit: normalizedSignTx.gasLimit,
                }),
                origin,
                ga: approvalCtx?.ga,
                address: preparationAddress,
                chainId: Number(signTx.chainId),
                support1559:
                  signTxChain.eip['1559'] &&
                  SUPPORT_1559_KEYRING_TYPE.includes(
                    ctx.request.account?.type as any
                  ),
                delegateCall:
                  Boolean(normalizedSignTx.operation) &&
                  ctx.request.account?.type === KEYRING_TYPE.GnosisKeyring,
                isSpeedUp: normalizedSignTx.isSpeedUp,
                isCancel: normalizedSignTx.isCancel,
                isSend: normalizedSignTx.isSend,
                isSwap: normalizedSignTx.isSwap,
                isBridge: normalizedSignTx.isBridge,
              });
            },
          }
        );

        ctx.approvalRes = await approvalPromise;
        const account = ctx.request.account;
        const approved = ctx.approvalRes;
        const handoff = takeTerminalHandoff(approvalData);
        const terminalMarker =
          approved &&
          typeof approved === 'object' &&
          ('terminalSignedRequestId' in approved ||
            'terminalApprovalId' in approved ||
            (approved.status === 'signed' && 'requestId' in approved));
        if (handoff || terminalMarker) {
          // Consume only this RPC's receipt, even if a forged marker names
          // another live request. Never install a retry or invoke the controller.
          const receipt =
            handoff &&
            consumeTerminalSignedReceipt({
              requestId: handoff.requestId,
              approvalId: approved?.terminalApprovalId,
              origin,
              accountRef: account?.address?.toLowerCase(),
              method,
            });
          const matchesComponent =
            (method === 'eth_sendTransaction' && approvalType === 'SignTx') ||
            (method === 'personal_sign' && approvalType === 'SignText') ||
            ((method === 'eth_signTypedData' ||
              method === 'eth_signTypedData_v1' ||
              method === 'eth_signTypedData_v3' ||
              method === 'eth_signTypedData_v4') &&
              approvalType === 'SignTypedData');
          if (
            !account ||
            !matchesComponent ||
            !receipt ||
            approved?.terminalSignedRequestId !== handoff.requestId ||
            approved?.terminalApprovalId !== handoff.approvalId
          ) {
            throw ethErrors.provider.userRejectedRequest(
              'Invalid terminal signature receipt'
            );
          }
          permissionService.updateConnectSite(origin, { isSigned: true }, true);
          eventBus.emit(EVENTS.broadcastToUI, {
            method: EVENTS.SIGN_FINISHED,
            params: {
              success: true,
              data: receipt,
              signingOperation: createSigningOperation({
                id: handoff.requestId,
                origin,
                account,
                method,
                params,
              }),
            },
          });
          return receipt;
        }
        if (isSignApproval(approvalType) && approved == null) {
          throw ethErrors.provider.userRejectedRequest(
            'Missing signing approval'
          );
        }
        if (
          isSignApproval(approvalType) &&
          account?.type === KEYRING_CLASS.HARDWARE.ONEKEY
        ) {
          const address = account.address.toLowerCase();
          if (
            approved?.uiRequestComponent !== 'CommonWaiting' ||
            approved.type !== account.type ||
            approved.address?.toLowerCase() !== address ||
            approved.$account?.type !== account.type ||
            approved.$account?.address?.toLowerCase() !== address ||
            approved.isGnosis
          ) {
            throw ethErrors.provider.userRejectedRequest(
              'OneKey signing approval does not match the requested account.'
            );
          }
        }
      } finally {
        if (signTxPreparationId) {
          cancelSignTxPreparation(signTxPreparationId);
        }
      }

      if (isSignApproval(approvalType)) {
        permissionService.updateConnectSite(origin, { isSigned: true }, true);
      } else {
        permissionService.touchConnectedSite(origin);
      }
    }

    return next();
  })
  .use(async (ctx) => {
    const { approvalRes, mapMethod, request } = ctx;
    // process request
    const [approvalType] =
      Reflect.getMetadata('APPROVAL', providerController, mapMethod) || [];
    const {
      session: { origin },
    } = request;
    const isDappRequest =
      !request.session.isFromRabby && origin !== INTERNAL_REQUEST_ORIGIN;
    const signingOperation = isSignApproval(approvalType)
      ? approvalRes?.signingOperation ||
        createSigningOperation({
          id: uuidv4(),
          origin,
          account: request.account!,
          method: request.data.method,
          params: request.data.params,
        })
      : undefined;
    // Completed Safe message approvals are signature strings. Keep signing
    // metadata separate so the controller receives the original result.
    const { uiRequestComponent, ...rest } = approvalRes || {};

    const oneKeyWaiting =
      uiRequestComponent === 'CommonWaiting' &&
      rest.type === KEYRING_CLASS.HARDWARE.ONEKEY;
    const waiting = oneKeyWaiting ? new AbortController() : undefined;
    // Capture the instance while the account is present. A later approval
    // may be using a different keyring by the time the user dismisses this one.
    const waitingKeyring = oneKeyWaiting
      ? await keyringService.getKeyringForAccount(rest.address, rest.type)
      : undefined;
    if (oneKeyWaiting && !keyringService.keyrings.includes(waitingKeyring)) {
      throw ethErrors.provider.userRejectedRequest(
        'OneKey account is no longer available.'
      );
    }
    let waitingId: string | undefined;
    let activeAttempts = 0;

    const createRequestDeferFn = (
      originApprovalRes: typeof approvalRes
    ) => async (isRetry = false) =>
      new Promise((resolve, reject) => {
        if (originApprovalRes?.isGnosis) {
          return resolve(undefined);
        }
        const waitSignComponentPromise =
          isSignApproval(approvalType) && uiRequestComponent
            ? waitSignComponentAmounted(
                waiting?.signal,
                waiting ? (id) => !!id && id === waitingId : undefined
              )
            : Promise.resolve();

        const task = waitSignComponentPromise.then(() => {
          if (waiting?.signal.aborted) {
            throw ethErrors.provider.userRejectedRequest();
          }
          let _approvalRes = originApprovalRes;

          if (
            isRetry &&
            approvalType === 'SignTx' &&
            mapMethod === 'ethSendTransaction'
          ) {
            _approvalRes = { ...originApprovalRes };
            const {
              getRetryTxType,
              getRetryTxRecommendNonce,
            } = bgRetryTxMethods;
            const retryType = getRetryTxType();
            switch (retryType) {
              case 'nonce': {
                const recommendNonce = getRetryTxRecommendNonce();
                if (recommendNonce === _approvalRes.nonce) {
                  _approvalRes.nonce = intToHex(
                    hexToNumber(recommendNonce as '0x${string}') + 1
                  );
                } else {
                  _approvalRes.nonce = recommendNonce;
                }

                break;
              }

              case 'gasPrice': {
                if (_approvalRes.gasPrice) {
                  _approvalRes.gasPrice = `0x${new BigNumber(
                    new BigNumber(_approvalRes.gasPrice, 16)
                      .times(1.3)
                      .toFixed(0)
                  ).toString(16)}`;
                }
                if (_approvalRes.maxFeePerGas) {
                  _approvalRes.maxFeePerGas = `0x${new BigNumber(
                    new BigNumber(_approvalRes.maxFeePerGas, 16)
                      .times(1.3)
                      .toFixed(0)
                  ).toString(16)}`;
                }
                break;
              }

              default:
                break;
            }
            if (retryType) {
              if (!approvalRes?.isGnosis) {
                notificationService.setCurrentRequestDeferFn(
                  createRequestDeferFn(_approvalRes)
                );
              }
            }
          }

          activeAttempts++;
          return Promise.resolve(
            ctx.controllerMethod.call(providerController, {
              ...request,
              approvalRes: _approvalRes,
            })
          )
            .then((result) => {
              if (waiting?.signal.aborted)
                throw ethErrors.provider.userRejectedRequest();
              if (isSignApproval(approvalType)) {
                eventBus.emit(EVENTS.broadcastToUI, {
                  method: EVENTS.SIGN_FINISHED,
                  params: {
                    success: true,
                    data: result,
                    signingOperation,
                    ...(waitingId && { approvalId: waitingId }),
                  },
                });
              }
              return result;
            })
            .then(resolve)
            .catch((e: any) => {
              if (waiting?.signal.aborted) {
                reject(e);
                return;
              }
              console.error(e);
              const payload = {
                method: EVENTS.SIGN_FINISHED,
                params: {
                  success: false,
                  errorMsg: e?.message || JSON.stringify(e),
                  signingOperation,
                  ...(waitingId && { approvalId: waitingId }),
                },
              };
              if (e.method && !waitingId) {
                payload.method = e.method;
                payload.params = e.message;
              }

              const signingCarrier = takeSigningCarrier(e);
              if (signingCarrier) {
                if (!isSigningCarrierReported(signingCarrier)) {
                  Sentry.captureException(signingCarrier);
                }
              } else if (
                !isUserCancelledSigningError(e) &&
                (isSignApproval(approvalType)
                  ? e && typeof e === 'object'
                  : // The node's answer to a dApp's own bad call goes back to
                    // the dApp; it is not a Rabby failure (RABBY-3XT).
                    !(isDappRequest && isNodeRpcError(e)))
              ) {
                Sentry.captureException(e);
              }
              if (isSignApproval(approvalType)) {
                eventBus.emit(EVENTS.broadcastToUI, payload);
              }
              reject(e);
            })
            .finally(() => {
              activeAttempts--;
            });
        });
        void task.catch(reject);
      });

    const requestDeferFn = createRequestDeferFn(approvalRes);

    // resendSign() re-runs this from a waiting component, so only a request
    // that hands off to one may become the retry target. Every request ends
    // up here, including a dapp polling eth_chainId or eth_accounts while the
    // user is still signing: letting those replace it makes "Retry" re-run
    // the poll instead of the signature. Safe owner signing registers its own.
    if (uiRequestComponent && !approvalRes?.isGnosis) {
      notificationService.setCurrentRequestDeferFn(requestDeferFn);
    }
    const requestDefer = requestDeferFn();
    if (waiting) {
      // The approval owns the result. Cancelling it also rejects the device task.
      void requestDefer.catch(() => undefined);
    }
    async function requestApprovalLoop({
      uiRequestComponent,
      $account,
      ...rest
    }) {
      ctx.request.requestedApproval = true;
      const res = await notificationService.requestApproval(
        {
          approvalComponent: uiRequestComponent,
          params: rest,
          account: $account,
          origin,
          approvalType,
          isUnshift: true,
        },
        undefined,
        waiting
          ? {
              onCurrent: ({ id, component }) => {
                if (component === 'CommonWaiting') waitingId = id;
              },
            }
          : undefined
      );
      if (res?.uiRequestComponent) {
        return await requestApprovalLoop(res);
      } else {
        return res;
      }
    }

    if (uiRequestComponent) {
      ctx.request.requestedApproval = true;
      let result;
      try {
        result = await requestApprovalLoop({
          uiRequestComponent,
          ...rest,
          signingOperation,
        });
      } catch (error) {
        if (waitingKeyring && keyringService.isUnlocked()) {
          if (activeAttempts) {
            void Promise.resolve(waitingKeyring.cancel()).catch(console.error);
          } else if (rest.isGnosis) {
            // Safe owner signatures are initiated by signTypedDataWithUI.
            void Promise.resolve(waitingKeyring.cancelPendingWork()).catch(
              console.error
            );
          }
        }
        throw error;
      } finally {
        waiting?.abort();
        // The retry target re-runs an approved request, so it must not
        // outlive the waiting component it was registered for.
        notificationService.clearCurrentRequestDeferFn();
      }
      if (rest?.safeMessage) {
        const safeMessage: {
          safeAddress: string;
          message: string | Record<string, any>;
          chainId: number;
          safeMessageHash: string;
        } = rest.safeMessage;
        if (ctx.request.requestedApproval) {
          flow.requestedApproval = false;
          // only unlock notification if current flow is an approval flow
          notificationService.unLock();
        }
        return gnosisController.watchMessage({
          address: safeMessage.safeAddress,
          chainId: safeMessage.chainId,
          safeMessageHash: safeMessage.safeMessageHash,
        });
      } else {
        return result;
      }
    }

    return requestDefer;
  })
  .callback();

export default (request: ProviderRequest) => {
  const ctx: any = {
    request: { ...request, requestedApproval: false },
  };
  return flowContext(ctx).finally(() => {
    if (ctx.request.requestedApproval) {
      flow.requestedApproval = false;
      // only unlock notification if current flow is an approval flow
      notificationService.unLock();
    }
  });
};
