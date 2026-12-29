import React from 'react';
import { Link } from 'react-router-dom';
import { VIDFORGE_FAQS } from '../../data/faqs.ts';

export const HelpFaqPage: React.FC = () => {
  const faqs = VIDFORGE_FAQS;

  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-10 flex flex-col gap-10">
      {/* Header */}
      <section className="flex flex-col gap-3 max-w-3xl border-b border-[#292E39] pb-8">
        <span className="font-mono text-xs text-[#568DFF] uppercase tracking-wider">
          Support &amp; Answers
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight font-display">
          Help Centre &amp; Frequently Asked Questions
        </h1>
        <p className="text-base sm:text-lg text-[#A1A7B3] leading-relaxed">
          Clear answers on transcripts, thumbnails, browser storage, and YouTube creator best practices.
        </p>
      </section>

      {/* FAQs Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {faqs.map((faq, idx) => (
          <article
            key={idx}
            className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col justify-between gap-3 shadow-xl hover:border-[#3A4150] transition-colors"
          >
            <div className="flex flex-col gap-2.5">
              <h2 className="text-base sm:text-lg font-bold text-white font-headline flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[#2878FF] text-[20px] shrink-0 pt-0.5">
                  help_outline
                </span>
                <span>{faq.q}</span>
              </h2>
              <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed pl-7">
                {faq.a}
              </p>
            </div>
            {faq.toolPath && faq.toolLabel && (
              <div className="pl-7 pt-1">
                <Link
                  to={faq.toolPath}
                  className="text-xs font-semibold text-[#568DFF] hover:text-white transition-colors"
                >
                  {faq.toolLabel} →
                </Link>
              </div>
            )}
          </article>
        ))}
      </div>

      {/* Quick Launch CTA */}
      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-white">Ready to create?</h2>
          <p className="text-xs text-[#A1A7B3]">Explore our suite of free browser creator utilities.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/tools/"
            className="px-5 py-2.5 rounded-lg bg-[#FF4545] hover:bg-[#FF5450] text-[#0B0D12] font-semibold text-sm whitespace-nowrap cursor-pointer transition-colors"
          >
            Explore All Tools →
          </Link>
          <Link
            to="/privacy/"
            className="px-4 py-2.5 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#3A4150] text-white font-semibold text-sm whitespace-nowrap transition-colors"
          >
            Privacy Notices
          </Link>
        </div>
      </section>
    </div>
  );
};
