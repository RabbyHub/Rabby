import { customTestnetService } from '../service/customTestnet';
import permissionService from '../service/permission';
import { syncChainService } from '../service/syncChain';

export const restoreChainsThenConnectedSites = async () => {
  await syncChainService.init();
  await customTestnetService.init();
  await permissionService.init();
};
