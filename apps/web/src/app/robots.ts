import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * The app and the beta door stay out of search by their own "noindex", which a crawler can only
 * read when it may open them: so they are not listed here.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
