import React from 'react';
import { FaqItem } from '../../data/faqs.ts';

interface ToolFaqListProps {
  heading: string;
  faqs: FaqItem[];
}

export const ToolFaqList: React.FC<ToolFaqListProps> = ({ heading, faqs }) => {
  if (!faqs.length) return null;

  return (
    <section className="flex flex-col gap-4 pt-2">
      <h2 className="text-lg sm:text-xl font-bold text-white font-headline">
        {heading}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {faqs.map((faq) => (
          <article
            key={faq.q}
            className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-col gap-2"
          >
            <h3 className="text-sm sm:text-base font-semibold text-white flex items-start gap-2">
              <span
                className="material-symbols-outlined text-[#568DFF] text-[18px] shrink-0 pt-0.5"
                aria-hidden="true"
              >
                help_outline
              </span>
              <span>{faq.q}</span>
            </h3>
            <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed pl-6">
              {faq.a}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
};
