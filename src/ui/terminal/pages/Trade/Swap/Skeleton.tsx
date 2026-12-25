import React from 'react';
import styles from './Skeleton.module.css';

export function Skeleton({ className }: { className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`${styles.skeleton} inline-block shrink-0 rounded-[6px] align-middle ${className}`}
    />
  );
}
