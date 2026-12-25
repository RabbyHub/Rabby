import type { TxPushType } from '@rabby-wallet/rabby-api/dist/types';
import type openapi from '../service/openapi';

type Api = Pick<typeof openapi, 'submitTxV2'>;
type Submission = Parameters<Api['submitTxV2']>[0];
export type SignedTxSubmission = Pick<
  Submission,
  'context' | 'sig' | 'frontend_push_result'
> & {
  gasType: Submission['backend_push_require']['gas_type'];
  pushType: TxPushType;
};

// Submit once. The caller owns broadcast routing and handling ambiguous results.
export function submitSignedTx(
  api: Api,
  { gasType, pushType, ...params }: SignedTxSubmission
) {
  return api.submitTxV2({
    ...params,
    backend_push_require: { gas_type: gasType },
    mev_share_model: pushType === 'mev' ? 'rabby' : '',
  });
}
