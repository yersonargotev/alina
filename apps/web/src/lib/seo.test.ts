import { beforeEach, describe, expect, it, mock } from "bun:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

const mockedEnv = {
  VITE_SITE_URL: "https://alinareposteria.vercel.app/",
};

mock.module("@alina/env/web", () => ({
  env: mockedEnv,
}));

const {
  buildRobotsTxt,
  buildSitemapXml,
  getBaseHead,
  getCanonicalUrl,
  getLoginHead,
  getPrivatePageHead,
} = await import("./seo");

const publicDir = path.resolve(import.meta.dir, "../../public");

describe("seo helpers", () => {
  beforeEach(() => {
    mockedEnv.VITE_SITE_URL = "https://alinareposteria.vercel.app/";
  });

  it("normalizes canonical URLs without duplicate slashes", () => {
    expect(getCanonicalUrl("/")).toBe("https://alinareposteria.vercel.app");
    expect(getCanonicalUrl("/login")).toBe(
      "https://alinareposteria.vercel.app/login"
    );
  });

  it("builds login metadata as indexable", () => {
    const head = getLoginHead();

    expect(head.meta).toContainEqual({
      name: "robots",
      content: "index, follow",
    });
    expect(head.links).toContainEqual({
      rel: "canonical",
      href: "https://alinareposteria.vercel.app/login",
    });
  });

  it("includes Alina branding and favicon metadata in the root head", () => {
    const head = getBaseHead();

    expect(head.meta).toContainEqual({
      name: "apple-mobile-web-app-title",
      content: "Alina",
    });
    expect(head.meta).toContainEqual({
      property: "og:site_name",
      content: "Alina",
    });
    expect(head.links).toEqual(
      expect.arrayContaining([
        {
          rel: "icon",
          type: "image/png",
          href: "/favicon-96x96.png",
          sizes: "96x96",
        },
        {
          rel: "icon",
          type: "image/svg+xml",
          href: "/favicon.svg",
        },
        {
          rel: "shortcut icon",
          href: "/favicon.ico",
        },
        {
          rel: "apple-touch-icon",
          href: "/apple-touch-icon.png",
          sizes: "180x180",
        },
        {
          rel: "manifest",
          href: "/site.webmanifest",
        },
      ])
    );
  });

  it("builds private metadata as noindex", () => {
    const head = getPrivatePageHead("Caja", "/caja");

    expect(head.meta).toContainEqual({
      name: "robots",
      content: "noindex, nofollow",
    });
    expect(head.links).toContainEqual({
      rel: "canonical",
      href: "https://alinareposteria.vercel.app/caja",
    });
  });

  it("builds robots.txt with login allowlist and sitemap", () => {
    expect(buildRobotsTxt()).toBe(
      "User-agent: *\nAllow: /login\nDisallow: /\n\nSitemap: https://alinareposteria.vercel.app/sitemap.xml\n"
    );
  });

  it("builds sitemap.xml with the public login URL only", () => {
    expect(buildSitemapXml()).toContain(
      "<loc>https://alinareposteria.vercel.app/login</loc>"
    );
    expect(buildSitemapXml()).not.toContain("/admin");
  });

  it("keeps the published favicon and manifest assets in the web public directory", async () => {
    for (const assetPath of [
      "apple-touch-icon.png",
      "favicon-96x96.png",
      "favicon.ico",
      "favicon.svg",
      "site.webmanifest",
      "web-app-manifest-192x192.png",
      "web-app-manifest-512x512.png",
    ]) {
      expect(existsSync(path.join(publicDir, assetPath))).toBe(true);
    }

    const manifestText = await readFile(
      path.join(publicDir, "site.webmanifest"),
      {
        encoding: "utf8",
      }
    );
    const manifest = JSON.parse(manifestText) as {
      icons: Array<{ src: string }>;
      name: string;
      short_name: string;
    };

    expect(manifest.name).toBe("Alina");
    expect(manifest.short_name).toBe("Alina");
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/web-app-manifest-192x192.png" }),
        expect.objectContaining({ src: "/web-app-manifest-512x512.png" }),
      ])
    );
  });
});
