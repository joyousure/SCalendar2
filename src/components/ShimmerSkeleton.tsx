import React from 'react';

interface ShimmerSkeletonProps {
  variant?: 'card-grid' | 'list' | 'article';
  count?: number;
  className?: string;
}

export const ShimmerSkeleton: React.FC<ShimmerSkeletonProps> = ({
  variant = 'card-grid',
  count = 4,
  className = '',
}) => {
  if (variant === 'article') {
    return (
      <div className={`space-y-3 animate-pulse ${className}`} aria-hidden="true">
        <div className="h-6 w-2/3 rounded-lg bg-black/[0.06] dark:bg-white/[0.08]" />
        <div className="h-4 w-1/3 rounded-lg bg-black/[0.05] dark:bg-white/[0.06]" />
        <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.05] dark:border-white/[0.06] p-4 space-y-2.5">
          <div className="h-3.5 w-full rounded bg-black/[0.06] dark:bg-white/[0.08]" />
          <div className="h-3.5 w-11/12 rounded bg-black/[0.06] dark:bg-white/[0.08]" />
          <div className="h-3.5 w-4/5 rounded bg-black/[0.06] dark:bg-white/[0.08]" />
          <div className="h-3.5 w-3/4 rounded bg-black/[0.05] dark:bg-white/[0.06]" />
        </div>
      </div>
    );
  }

  if (variant === 'list') {
    return (
      <div className={`space-y-2.5 animate-pulse ${className}`} aria-hidden="true">
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="h-[68px] rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.05] dark:border-white/[0.06] p-3.5 flex items-center justify-between gap-3"
          >
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-2/5 rounded bg-black/[0.06] dark:bg-white/[0.08]" />
              <div className="h-2.5 w-3/5 rounded bg-black/[0.05] dark:bg-white/[0.06]" />
            </div>
            <div className="h-6 w-14 rounded-full bg-black/[0.05] dark:bg-white/[0.06] shrink-0" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 animate-pulse ${className}`}
      aria-hidden="true"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="h-[118px] rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.05] dark:border-white/[0.06] p-4 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <div className="h-3 w-20 rounded bg-black/[0.05] dark:bg-white/[0.06]" />
            <div className="h-5 w-12 rounded-full bg-black/[0.05] dark:bg-white/[0.06]" />
          </div>
          <div className="h-6 w-28 rounded bg-black/[0.07] dark:bg-white/[0.09]" />
          <div className="h-2.5 w-36 rounded bg-black/[0.05] dark:bg-white/[0.06]" />
        </div>
      ))}
    </div>
  );
};
