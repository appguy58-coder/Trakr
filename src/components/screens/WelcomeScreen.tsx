import React from 'react';

interface WelcomeScreenProps {
  onCreateFirst: () => void;
  onSkip: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onCreateFirst, onSkip }) => {
  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-between bg-[#121214] px-6 py-10 text-[#F2F1EE]">
      <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center gap-7 lg:max-w-lg">
        {/* Three-circle brand motif from Welcome mockup */}
        <div
          className="flex items-center justify-center gap-3 sm:gap-4"
          aria-hidden="true"
        >
          <div className="h-24 w-24 rounded-full bg-[#53C9F0] sm:h-28 sm:w-28" />
          <div className="h-36 w-36 rounded-full bg-[#FA4A21] sm:h-44 sm:w-44" />
          <div className="h-24 w-24 rounded-full bg-[#C6F21A] sm:h-28 sm:w-28" />
        </div>

        <section className="w-full rounded-[32px] bg-[#FA4A21] p-7 text-[#111111] sm:p-8">
          <h1 className="font-display text-[clamp(2.4rem,8vw,3.5rem)] leading-[0.98] tracking-tight text-[#111111]">
            Focus on
            <br />
            what
            <br />
            matters
          </h1>
          <p className="mt-4 text-base font-medium leading-snug text-[#111111]">
            One Main project, up to two Secondary, and a next step for each.
          </p>
        </section>

        <p className="w-full rounded-[22px] bg-[#1D1D21] px-5 py-4 text-sm text-[#F2F1EE]">
          Your projects stay on this device. No account needed.
        </p>
      </div>

      <div className="mt-8 flex w-full max-w-md flex-col gap-3 lg:max-w-lg">
        <button
          type="button"
          onClick={onCreateFirst}
          className="min-h-[54px] w-full rounded-full bg-[#FA4A21] px-6 text-base font-bold text-[#111111] transition-transform active:scale-[0.99] hover:opacity-95"
        >
          Create your first project
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="min-h-[54px] w-full rounded-full bg-[#2A2A30] px-6 text-base font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
        >
          Skip for now
        </button>
      </div>
    </main>
  );
};
