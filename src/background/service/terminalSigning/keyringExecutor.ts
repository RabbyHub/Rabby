import { Common } from '@ethereumjs/common';
import { isFeeMarketEIP1559Tx, TransactionFactory } from '@ethereumjs/tx';
import type { TypedTransaction } from '@ethereumjs/tx';
import { bytesToHex, hexToBytes, isHexString } from '@ethereumjs/util';
import {
  recoverPersonalSignature,
  recoverTypedSignature,
  SignTypedDataVersion,
  TypedDataUtils,
  typedSignatureHash,
} from '@metamask/eth-sig-util';
import { stringToHex } from 'viem';
import { z } from 'zod';
import {
  findInvalidTypedDataValue,
  findShadowedBuiltinType,
  isTypeGraphTooLarge,
  parseTypedDataJson,
} from '@/background/utils/typedDataTypes';
import type keyringService from '../keyring';
import { createSoftwareSignerExecutor } from './executors';
import { SIGNING_REGISTRY, signingOperation } from './registry';
import {
  hasTypedDataV1AgentGrant,
  parseTypedDataV1Fields,
} from './typedDataV1';
import type { TerminalSignerExecutor } from './types';

type Keyrings = Pick<
  typeof keyringService,
  | 'isUnlocked'
  | 'getKeyringForAccount'
  | 'signPersonalMessage'
  | 'signTypedMessage'
  | 'signTransaction'
>;

const binding = {
  requestId: z.string().min(1),
  revision: z.int().positive(),
  accountRef: z.string().regex(/^0x[0-9a-f]{40}$/),
  keyringType: z.enum(['Simple Key Pair', 'HD Key Tree']),
};
const serializedTx = z.string().regex(/^0x(?:[0-9a-fA-F]{2})+$/);
const boundPayload = z.discriminatedUnion('signingKind', [
  z.strictObject({
    ...binding,
    signingKind: z.literal('personal_sign'),
    payload: SIGNING_REGISTRY.personal_sign.schema,
  }),
  z.strictObject({
    ...binding,
    signingKind: z.literal('eth_signTypedData_v1'),
    payload: SIGNING_REGISTRY.eth_signTypedData_v1.schema,
    typedDataJson: z.string(),
  }),
  z.strictObject({
    ...binding,
    signingKind: z.literal('eth_signTypedData_v3'),
    payload: SIGNING_REGISTRY.eth_signTypedData_v3.schema,
    typedDataJson: z.string(),
  }),
  z.strictObject({
    ...binding,
    signingKind: z.literal('eth_signTypedData_v4'),
    payload: SIGNING_REGISTRY.eth_signTypedData_v4.schema,
    typedDataJson: z.string(),
  }),
  z.strictObject({
    ...binding,
    signingKind: z.literal('eth_sendTransaction'),
    payload: SIGNING_REGISTRY.eth_sendTransaction.schema,
    serializedTx,
  }),
  z.strictObject({
    ...binding,
    signingKind: z.literal('erc20_approve'),
    payload: SIGNING_REGISTRY.erc20_approve.schema,
    serializedTx,
  }),
]);
export type KeyringSigningPayload = z.input<typeof boundPayload>;

interface Dependencies {
  keyringService: Keyrings;
  // Background only. Return the same immutable record while this revision is
  // actively signing, and undefined as soon as it expires or is sealed.
  resolvePayload?(requestId: string): KeyringSigningPayload | undefined;
  onVerifiedSignature?(signature: string): void;
}

const v1 = SignTypedDataVersion.V1;
const v3 = SignTypedDataVersion.V3;
const v4 = SignTypedDataVersion.V4;
const signatureHex = /^0x[0-9a-fA-F]{128}1[bBcC]$/;

// A field shown in the review but absent from the type would not be signed.
function matchesFields(fields: unknown, value: unknown, allowMissing = false) {
  if (
    !Array.isArray(fields) ||
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  )
    return false;
  const names = new Set(fields.map((field) => field.name));
  const keys = Object.keys(value);
  return (
    names.size === fields.length &&
    (allowMissing ? keys.length <= names.size : names.size === keys.length) &&
    keys.every((key) => names.has(key))
  );
}

