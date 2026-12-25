import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning';
import type { TerminalDisplayPayload } from '@/background/service/terminalSigning/displayPayloadStore';
import { TxSummary } from '../TxSummary';
import { TypedDataSummary } from '../TypedDataSummary';
import {
  ActionCard,
  ChainRow,
  resolveChainInfo,
  UnrecognizedNote,
} from './ActionPrimitives';
import { DETAILS_KEY } from './labels';
import { TextActionCards } from './TextActionCards';
import { TxActionCards } from './TxActionCards';
import { TypedDataActionCards } from './TypedDataActionCards';
import type { ParsedSigningState } from './useParsedSigningAction';

/** Typed data may name no chain. The request's own is then only a guess. */
const typedDataChain = (json: string): string | number | undefined => {
  try {
    const chainId = JSON.parse(json)?.domain?.chainId;
    return ['string', 'number'].includes(typeof chainId) ? chainId : undefined;
  } catch {
    return undefined;
  }
};

/** A request that could not be read: its own data, and that it was not. */
const UnreadCard = ({
  request,
  payload,
}: {
  request: TerminalSigningRequestView;
  payload?: TerminalDisplayPayload;
}) => {
  const title = request.actionLabel ?? request.summary.title;
  const { description } = request.summary;

  if (request.signingKind === 'eth_sendTransaction') {
    const tx = payload?.kind === 'eth_sendTransaction' ? payload.tx : undefined;
    return (
      <ActionCard title={title} rawContent={tx && JSON.stringify(tx, null, 2)}>
        <ChainRow chainId={request.chainId} />
        <TxSummary
          tx={tx}
          description={description}
          symbol={resolveChainInfo(request.chainId)?.nativeTokenSymbol}
        />
        <UnrecognizedNote />
      </ActionCard>
    );
  }

  if (request.signingKind === 'eth_signTypedData_v1') {
    const json =
      payload?.kind === 'eth_signTypedData_v1'
        ? payload.typedDataJson
        : undefined;
    return (
      <ActionCard title={title} rawContent={json}>
        <TypedDataSummary json={json} description={description} />
        <UnrecognizedNote />
      </ActionCard>
    );
  }

  if (
    request.signingKind === 'eth_signTypedData_v3' ||
    request.signingKind === 'eth_signTypedData_v4'
  ) {
    const json =
      payload?.kind === 'eth_signTypedData_v3' ||
      payload?.kind === 'eth_signTypedData_v4'
        ? payload.typedDataJson
        : undefined;
    return (
      <ActionCard title={title} rawContent={json}>
        <ChainRow chainId={json && typedDataChain(json)} />
        <TypedDataSummary json={json} description={description} />
        <UnrecognizedNote />
      </ActionCard>
    );
  }

  return (
    <ActionCard title={title}>
      {description && (
        <p className="m-0 break-words whitespace-pre-wrap">{description}</p>
      )}
      <UnrecognizedNote />
    </ActionCard>
  );
};

export const ParsedActionPanel: React.FC<{
  request: TerminalSigningRequestView;
  parsed: ParsedSigningState;
}> = ({ request, parsed }) => {
  const { t } = useTranslation();

  if (parsed.status === 'loading') {
    return (
      <div
        role="status"
        className="flex flex-col gap-10 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12"
      >
        <span className="sr-only">{t(`${DETAILS_KEY}.parsing`)}</span>
        <div
          aria-hidden="true"
          className="h-20 w-[140px] rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse"
        />
        <div
          aria-hidden="true"
          className="h-[36px] w-full rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse"
        />
        <div
          aria-hidden="true"
          className="h-[36px] w-full rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse"
        />
      </div>
    );
  }

  if (parsed.status === 'typed_data') {
    return (
      <TypedDataActionCards
        actions={parsed.actions}
        balanceChange={parsed.balanceChange}
        rawJson={parsed.rawJson}
        chainId={parsed.chainId}
      />
    );
  }

  if (parsed.status === 'transaction') {
    return (
      <TxActionCards
        actions={parsed.actions}
        balanceChange={parsed.balanceChange}
        rawJson={parsed.rawJson}
        chainId={parsed.chainId}
      />
    );
  }

  if (parsed.status === 'text') {
    return (
      <TextActionCards
        data={parsed.data}
        requireData={parsed.requireData}
        message={parsed.message}
      />
    );
  }

  return <UnreadCard request={request} payload={parsed.payload} />;
};
