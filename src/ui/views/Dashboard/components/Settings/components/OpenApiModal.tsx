/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import React, { useEffect } from 'react';
import { Button, Form, Input } from 'antd';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { INITIAL_OPENAPI_URL } from 'consts';
import { PageHeader } from 'ui/component';
import { useDelayedVisible } from '../hooks/useDelayedVisible';
import { SlidePanel } from './SlidePanel';
import styles from './OpenApiModal.module.css';

export const OpenApiModal = ({
  visible,
  onFinish,
  onCancel,
  value,
  title,
  defaultValue = INITIAL_OPENAPI_URL,
}: {
  title?: string;
  visible: boolean;
  onFinish(host: string): void;
  value: string;
  defaultValue: string;
  onCancel(): void;
}) => {
  const { useForm } = Form;
  const { isVisible, hideThen } = useDelayedVisible(visible);
  const [form] = useForm<{ host: string }>();
  const { t } = useTranslation();

  title = title || t('page.dashboard.settings.backendServiceUrl');

  const handleSubmit = async ({ host }: { host: string }) => {
    hideThen(() => onFinish(host));
  };

  const restoreInitial = () => {
    form.setFieldsValue({
      host: defaultValue,
    });
  };

  const handleCancel = () => {
    hideThen(onCancel);
  };

  useEffect(() => {
    form.setFieldsValue({
      host: value,
    });
  }, [form, value]);

  return (
    <SlidePanel visible={visible} show={isVisible} className={styles.panel}>
      <PageHeader
        forceShowBack
        onBack={handleCancel}
        className="pt-0 mb-[28px]"
      >
        {title}
      </PageHeader>
      <Form onFinish={handleSubmit} form={form}>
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
              onClick={restoreInitial}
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
