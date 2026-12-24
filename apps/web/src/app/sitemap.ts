import type { MetadataRoute } from "next";
import { PUBLIC_PAGES, SITE_URL } from "@/lib/site";

/** Both languages of every public page. */
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.flatMap((path) => {
    const en = `${SITE_URL}${path}`;
    const tr = `${en}?lang=tr`;
    const alternates = { languages: { en, tr } };
    return [
      { url: en, alternates },
      { url: tr, alternates },
    ];
  });
}
