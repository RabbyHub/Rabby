import React from 'react';
import {
  RcIconBridgeCC,
  RcIconGasTopUpCC,
  RcIconSwapCC,
} from 'ui/assets/terminal';
import type { TxActionKind } from './historyFormatters';

const ActionIcon = ({ kind }: { kind: TxActionKind }) => {
  switch (kind) {
    case 'swap':
      return <RcIconSwapCC className="h-16 w-16" />;
    case 'bridge':
      return <RcIconBridgeCC className="h-16 w-16" />;
    case 'gas_deposit':
    case 'gas_withdraw':
      return <RcIconGasTopUpCC className="h-16 w-16" />;
    case 'receive':
    case 'gas_receive':
      return (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          className="h-16 w-16"
          aria-hidden="true"
        >
          <path
            d="M8 2.5V10.5M8 10.5L5 7.5M8 10.5L11 7.5M3 13H13"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'send':
      return (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          className="h-16 w-16"
          aria-hidden="true"
        >
          <path
            d="M14 2L7.3 8.7M14 2L9.6 14L7.3 8.7L2 6.4L14 2Z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'approve':
    case 'revoke':
      return (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          className="h-16 w-16"
          aria-hidden="true"
        >
          <path
            d="M8 2L13 4.1V7.9C13 11 10.9 13.5 8 14.4C5.1 13.5 3 11 3 7.9V4.1L8 2Z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {kind === 'revoke' ? (
            <path
              d="M6 6L10 10M10 6L6 10"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M5.7 8.1L7.3 9.7L10.4 6.5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      );
    case 'cancel':
      return (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          className="h-16 w-16"
          aria-hidden="true"
        >
          <circle
            cx="8"
            cy="8"
            r="5.5"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <path
            d="M6 6L10 10M10 6L6 10"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          className="h-16 w-16"
          aria-hidden="true"
        >
          <path
            d="M8 2L13 4.8V11.2L8 14L3 11.2V4.8L8 2Z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M3 4.8L8 7.6L13 4.8M8 7.6V14"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};

export const TxActionGlyph = ({
  kind,
  chainLogo,
  chainName,
}: {
  kind: TxActionKind;
  chainLogo?: string;
  chainName?: string;
}) => (
  <div className="relative grid h-32 w-32 shrink-0 place-items-center rounded-[11px] bg-term-brand-2 text-term-brand-default">
    <ActionIcon kind={kind} />
    {chainLogo ? (
      <img
        src={chainLogo}
        alt={chainName || ''}
        className="absolute right-0 bottom-0 h-12 w-12 rounded-full border border-solid border-term-bg-1 bg-term-bg-1 object-contain"
      />
    ) : null}
  </div>
);
