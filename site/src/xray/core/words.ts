/* Word counts with Unicode word segmentation, so Chinese, Thai or Arabic count as well as English. */
let seg: Intl.Segmenter | null = null;
export function countWords(text: string): number {
  if (!text.trim()) return 0;
  seg ??= new Intl.Segmenter(undefined, { granularity: "word" });
  let n = 0;
  for (const s of seg.segment(text)) if (s.isWordLike) n++;
  return n;
}
