import type { ReactNode } from "react";

interface Props {
  title: string;
  description?: string;
  control?: ReactNode;
  /** Extra content rendered under the row (text areas, warnings). */
  children?: ReactNode;
  /** Marks the row so settings search can match it. */
  keywords?: string;
  htmlFor?: string;
}

/** Label on the left (title + muted description), control on the right. */
export function SettingRow({ title, description, control, children, keywords, htmlFor }: Props) {
  return (
    <div className="settings-row flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6" data-keywords={keywords} data-search={`${title} ${description ?? ""} ${keywords ?? ""}`.toLowerCase()}>
      <div className="min-w-0 sm:max-w-[60%]">
        <p className="text-[14px] font-medium text-ink" {...(htmlFor ? {} : {})}>
          {title}
        </p>
        {description && <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{description}</p>}
        {children}
      </div>
      {control !== undefined && <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{control}</div>}
    </div>
  );
}
