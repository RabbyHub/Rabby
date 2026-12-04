/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import React, { useEffect } from 'react';
import { Button, Form, Input } from 'antd';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { INITIAL_OPENAPI_URL } from 'consts';
import { useOpenapiStore } from '@/ui/state/openapi';
import { SlidePanel, useSlideIn } from './SlidePanel';
import styles from './OpenApiModal.module.css';

export const OpenApiModal = ({ onClose }: { onClose(): void }) => {
  const { show, hideThen } = useSlideIn();
  const [form] = Form.useForm<{ host: string }>();
  const { t } = useTranslation();
  const { host, setHost } = useOpenapiStore();

  useEffect(() => {
    form.setFieldsValue({ host });
  }, [form, host]);

  return (
    <SlidePanel
      show={show}
      title={t('page.dashboard.settings.backendServiceUrl')}
      onBack={() => hideThen(onClose)}
      className={styles.panel}
    >
      <Form
        form={form}
        onFinish={(values: { host: string }) =>
          hideThen(() => {
            setHost(values.host);
            onClose();
          })
        }
      >
        <Form.Item
          name="host"
          rules={[
            {
              required: true,
              message: t('page.dashboard.settings.inputOpenapiHost'),
            },
            {
              pattern: /^((https|http)?:\/\/)[^\s]+\.[^\s]+/,
              message: t('page.dashboard.settings.pleaseCheckYourHost'),
            },
          ]}
        >
          <Input
            className="popup-input"
            placeholder={t('page.dashboard.settings.host')}
            size="large"
            // No autoFocus: the panel mounts off-screen and slides in, and
            // focusing it there would scroll .popup-settings sideways.
            spellCheck={false}
          />
        </Form.Item>
        {form.getFieldValue('host') !== INITIAL_OPENAPI_URL && (
          <div className="flex justify-end">
            <Button
              type="link"
              onClick={() => form.setFieldsValue({ host: INITIAL_OPENAPI_URL })}
              className={clsx(
                'h-auto p-0 leading-none before:hidden',
                '[&_span]:text-12 [&_span]:leading-[14px] [&_span]:font-normal [&_span]:text-[#707880] [&_span]:underline'
              )}
            >
              {t('page.dashboard.settings.reset')}
            </Button>
          </div>
        )}
        <div className="flex justify-center mt-24 popup-footer">
          <Button
            type="primary"
            size="large"
            htmlType="submit"
            className="w-[200px]"
          >
            {t('page.dashboard.settings.save')}
          </Button>
        </div>
      </Form>
    </SlidePanel>
  );
};
