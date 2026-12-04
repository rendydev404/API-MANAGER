import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'md' }) => {
  const dims =
    size === 'sm' ? 'h-8 w-8 rounded-lg' : size === 'lg' ? 'h-12 w-12 rounded-xl' : 'h-9 w-9 rounded-xl';

  return (
    <div
      className={`${dims} relative shrink-0 overflow-hidden border border-claude-clay/30 bg-claude-clay shadow-claudeCard`}
    >
      <img
        src="/logo.png"
        alt="Claude Budget Console Logo"
        className="h-full w-full object-cover"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).src = '/favicon.svg';
        }}
      />
    </div>
  );
};
