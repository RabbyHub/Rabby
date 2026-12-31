import React, { useEffect, useState } from 'react';

/**
 * A picture the user pasted, drawn from memory. It has an address only
 * while it is drawn, and only on this page. No picture is loaded from
 * anywhere else.
 */
export const SupportImage = ({
  blob,
  alt,
  className,
}: {
  blob: Blob;
  alt: string;
  className?: string;
}) => {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    const created = URL.createObjectURL(blob);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [blob]);

  return url ? <img src={url} alt={alt} className={className} /> : null;
};
