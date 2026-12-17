import React, { useEffect, useState } from 'react';
import { CarFront } from 'lucide-react';
import { resolveMediaUrl } from '../services/mediaService';

interface VehicleImageProps {
  src: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}

export const VehicleImage: React.FC<VehicleImageProps> = ({
  src,
  alt,
  className = '',
  loading = 'lazy',
}) => {
  const [resolvedSrc, setResolvedSrc] = useState<string>(
    src && !src.startsWith('media://') ? src : ''
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!src) {
      setResolvedSrc('');
      return;
    }
    if (!src.startsWith('media://')) {
      setResolvedSrc(src);
      return;
    }
    void resolveMediaUrl(src).then((url) => {
      if (active) {
        if (url) setResolvedSrc(url);
        else setFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [src]);

  if (failed || !resolvedSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#ECEEEB] text-[#555D66] p-6 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <CarFront className="h-9 w-9 text-[#8A9199] mb-2" aria-hidden="true" />
        <span className="text-xs font-medium text-[#555D66] line-clamp-2 max-w-[220px]">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
