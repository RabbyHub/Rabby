import React from 'react';
import { Button, Modal } from 'antd';
import { useTranslation } from 'react-i18next';
import Close from '@/ui/assets/settings/update/close.svg';

type NoteBlock =
  | { kind: 'list'; items: string[] }
  | { kind: 'heading' | 'paragraph'; text: string };

const parseNotes = (notes: string) =>
  notes.split('\n').reduce<NoteBlock[]>((blocks, line) => {
    const last = blocks[blocks.length - 1];
    if (line.startsWith('- ')) {
      if (last?.kind === 'list') last.items.push(line.slice(2));
      else blocks.push({ kind: 'list', items: [line.slice(2)] });
    } else if (line.startsWith('#')) {
      blocks.push({ kind: 'heading', text: line.replace(/^#+\s*/, '') });
    } else if (line.trim()) {
      blocks.push({ kind: 'paragraph', text: line });
    }
    return blocks;
  }, []);

const ReleaseNotes = ({ notes }: { notes: string }) => (
  <div className="first-notice-notes">
    {parseNotes(notes).map((block, i) => {
      if (block.kind === 'list') {
        return (
          <ul key={i}>
            {block.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        );
      }
      return block.kind === 'heading' ? (
        <h2 key={i}>{block.text}</h2>
      ) : (
        <p key={i}>{block.text}</p>
      );
    })}
  </div>
);

export const FirstNoticeDialog = ({
  visible,
  version,
  updateContent,
  onClose,
}: {
  visible: boolean;
  version: string;
  updateContent: string;
  onClose: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      open={visible}
      title={
        <>
          <div className="first-notice-title">
            {t('page.dashboard.home.firstNotice.title')}
          </div>
          <div className="first-notice-version">V {version}</div>
        </>
      }
      className="first-notice"
      onCancel={onClose}
      centered
      width={360}
      closeIcon={<img src={Close} width={16} height={16} alt="" />}
      destroyOnHidden
      styles={{ mask: { background: 'rgba(0, 0, 0, 0.4)' } }}
      footer={
        <Button
          type="primary"
          className="first-notice-button"
          block
          onClick={onClose}
        >
          {t('page.dashboard.home.firstNotice.gotIt')}
        </Button>
      }
    >
      <ReleaseNotes notes={updateContent} />
    </Modal>
  );
};
