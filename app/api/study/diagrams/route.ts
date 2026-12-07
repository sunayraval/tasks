import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export interface CommonsDiagramItem {
  title: string;
  imageUrl: string;
  originalUrl: string;
  pageUrl: string;
  description: string;
  license: string;
  author: string;
  width: number;
  height: number;
  isSvg: boolean;
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanSearchQuery(raw: string): string {
  return raw
    .replace(/^(mastery curriculum|study curriculum|module\s*\d+|lesson\s*\d+|unit\s*\d+)\s*[:\-–]\s*/i, "")
    .replace(/\b(quickly|teach me about|explain|introduction to|overview of|intuition|notation|core formulas|basics of|fundamentals of|and|the)\b/gi, " ")
    .replace(/[:;,()[\]{}|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

interface CommonsPage {
  pageid?: number;
  title?: string;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    mime?: string;
    width?: number;
    height?: number;
    extmetadata?: Record<string, { value?: string }>;
  }>;
}

async function queryWikimediaCommons(
  searchTerm: string,
  limit: number
): Promise<CommonsDiagramItem[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: searchTerm,
    gsrlimit: String(Math.min(20, Math.max(limit * 3, 12))),
    prop: "imageinfo",
    iiprop: "url|extmetadata|mime|size",
    iiurlwidth: "1200",
    origin: "*",
  });

  const url = `https://commons.wikimedia.org/w/api.php?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent": "KiteStudyApp/1.0 (https://github.com/sunayraval/tasks)",
      Accept: "application/json",
    },
    next: { revalidate: 3600 },
  });

  if (!res.ok) return [];
  const data = (await res.json()) as {
    query?: { pages?: Record<string, CommonsPage> };
  };

  const pages = Object.values(data.query?.pages || {});
  const scored: Array<{ score: number; item: CommonsDiagramItem }> = [];

  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;

    const mime = (info.mime || "").toLowerCase();
    const isSvg = mime === "image/svg+xml";
    const isImage =
      isSvg ||
      mime === "image/png" ||
      mime === "image/jpeg" ||
      mime === "image/webp";
    if (!isImage) continue;

    const width = info.width || 0;
    const height = info.height || 0;
    if (!isSvg && (width < 260 || height < 180)) continue;

    const rawTitle = page.title || "";
    const cleanTitle = rawTitle
      .replace(/^File:/i, "")
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/_/g, " ")
      .trim();

    const lowerTitle = cleanTitle.toLowerCase();
    // Skip flags, logos, icons, maps, or non-English-only duplicates when possible
    if (
      /\b(icon|logo|flag of|coat of arms|signature|portrait|stamp)\b/i.test(
        lowerTitle
      )
    ) {
      continue;
    }

    const imageUrl = info.thumburl || info.url || "";
    if (!imageUrl) continue;

    const meta = info.extmetadata || {};
    const description = stripHtml(meta.ImageDescription?.value || "").slice(
      0,
      240
    );
    const license =
      stripHtml(meta.LicenseShortName?.value || "") || "Wikimedia Commons";
    const author = stripHtml(meta.Artist?.value || "").slice(0, 80);

    // Rank crisp labeled diagrams highest
    let score = 0;
    if (isSvg) score += 35;
    if (mime === "image/png") score += 18;
    if (/\b(diagram|schema|schematic|cycle|stages|structure|anatomy|pathway|mechanism|overview|labeled|en)\b/i.test(lowerTitle)) {
      score += 25;
    }
    if (/\b(es|fr|de|ru|zh|ja|ar|pl|pt|it|nl|hu|he|uk|cs|tr)\b/i.test(lowerTitle.split(/[\s\-()]+/).pop() || "")) {
      score -= 18;
    }
    if (width >= 600) score += 8;
    if (description.length > 20) score += 5;

    scored.push({
      score,
      item: {
        title: cleanTitle,
        imageUrl,
        originalUrl: info.url || imageUrl,
        pageUrl:
          info.descriptionurl ||
          `https://commons.wikimedia.org/wiki/${encodeURIComponent(rawTitle)}`,
        description,
        license,
        author,
        width,
        height,
        isSvg,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score);

  const deduped: CommonsDiagramItem[] = [];
  const seenUrls = new Set<string>();
  for (const entry of scored) {
    if (seenUrls.has(entry.item.originalUrl)) continue;
    seenUrls.add(entry.item.originalUrl);
    deduped.push(entry.item);
    if (deduped.length >= limit) break;
  }

  return deduped;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawQuery = (searchParams.get("q") || "").trim();
    const limit = Math.min(8, Math.max(1, Number(searchParams.get("limit") || 5)));

    if (!rawQuery) {
      return NextResponse.json(
        { error: "Missing search query `q`." },
        { status: 400 }
      );
    }

    const cleaned = cleanSearchQuery(rawQuery) || rawQuery;

    // 1. Try diagram-biased search first for textbook-style labeled visuals
    const hasDiagramWord = /\b(diagram|structure|cycle|stages|anatomy|pathway|schematic)\b/i.test(
      cleaned
    );
    const primaryQuery = hasDiagramWord ? cleaned : `${cleaned} diagram`;
    let diagrams = await queryWikimediaCommons(primaryQuery, limit);

    // 2. If few results, also query without the extra "diagram" keyword and merge
    if (diagrams.length < 3 && !hasDiagramWord) {
      const fallback = await queryWikimediaCommons(cleaned, limit);
      const seen = new Set(diagrams.map((d) => d.originalUrl));
      for (const item of fallback) {
        if (!seen.has(item.originalUrl)) {
          diagrams.push(item);
          seen.add(item.originalUrl);
        }
        if (diagrams.length >= limit) break;
      }
    }

    return NextResponse.json({
      query: cleaned,
      diagrams,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to fetch diagrams from Wikimedia Commons.",
        diagrams: [],
      },
      { status: 500 }
    );
  }
}
