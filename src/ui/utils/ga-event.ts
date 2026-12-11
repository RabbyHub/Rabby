import { useMemo } from 'react';
import { useLocation } from 'react-router';
import { query2obj } from './url';
import { ga4 } from '@/utils/analytics/ga4';

// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace IGAEventSource {
  export type ISendToken = 'dashboard' | 'contact' | 'tokendetail';
  export type ISendNFT = 'nftdetail';
  export type IReceive = 'dashboard' | 'tokendetail';
}

export function filterRbiSource(
  _case: 'sendToken' | 'sendNFT' | 'Receive',
  rbisource: string
) {
  switch (_case) {
    case 'sendToken':
      switch (rbisource) {
        default:
          return null;
        case 'dashboard':
        case 'contact':
        case 'tokendetail':
          return rbisource as IGAEventSource.ISendToken;
      }
    case 'sendNFT':
      switch (rbisource) {
        default:
          return null;
        case 'nftdetail':
          return rbisource as IGAEventSource.ISendNFT;
      }
    case 'Receive':
      switch (rbisource) {
        default:
          return null;
        case 'dashboard':
        case 'tokendetail':
          return rbisource as IGAEventSource.IReceive;
      }
  }

  return null;
}

/**
 * @description parse `rbisource` field from location params
 * or the route's location state
 */
export function useRbiSource() {
  const location = useLocation();
  const rbisource = useMemo(() => {
    return query2obj(location.search).rbisource;
  }, [location.search]);

  return location.state?.rbisource || rbisource;
}

// Only the hash route path is reported: routes like /settings/address-detail
// carry the account in `?address=`.
export const getPageViewPath = (hash: string) =>
  hash.replace(/^#/, '').split('?', 1)[0];

export const reportWebPageView = (pathname: string) => {
  ga4.fireEvent('RabbyWeb_PageView', {
    event_category: 'RabbyWeb_Active',
    event_label: pathname,
  });
};
