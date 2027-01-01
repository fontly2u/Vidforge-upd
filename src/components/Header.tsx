import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BrandLogo } from './BrandLogo.tsx';
import { TOOLS_REGISTRY } from '../data/tools.ts';

interface HeaderProps {
  onOpenSearch: () => void;
  favoritesCount?: number;
}

export const Header: React.FC<HeaderProps> = ({ onOpenSearch }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [youtubeDropdownOpen, setYoutubeDropdownOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  // Keyboard shortcut listener: press "/" to open search modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
        e.preventDefault();
        onOpenSearch();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onOpenSearch]);

  const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
  const isHome = normalizedPath === '/';
  const isAllTools = normalizedPath === '/tools';
  const isAbout = normalizedPath === '/about';
  const isHelp = normalizedPath === '/help';
  const isBlog = normalizedPath === '/blog' || normalizedPath.startsWith('/blog/') || normalizedPath.startsWith('/authors/');
  const isYoutubeTool = normalizedPath.startsWith('/tools/');

  return (
    <>
      <header className="bg-[#171A22] border-b border-[#292E39] sticky top-0 z-40">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-6">
          {/* Logo & Primary Navigation */}
          <div className="flex items-center gap-8">
            <Link to="/" aria-label="VidForge Home" className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878FF]">
              <BrandLogo size={30} textSize="text-[19px]" />
            </Link>

            <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
              <Link
                to="/"
                className={`font-semibold text-sm py-5 whitespace-nowrap transition-colors border-b-2 ${
                  isHome
                    ? 'text-white border-[#2878FF]'
                    : 'text-[#A1A7B3] hover:text-white border-transparent'
                }`}
              >
                Home
              </Link>

              <Link
                to="/tools/"
                className={`font-semibold text-sm py-5 whitespace-nowrap transition-colors border-b-2 ${
                  isAllTools
                    ? 'text-white border-[#2878FF]'
                    : 'text-[#A1A7B3] hover:text-white border-transparent'
                }`}
              >
                All Tools
              </Link>

              {/* YouTube Tools Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setYoutubeDropdownOpen(!youtubeDropdownOpen)}
                  onBlur={() => setTimeout(() => setYoutubeDropdownOpen(false), 250)}
                  className={`font-semibold text-sm py-5 whitespace-nowrap transition-colors border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                    isYoutubeTool
                      ? 'text-white border-[#2878FF]'
                      : 'text-[#A1A7B3] hover:text-white border-transparent'
                  }`}
                >
                  <span>YouTube Tools</span>
                  <span className={`material-symbols-outlined text-[16px] transition-transform ${youtubeDropdownOpen ? 'rotate-180' : ''}`}>
                    expand_more
                  </span>
                </button>

                {youtubeDropdownOpen && (
                  <div className="absolute top-full left-0 w-64 bg-[#1C202A] border border-[#292E39] rounded-lg shadow-2xl py-2 z-50 flex flex-col gap-0.5 animate-in fade-in zoom-in-95 duration-100">
                    {TOOLS_REGISTRY.map((tool) => (
                      <Link
                        key={tool.id}
                        to={tool.path}
                        onClick={() => setYoutubeDropdownOpen(false)}
                        className={`w-full text-left px-4 py-2.5 hover:bg-[#222734] transition-colors flex items-center gap-3 ${
                          normalizedPath === tool.path.replace(/\/+$/, '') ? 'text-[#2878FF] bg-[#222734]/50' : 'text-white'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[18px] text-[#2878FF]">
                          {tool.icon}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold truncate">{tool.shortName}</p>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <Link
                to="/blog/"
                className={`font-semibold text-sm py-5 whitespace-nowrap transition-colors border-b-2 ${
                  isBlog
                    ? 'text-white border-[#2878FF]'
                    : 'text-[#A1A7B3] hover:text-white border-transparent'
                }`}
              >
                Blog
              </Link>

              <Link
                to="/about/"
                className={`font-semibold text-sm py-5 whitespace-nowrap transition-colors border-b-2 ${
                  isAbout
                    ? 'text-white border-[#2878FF]'
                    : 'text-[#A1A7B3] hover:text-white border-transparent'
                }`}
              >
                About
              </Link>

              <Link
                to="/help/"
                className={`font-semibold text-sm py-5 whitespace-nowrap transition-colors border-b-2 ${
                  isHelp
                    ? 'text-white border-[#2878FF]'
                    : 'text-[#A1A7B3] hover:text-white border-transparent'
                }`}
              >
                Help
              </Link>
            </nav>
          </div>

          {/* Search Bar & Mobile Hamburger */}
          <div className="flex items-center gap-3">
            {/* Desktop Search Trigger */}
            <div 
              onClick={onOpenSearch}
              className="relative hidden md:flex items-center w-64 cursor-pointer group"
            >
              <span className="material-symbols-outlined text-[18px] text-[#A1A7B3] group-hover:text-[#2878FF] absolute left-3 pointer-events-none transition-colors">
                search
              </span>
              <div className="w-full h-10 pl-9 pr-10 rounded-lg bg-[#0B0D12] border border-[#292E39] group-hover:border-[#2878FF]/60 flex items-center text-[#A1A7B3] text-sm font-body transition-colors">
                <span>Search tools...</span>
              </div>
              <kbd className="absolute right-2.5 px-1.5 py-0.5 text-[11px] font-mono text-[#A1A7B3] bg-[#1C202A] border border-[#292E39] rounded pointer-events-none">
                /
              </kbd>
            </div>

            {/* Mobile Search Button -> directly opens search modal or navigates */}
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search tools"
              className="inline-flex md:hidden items-center justify-center w-11 h-11 rounded-lg bg-[#1C202A] border border-[#292E39] text-white hover:border-[#2878FF] cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">search</span>
            </button>

            {/* Mobile Menu Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex md:hidden items-center justify-center w-11 h-11 rounded-lg bg-[#1C202A] border border-[#292E39] text-white hover:border-[#2878FF] cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Drawer (matching 17._mobile_navigation_state/code.html) */}
      {mobileMenuOpen && (
        <div 
          className="fixed inset-0 z-50 bg-black/80 flex flex-col backdrop-blur-xs md:hidden animate-in fade-in duration-150"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div 
            className="w-full max-w-sm ml-auto bg-[#171A22] h-full flex flex-col border-l border-[#292E39] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="border-b border-[#292E39] px-4 h-14 flex items-center justify-between">
              <Link 
                to="/" 
                onClick={() => setMobileMenuOpen(false)}
              >
                <BrandLogo size={24} textSize="text-base" />
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-[#1C202A] border border-[#292E39] text-white cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* Navigation Links */}
            <nav className="flex-1 px-4 py-6 flex flex-col gap-6 overflow-y-auto">
              <div className="flex flex-col gap-2">
                <Link
                  to="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`min-h-[44px] px-4 rounded-lg font-semibold text-sm flex items-center justify-between ${
                    isHome
                      ? 'bg-[#1C202A] border border-[#292E39] text-white'
                      : 'text-[#A1A7B3] hover:bg-[#1C202A]'
                  }`}
                >
                  <span>Home</span>
                  <span className="material-symbols-outlined text-[18px] text-[#568DFF]">home</span>
                </Link>

                <Link
                  to="/tools/"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`min-h-[44px] px-4 rounded-lg font-semibold text-sm flex items-center justify-between ${
                    isAllTools
                      ? 'bg-[#1C202A] border border-[#292E39] text-white'
                      : 'text-[#A1A7B3] hover:bg-[#1C202A]'
                  }`}
                >
                  <span>All Tools</span>
                  <span className="material-symbols-outlined text-[18px]">apps</span>
                </Link>

                <Link
                  to="/blog/"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`min-h-[44px] px-4 rounded-lg font-semibold text-sm flex items-center justify-between ${
                    isBlog
                      ? 'bg-[#1C202A] border border-[#292E39] text-white'
                      : 'text-[#A1A7B3] hover:bg-[#1C202A]'
                  }`}
                >
                  <span>Blog &amp; Guides</span>
                  <span className="material-symbols-outlined text-[18px]">menu_book</span>
                </Link>

                <Link
                  to="/about/"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`min-h-[44px] px-4 rounded-lg font-semibold text-sm flex items-center justify-between ${
                    isAbout
                      ? 'bg-[#1C202A] border border-[#292E39] text-white'
                      : 'text-[#A1A7B3] hover:bg-[#1C202A]'
                  }`}
                >
                  <span>About VidForge</span>
                  <span className="material-symbols-outlined text-[18px]">info</span>
                </Link>

                <Link
                  to="/help/"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`min-h-[44px] px-4 rounded-lg font-semibold text-sm flex items-center justify-between ${
                    isHelp
                      ? 'bg-[#1C202A] border border-[#292E39] text-white'
                      : 'text-[#A1A7B3] hover:bg-[#1C202A]'
                  }`}
                >
                  <span>Help &amp; FAQ</span>
                  <span className="material-symbols-outlined text-[18px]">help</span>
                </Link>
              </div>

              {/* YouTube Tools Sub-section */}
              <div className="border-t border-[#292E39] pt-5 flex flex-col gap-2">
                <span className="text-xs font-semibold text-[#A1A7B3] uppercase tracking-wider px-2">
                  YouTube Tools
                </span>
                {TOOLS_REGISTRY.map((tool) => (
                  <Link
                    key={tool.id}
                    to={tool.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`py-2.5 px-3 text-left font-medium text-sm flex items-center gap-3 rounded-lg hover:bg-[#1C202A] transition-colors ${
                      normalizedPath === tool.path.replace(/\/+$/, '') ? 'text-[#2878FF] font-semibold bg-[#1C202A]/60' : 'text-white'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px] text-[#2878FF]">
                      {tool.icon}
                    </span>
                    <span>{tool.name}</span>
                  </Link>
                ))}
              </div>
            </nav>

            {/* Drawer Footer */}
            <div className="border-t border-[#292E39] px-4 py-4 text-xs text-[#A1A7B3] flex items-center justify-between">
              <span>Create Smarter. Grow Faster.</span>
              <span className="text-[11px] text-[#25C685]">v1.0 Ready</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
