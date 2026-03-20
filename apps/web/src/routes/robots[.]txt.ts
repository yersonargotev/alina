import { createFileRoute } from "@tanstack/react-router";

import { buildRobotsTxt } from "@/lib/seo";

export const handleRobotsRequest = () => {
  return new Response(buildRobotsTxt(), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
};

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: handleRobotsRequest,
    },
  },
});
