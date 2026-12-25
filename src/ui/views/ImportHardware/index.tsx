import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { KEYRING_CLASS } from 'consts';
import { withHardwareImportSelectAddressSource } from '../SelectAddress/route';

import './index.css';

const ImportHardware = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const connectType = searchParams.get('connectType');
  const brand = searchParams.get('brand') ?? undefined;

  // react-router ignores navigate() during the first render, so redirect in an
  // effect; otherwise this page stays blank.
  useEffect(() => {
    if (!connectType) {
      return;
    }
    if (connectType === 'LEDGER') {
      navigate('/import/hardware/ledger-connect');
      return;
    }

    let search = `?hd=${KEYRING_CLASS.HARDWARE[connectType]}`;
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
          keyring: KEYRING_CLASS.HARDWARE[connectType],
          brand,
        },
      }
    );
  }, [connectType, brand, navigate]);

  return null;
};

export default ImportHardware;
