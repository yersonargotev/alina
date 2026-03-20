import { env } from "@pan-de-yuca/env/web";

const BRAND_NAME = "Alina";
const DEFAULT_TITLE = `${BRAND_NAME} | Pedidos, caja y cocina en un solo lugar`;
const DEFAULT_DESCRIPTION =
  "Alina centraliza pedidos, cocina, caja y administracion para operar tu negocio desde una sola app.";
const LOGIN_PATH = "/login";
const TRAILING_SLASH_PATTERN = /\/$/;

const FAVICON_LINKS = [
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
] as const;

interface PageSeoOptions {
  description?: string;
  follow: boolean;
  index: boolean;
  path: string;
  title: string;
}

const normalizePath = (path: string): string => {
  if (path === "") {
    return "/";
  }

  return path.startsWith("/") ? path : `/${path}`;
};

const getSiteUrl = (): string => {
  return env.VITE_SITE_URL.replace(TRAILING_SLASH_PATTERN, "");
};

export const getCanonicalUrl = (path: string): string => {
  const normalizedPath = normalizePath(path);

  if (normalizedPath === "/") {
    return getSiteUrl();
  }

  return `${getSiteUrl()}${normalizedPath}`;
};

const getRobotsContent = ({
  follow,
  index,
}: {
  follow: boolean;
  index: boolean;
}): string => {
  return `${index ? "index" : "noindex"}, ${follow ? "follow" : "nofollow"}`;
};

export const getBaseHead = () => ({
  meta: [
    {
      title: DEFAULT_TITLE,
    },
    {
      name: "description",
      content: DEFAULT_DESCRIPTION,
    },
    {
      name: "apple-mobile-web-app-title",
      content: BRAND_NAME,
    },
    {
      property: "og:site_name",
      content: BRAND_NAME,
    },
    {
      property: "og:locale",
      content: "es_ES",
    },
    {
      name: "twitter:card",
      content: "summary",
    },
  ],
  links: [...FAVICON_LINKS],
});

export const getPageHead = ({
  description = DEFAULT_DESCRIPTION,
  follow,
  index,
  path,
  title,
}: PageSeoOptions) => {
  const canonicalUrl = getCanonicalUrl(path);

  return {
    meta: [
      {
        title,
      },
      {
        name: "description",
        content: description,
      },
      {
        name: "robots",
        content: getRobotsContent({ follow, index }),
      },
      {
        property: "og:type",
        content: "website",
      },
      {
        property: "og:title",
        content: title,
      },
      {
        property: "og:description",
        content: description,
      },
      {
        property: "og:url",
        content: canonicalUrl,
      },
      {
        name: "twitter:title",
        content: title,
      },
      {
        name: "twitter:description",
        content: description,
      },
    ],
    links: [
      {
        rel: "canonical",
        href: canonicalUrl,
      },
    ],
  };
};

export const getLoginHead = () => {
  return getPageHead({
    title: `${BRAND_NAME} | Inicia sesion en tu punto de venta`,
    description:
      "Accede a Alina para administrar pedidos, caja, cocina y operaciones diarias desde una sola plataforma.",
    index: true,
    follow: true,
    path: LOGIN_PATH,
  });
};

export const getPrivatePageHead = (title: string, path: string) => {
  return getPageHead({
    title: `${BRAND_NAME} | ${title}`,
    description:
      "Area operativa interna de Alina para gestionar pedidos, caja, cocina y administracion.",
    index: false,
    follow: false,
    path,
  });
};

export const getRedirectPageHead = () => {
  return getPageHead({
    title: `${BRAND_NAME} | Redireccionando al acceso`,
    description:
      "Punto de entrada tecnico de Alina que redirecciona a la ruta correcta segun la sesion activa.",
    index: false,
    follow: false,
    path: "/",
  });
};

export const buildRobotsTxt = (): string => {
  return `User-agent: *\nAllow: /login\nDisallow: /\n\nSitemap: ${getCanonicalUrl("/sitemap.xml")}\n`;
};

export const buildSitemapXml = (): string => {
  const loginUrl = getCanonicalUrl(LOGIN_PATH);

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${loginUrl}</loc>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`;
};
