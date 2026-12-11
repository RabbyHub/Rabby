import { useNavigate, useSearchParams } from 'react-router';
import { KEYRING_CLASS } from 'consts';
import { withHardwareImportSelectAddressSource } from '../SelectAddress/route';

import './index.css';

const ImportHardware = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const connectType = searchParams.get('connectType');
  const brand = searchParams.get('brand') ?? undefined;
  const navSelectAddress = async (hardware) => {
    if (hardware === 'LEDGER') {
      navigate('/import/hardware/ledger-connect');
      return;
    }

    try {
      let search = `?hd=${KEYRING_CLASS.HARDWARE[hardware]}`;
      if (brand) {
        search += `&brand=${brand}`;
      }
      navigate(
        {
          pathname: '/import/select-address',
          search: withHardwareImportSelectAddressSource(search),
        },
        {
          state: {
            keyring: KEYRING_CLASS.HARDWARE[hardware],
            brand,
          },
        }
      );
    } catch (err) {
      console.log('connect error', err);
    }
  };
  if (connectType) {
    navSelectAddress(connectType);
  }
  return null;
};

export default ImportHardware;
