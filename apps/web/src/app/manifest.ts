import type { MetadataRoute } from "next";

/**
 * Name and icons for "Add to Home Screen". It opens in the browser on purpose: a page of its own
 * has separate storage on an iPhone, so the wallet opened in Safari would seem to be gone.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Arrha",
    short_name: "Arrha",
    start_url: "/",
    display: "browser",
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    icons: [
      { src: "/emblem/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/emblem/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
