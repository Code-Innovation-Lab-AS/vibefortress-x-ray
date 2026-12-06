/* Under every result, also "nothing found" (US4, T048): the way from the free tool to Vibefortress, in the site's
   normal style and never a pop-up. Plain links: leaving the tool page is a full load (D-711). `ref=x-ray` lets the
   server's access log count followed links (D-703); nothing about the file is sent. */
import { S } from "../core/strings";

export function CallToAction() {
  return (
    <aside aria-labelledby="xr-cta" className="grid gap-3 rounded-[12px] p-5 ring-1 ring-inset ring-line-strong sm:flex sm:items-center sm:justify-between">
      <div>
        <h3 id="xr-cta" className="text-[1.1rem]">{S.ctaTitle}</h3>
        <p className="mt-1 text-[15px] text-muted">{S.ctaText}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href="/install?ref=x-ray" className="inline-flex min-h-[44px] items-center rounded-[8px] bg-ink px-4 text-[15px] text-bg">{S.ctaPrimary}</a>
        <a href="/product?ref=x-ray" className="inline-flex min-h-[44px] items-center rounded-[8px] px-4 text-[15px] ring-1 ring-inset ring-line-strong hover:bg-bg-soft">{S.ctaSecondary}</a>
      </div>
    </aside>
  );
}
