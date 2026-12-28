import React from 'react';

interface BrandLogoProps {
  size?: number;
  showText?: boolean;
  textSize?: string;
  className?: string;
  onClick?: () => void;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  showText = true,
  textSize = 'text-lg',
  className = '',
  onClick,
}) => {
  return (
    <div 
      className={`inline-flex items-center gap-2.5 select-none cursor-pointer group ${className}`}
      onClick={onClick}
    >
      <svg 
        width={size} 
        height={size} 
        viewBox="0 0 32 32" 
        fill="none" 
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="transition-transform duration-150 group-hover:scale-105"
      >
        <path d="M5 7L12.5 25H16.5L11 7H5Z" fill="#FFFFFF" />
        <path d="M15.5 7L27 16L15.5 25L18.5 16L15.5 7Z" fill="#FF4545" />
      </svg>
      {showText && (
        <span className={`font-bold tracking-tight text-white font-headline ${textSize}`}>
          VID<span className="text-[#FF4545]">FORGE</span>
        </span>
      )}
    </div>
  );
};
