import { Chain } from '@/types/chain';
import { getUiType, openInTab } from '@/ui/utils';
import { getAddressScanLink } from '@/utils';

export function openScanLinkFromChainItem(
  scanLink: Chain['scanLink'] | null | undefined,
  address: string,
  needClose = false
) {
  if (!scanLink) return;

  openInTab(getAddressScanLink(scanLink, address), needClose);
}

const isTab = getUiType().isTab;
export function openNFTLinkFromChainItem(
  chainOrScanLink: Chain | Chain['scanLink'] | null | undefined,
  address: string,
  needClose = !isTab
) {
  const scanLink =
    typeof chainOrScanLink === 'string'
      ? chainOrScanLink
      : chainOrScanLink?.scanLink;
  return openScanLinkFromChainItem(scanLink, address, needClose);
}
