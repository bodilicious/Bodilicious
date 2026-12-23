import { memo } from 'react';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  inverted?: boolean;
}

export default memo(function Logo({ size = 'md', inverted = false }: LogoProps) {
  // Using /assets/banners/logo.webp (426x184, visible wordmark 390x64 centered inside)
  // Positioned and sized to match the wordmark coordinates of the reference navbar layout
  const imgSizes = {
    sm: 'w-[132px] md:w-[169px] lg:w-[164px] xl:w-[169px]',
    md: 'w-[205px] md:w-[282px]',
    lg: 'w-[308px] md:w-[423px]',
  };
  const wrapperOffsets =
    size === 'sm' ? 'ml-[24px] md:ml-[44px] lg:ml-[18px] xl:ml-[80px]' : '';

  return (
    <div className={`flex items-center ${wrapperOffsets}`}>
      <img
        src="/assets/banners/logo.webp"
        alt="Bodilicious Logo"
        width={426}
        height={184}
        decoding="async"
        loading="eager"
        fetchPriority="high"
        className={`${imgSizes[size]} h-auto max-w-none origin-center object-contain transition-transform duration-300 hover:scale-[1.03]`}
        style={inverted ? { filter: 'brightness(0) invert(1)' } : undefined}
      />
    </div>
  );
});