function prepareSignature(
  input: KeyringSigningPayload,
  service: Keyrings,
  reviewedAgentGrant = false
) {
  const { accountRef: from } = input;
  if (input.signingKind === 'personal_sign') {
    const { message } = input.payload;
    const data = isHexString(message) ? message : stringToHex(message);
    if (!/^0x(?:[0-9a-fA-F]{2})+$/.test(data)) return;
    return async (keyring: unknown) => {
      const signature = await service.signPersonalMessage(keyring, {
        from,
        data,
      });
      if (
        typeof signature === 'string' &&
        signatureHex.test(signature) &&
        recoverPersonalSignature({ data, signature }) === from
      )
        return { signature };
    };
  }

  if (input.signingKind === 'eth_signTypedData_v1') {
    const fields = parseTypedDataV1Fields(input.typedDataJson);
    if (
      !fields ||
      JSON.stringify(fields) !== input.payload.messageSummary ||
      hasTypedDataV1AgentGrant(fields)
    )
      return;
    typedSignatureHash(fields as any);
    return async (keyring: unknown) => {
      const signature = await service.signTypedMessage(
        keyring,
        { from, data: fields },
        { version: v1 }
      );
      if (
        typeof signature === 'string' &&
        signatureHex.test(signature) &&
        recoverTypedSignature({
          data: fields as any,
          signature,
          version: v1,
        }) === from
      )
        return { signature };
    };
  }

  if (
    input.signingKind === 'eth_signTypedData_v3' ||
    input.signingKind === 'eth_signTypedData_v4'
  ) {
    const isV3 = input.signingKind === 'eth_signTypedData_v3';
    const version = isV3 ? v3 : v4;
    const { json: data, hasProtoKey } = parseTypedDataJson(input.typedDataJson);
    const {
      primaryType,
      domainName,
      verifyingContract,
      messageSummary,
    } = input.payload;
    const domainChainInvalid =
      data.domain.chainId !== undefined &&
      ((typeof data.domain.chainId !== 'number' &&
        typeof data.domain.chainId !== 'string') ||
        Number(data.domain.chainId) !== input.payload.chainId);
    if (
      hasProtoKey ||
      data.primaryType !== primaryType ||
      primaryType === 'EIP712Domain' ||
      !matchesFields(data.types[primaryType], data.message, isV3) ||
      !matchesFields(data.types.EIP712Domain, data.domain, isV3) ||
      data.domain.name !== domainName ||
      domainChainInvalid ||
      data.domain.verifyingContract?.toLowerCase() !== verifyingContract ||
      JSON.stringify(data.message) !== messageSummary ||
      findShadowedBuiltinType(data.types) ||
      isTypeGraphTooLarge(primaryType, data.types) ||
      isTypeGraphTooLarge('EIP712Domain', data.types) ||
      findInvalidTypedDataValue(data)
    )
      return;
    // Agent self-signing is never permitted in V1. Main-account approveAgent
    // grants must pass high-risk external review and may never smuggle through
    // a generic medium-risk typed-data request.
    const actions = [
      primaryType,
      data.message.action,
      data.message.type,
      data.message.op,
    ];
    if (
      actions.some(
        (action) =>
          typeof action === 'string' && /agentSelfSigning$/i.test(action)
      )
    )
      return;
    const isAgentGrant = actions.some(
      (action) => typeof action === 'string' && /approve_?agent$/i.test(action)
    );
    if (isAgentGrant !== reviewedAgentGrant) return;
    TypedDataUtils.eip712Hash(data, version);
    return async (keyring: unknown) => {
      const signature = await service.signTypedMessage(
        keyring,
        { from, data },
        { version }
      );
      if (
        typeof signature === 'string' &&
        signatureHex.test(signature) &&
        recoverTypedSignature({ data, signature, version }) === from
      )
        return { signature };
    };
  }

  return prepareTransaction(input, service);
}

