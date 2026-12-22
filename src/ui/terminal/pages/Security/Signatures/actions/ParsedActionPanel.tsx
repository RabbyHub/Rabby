import React from 'react';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning';
import { TxSummary } from '../TxSummary';
import { TypedDataSummary } from '../TypedDataSummary';
import { TextActionCards } from './TextActionCards';
import { TxActionCards } from './TxActionCards';
import { TypedDataActionCards } from './TypedDataActionCards';
import { useParsedSigningAction } from './useParsedSigningAction';

export const ParsedActionPanel: React.FC<{
  request: TerminalSigningRequestView;
}> = ({ request }) => {
  const parsed = useParsedSigningAction(request);

  if (parsed.status === 'loading') {
    return (
      <div
        role="status"
        className="flex flex-col gap-10 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12"
      >
        <span className="sr-only">Parsing signature request…</span>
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
        chainId={parsed.chainId}
      />
    );
  }

  if (request.signingKind === 'eth_signTypedData_v4') {
    return <TypedDataSummary description={request.summary.description} />;
  }
  if (request.signingKind === 'eth_sendTransaction') {
    return <TxSummary description={request.summary.description} />;
  }
  return request.summary.description ? (
    <div className="rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
      <p>{request.summary.description}</p>
    </div>
  ) : null;
};
