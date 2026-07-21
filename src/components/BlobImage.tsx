import { useEffect, useState } from 'react';

interface Props {
  blob?: Blob | null;
  alt?: string;
  className?: string;
}

/** Renders an <img> from a Blob, managing the object URL lifecycle. */
export default function BlobImage({ blob, alt = '', className }: Props) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);

  if (!url) return null;
  return <img src={url} alt={alt} className={className} />;
}
