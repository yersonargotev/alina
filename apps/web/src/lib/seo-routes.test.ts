import { describe, expect, it } from "bun:test";

import { handleRobotsRequest } from "@/routes/robots[.]txt";
import { handleSitemapRequest } from "@/routes/sitemap[.]xml";

import { buildRobotsTxt, buildSitemapXml } from "./seo";

describe("SEO route handlers", () => {
  it("serves robots.txt with the expected SEO payload", async () => {
    const response = handleRobotsRequest();

    expect(response.headers.get("Content-Type")).toBe(
      "text/plain; charset=utf-8"
    );
    expect(await response.text()).toBe(buildRobotsTxt());
  });

  it("serves sitemap.xml with the expected SEO payload", async () => {
    const response = handleSitemapRequest();

    expect(response.headers.get("Content-Type")).toBe(
      "application/xml; charset=utf-8"
    );
    expect(await response.text()).toBe(buildSitemapXml());
  });
});