function prepareTransaction(
  input: Extract<KeyringSigningPayload, { serializedTx: string }>,
  service: Keyrings
) {
  const { accountRef: from, payload } = input;
  // Reconstruct from the complete unsigned bytes. Never pass a caller's
  // executable tx.sign method into a software keyring.
  const common = Common.custom({ chainId: payload.chainId });
  const tx = TransactionFactory.fromSerializedData(
    hexToBytes(input.serializedTx),
    { common }
  );
  if (
    tx.type > 2 ||
    tx.r !== undefined ||
    tx.s !== undefined ||
    !tx.to ||
    tx.common.chainId() !== BigInt(payload.chainId) ||
    (payload.nonce !== undefined && tx.nonce !== BigInt(payload.nonce))
  )
    return;
  const data = bytesToHex(tx.data);
  if (input.signingKind === 'erc20_approve') {
    const { token, spender, amount } = input.payload;
    const allowance =
      amount === 'unlimited' ? (1n << 256n) - 1n : BigInt(amount);
    const expected =
      '0x095ea7b3' +
      spender.slice(2).padStart(64, '0') +
      allowance.toString(16).padStart(64, '0');
    if (tx.to.toString() !== token || tx.value !== 0n || data !== expected)
      return;
  } else {
    const { to, value, data: calldata, maxFeePerGas } = input.payload;
    if (
      tx.to.toString() !== to ||
      tx.value !== BigInt(value) ||
      data !== (calldata ?? '0x').toLowerCase() ||
      (maxFeePerGas !== undefined &&
        (!isFeeMarketEIP1559Tx(tx) || tx.maxFeePerGas !== BigInt(maxFeePerGas)))
    )
      return;
  }
  const digest = bytesToHex(tx.getHashedMessageToSign());
  return async (keyring: unknown) => {
    const signed: TypedTransaction | undefined = await service.signTransaction(
      keyring,
      tx,
      from
    );
    if (
      !(signed instanceof tx.constructor) ||
      !signed.isSigned() ||
      bytesToHex(signed.getHashedMessageToSign()) !== digest ||
      signed.getSenderAddress().toString() !== from
    )
      return;
    const txHash = bytesToHex(signed.hash());
    if (/^0x[0-9a-f]{64}$/.test(txHash)) return { txHash };
  };
}

export function createKeyringSoftwareExecutor({
  keyringService: service,
  resolvePayload,
  onVerifiedSignature,
}: Dependencies): TerminalSignerExecutor {
  return createSoftwareSignerExecutor(async (request) => {
    const { requestId, revision, signingKind, accountRef } = request;
    if (
      !resolvePayload ||
      request.status !== 'signing' ||
      request.activeApproval ||
      (request.policyDecision !== 'review' &&
        request.policyDecision !== 'eligible') ||
      (signingKind !== 'personal_sign' &&
        signingKind !== 'eth_signTypedData_v1' &&
        signingKind !== 'eth_signTypedData_v3' &&
        signingKind !== 'eth_signTypedData_v4' &&
        signingKind !== 'eth_sendTransaction' &&
        signingKind !== 'erc20_approve')
    )
      return;
    const record = resolvePayload(requestId);
    const input = boundPayload.parse(record);
    const reviewedAgentGrant =
      (signingKind === 'eth_signTypedData_v3' ||
        signingKind === 'eth_signTypedData_v4') &&
      request.scope === 'external' &&
      request.riskLevel === 'high' &&
      request.policyDecision === 'review' &&
      request.policyReasons.includes('agentGrant');
    if (
      input.requestId !== requestId ||
      input.revision !== revision ||
      input.accountRef !== accountRef ||
      input.payload.chainId !== request.chainId ||
      input.signingKind !== signingKind ||
      request.operation !== signingOperation(signingKind) ||
      request.action !== signingKind
    )
      return;
    const summary = SIGNING_REGISTRY[signingKind].inspect(input.payload)
      ?.summary;
    if (
      !summary ||
      summary.title !== request.summary.title ||
      summary.description !== request.summary.description ||
      service.isUnlocked() !== true
    )
      return;
    const sign = prepareSignature(input, service, reviewedAgentGrant);
    if (!sign) return;
    const keyring = await service.getKeyringForAccount(
      accountRef,
      input.keyringType
    );
    // Account or chain changes can seal a request even while still unlocked.
    if (
      keyring?.type !== input.keyringType ||
      service.isUnlocked() !== true ||
      resolvePayload(requestId) !== record
    )
      return;
    const result = await sign(keyring);
    if (result && 'signature' in result && onVerifiedSignature) {
      // A boundary can also arrive while the keyring is signing.
      if (service.isUnlocked() !== true || resolvePayload(requestId) !== record)
        return;
      onVerifiedSignature(result.signature);
    }
    return result;
  });
}
