import React, { useEffect, useMemo, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { UR, UREncoder } from '@ngraveio/bc-ur';
import { useTranslation, Trans } from 'react-i18next';
import { Button } from 'antd';
import clsx from 'clsx';

interface IProps {
  type: string;
  cbor: string;
  onSign: () => void;
  brandName: string;
  playerSize?: number;
  layoutStyle?: 'compact' | 'normal';
}

const Player = ({
  type,
  cbor,
  onSign,
  brandName,
  playerSize,
  layoutStyle = 'compact',
}: IProps) => {
  const urEncoder = useMemo(
    // For NGRAVE ZERO support please keep to a maximum fragment size of 200
    () => new UREncoder(new UR(Buffer.from(cbor, 'hex'), type), 200),
    [cbor, type]
  );
  const [currentQRCode, setCurrentQRCode] = useState(urEncoder.nextPart());
  const { t } = useTranslation();
  useEffect(() => {
    const id = setInterval(() => {
      setCurrentQRCode(urEncoder.nextPart());
    }, 100);
    return () => {
      clearInterval(id);
    };
  }, [urEncoder]);

  return (
    <div className="flex flex-col items-center">
      <div className="p-[5px] border border-r-neutral-line rounded-[8px] bg-white">
        <QRCodeCanvas
          value={currentQRCode.toUpperCase()}
          size={playerSize ?? 260}
        />
      </div>
      <p
        className={clsx(
          layoutStyle === 'normal' ? 'mt-20' : 'mt-6',
          brandName === 'Keystone' ? '' : 'whitespace-nowrap',
          'text-13 leading-[18px] mb-0 text-r-neutral-body font-medium text-center'
        )}
      >
        <Trans
          i18nKey={
            brandName === 'Keystone'
              ? 'page.signFooterBar.keystone.qrcodeDesc'
              : 'page.signFooterBar.qrcode.qrcodeDesc'
          }
          values={{
            brand: brandName,
          }}
        ></Trans>
      </p>

      <Button
        onClick={onSign}
        className={clsx(
          'w-[180px] h-[40px]',
          'active:before:bg-r-neutral-black/20',
          layoutStyle === 'normal' ? 'mt-20' : 'mt-6'
        )}
        type="primary"
      >
        {t('page.signFooterBar.qrcode.getSig')}
      </Button>
    </div>
  );
};
export default Player;
