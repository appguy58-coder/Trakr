import React from 'react';

interface WelcomeScreenProps {
  onCreateFirst: () => void;
  onSkip: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onCreateFirst, onSkip }) => {
  return (
    <main className="neon-app-canvas flex min-h-screen w-full flex-col items-center justify-between px-5 py-8 text-[#F5F4F1] sm:px-8 sm:py-10 lg:px-10">
      <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center gap-7 lg:max-w-lg">
        {/* Three-circle Neon brand motif */}
        <div
          className="flex items-center justify-center gap-3 sm:gap-4"
          aria-hidden="true"
        >
          <div className="h-24 w-24 rounded-full bg-[#42C5EB] shadow-[0_14px_38px_rgba(66,197,235,0.34)] sm:h-28 sm:w-28" />
          <div className="h-36 w-36 rounded-full bg-[#FF4B1F] shadow-[0_18px_46px_rgba(255,75,31,0.38)] sm:h-44 sm:w-44" />
          <div className="h-24 w-24 rounded-full bg-[#C1F000] shadow-[0_14px_38px_rgba(193,240,0,0.3)] sm:h-28 sm:w-28" />
        </div>

        <section className="neon-main-gradient w-full rounded-[30px] p-6 text-[#111114] sm:rounded-[34px]">
          <h1 className="font-display text-[clamp(2.4rem,8vw,3.5rem)] leading-[0.98] tracking-tight text-[#111114]">
            Focus on
            <br />
            what
            <br />
            matters
          </h1>
          <p className="mt-3 text-sm font-semibold leading-snug text-[#111114]/80 sm:text-base">
            1 Main, up to 2 Secondary, one next step each.
          </p>
        </section>

        <p className="neon-surface w-full rounded-[22px] p-5 text-center text-sm font-medium text-[#A5A3AA]">
          Saved on this device · No account needed
        </p>
      </div>

      <div className="mt-8 flex w-full max-w-md flex-col gap-3 lg:max-w-lg">
        <button
          type="button"
          onClick={onCreateFirst}
          className="min-h-[54px] w-full rounded-full bg-[#FF4B1F] px-6 text-base font-bold text-[#111114] shadow-[0_12px_28px_rgba(255,75,31,0.3)] transition-transform active:scale-[0.99] hover:bg-[#FF633B]"
        >
          Create your first project
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="min-h-[54px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-6 text-base font-semibold text-[#F5F4F1] transition-colors hover:bg-[#2F2F38]"
        >
          Skip for now
        </button>
      </div>
    </main>
  );
};
