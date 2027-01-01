import React from 'react';
import { Link } from 'react-router-dom';
import { BrandLogo } from './BrandLogo.tsx';

export const Footer: React.FC = () => {
  return (
    <footer className="bg-[#171A22] border-t border-[#292E39] mt-auto">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 flex flex-col gap-8">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 pb-8 border-b border-[#292E39]">
          <div className="flex flex-col gap-2 max-w-sm">
            <Link to="/" aria-label="VidForge Home">
              <BrandLogo size={26} textSize="text-base" />
            </Link>
            <p className="text-xs text-[#A1A7B3] leading-relaxed">
              Utilitarian-modern creator tools to extract transcripts, download thumbnails, craft SEO metadata, and understand video content faster.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#A1A7B3]">
            <Link 
              to="/" 
              className="hover:text-white transition-colors"
            >
              Home
            </Link>
            <Link 
              to="/tools/" 
              className="hover:text-white transition-colors"
            >
              All Tools
            </Link>
            <Link 
              to="/blog/" 
              className="hover:text-white transition-colors"
            >
              Blog
            </Link>
            <Link 
              to="/about/" 
              className="hover:text-white transition-colors"
            >
              About
            </Link>
            <Link 
              to="/help/" 
              className="hover:text-white transition-colors"
            >
              Help &amp; FAQ
            </Link>
            <Link 
              to="/privacy/" 
              className="hover:text-white transition-colors"
            >
              Privacy &amp; Legal
            </Link>
            <Link 
              to="/admin" 
              rel="nofollow"
              className="text-[#6E7685] hover:text-white transition-colors"
            >
              Admin
            </Link>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-[#A1A7B3]">
          <span>© 2026 VidForge. Create Smarter. Grow Faster.</span>
          <span className="text-center sm:text-right">
            Independent third-party platform. Not affiliated with YouTube or Google LLC.
          </span>
        </div>
      </div>
    </footer>
  );
};
