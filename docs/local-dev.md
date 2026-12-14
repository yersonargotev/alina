# Desarrollo local (turso dev)

## Requisitos

Turso CLI (`turso --version`), que incluye el servidor local `sqld`. No hace falta Docker ni iniciar sesión en Turso.

## Encender

```bash
# 1. Base de datos local en http://127.0.0.1:8080, guardada en ./local.db (ignorada por git).
#    Déjala corriendo en su propia terminal.
turso dev --db-file local.db

# 2. Apuntar la app a local (crea apps/web/.env si no existe)
cp apps/web/.env.example apps/web/.env

# 3. Aplicar las migraciones (primera vez y tras cada migración nueva)
bun run db:migrate

# 4. Usuarios de prueba
bun -F @alina/db seed:users

# 5. App
bun -F web dev
```

Listo cuando `GET http://localhost:3001/login` responde 200. Usuarios y password en `AGENTS.md` (E2E Playwright Workflow).

## Servicios locales

| Servicio | URL                   |
| -------- | --------------------- |
| App      | http://localhost:3001 |
| DB       | http://127.0.0.1:8080 |

`bun run db:studio` abre Drizzle Studio sobre la DB de `apps/web/.env`.

## Cambiar entre nube y local

`apps/web/.env` es el único archivo que decide a qué DB apunta todo (drizzle, seed, E2E). Guarda cada variante con sufijo y copia la que necesites:

```bash
cp apps/web/.env apps/web/.env.cloud.bak   # una vez, para no perder la nube
cp apps/web/.env.cloud.bak apps/web/.env    # volver a nube
cp apps/web/.env.example apps/web/.env      # volver a local
```

## Producción (Cloudflare Workers + Turso Cloud)

`bun -F web dev` ya corre la app como Worker en `workerd` (plugin de Vite de Cloudflare); el Worker lee las variables de `apps/web/.env` a través de `cloudflare:workers`. Desplegado, las lee de los secrets del Worker. `apps/web/wrangler.jsonc` lista los requeridos y fija `placement.region` en `aws:us-east-1`, la región de la DB: cada sentencia de una transacción es un viaje al primario de Turso mientras se tiene el único lock de escritura.

Desplegar en `workers.dev` (cuenta en Workers Paid; desde `apps/web`):

```bash
bunx wrangler whoami                       # sesión propia de Wrangler; si falta: bunx wrangler login
# Una vez, y cada vez que cambien. Cada comando pide el valor.
bunx wrangler secret put TURSO_DATABASE_URL         # libsql://…turso.io
bunx wrangler secret put TURSO_AUTH_TOKEN           # token de la DB
bunx wrangler secret put BETTER_AUTH_SECRET         # openssl rand -base64 32
bunx wrangler secret put BETTER_AUTH_URL            # https://alina.<subdominio>.workers.dev
bunx wrangler secret put CORS_ORIGIN                # el mismo origen
bunx wrangler secret put BETTER_AUTH_ALLOWED_HOSTS  # alina.<subdominio>.workers.dev (nunca *.workers.dev)
VITE_SITE_URL=https://alina.<subdominio>.workers.dev bun run deploy
```

Con `BETTER_AUTH_URL` en `https://` las cookies son `Secure` y el rate limit de login queda activo, contado por `cf-connecting-ip`; en `http://localhost` ambos se apagan. Tras cambiar `wrangler.jsonc`, regenera los tipos con `bun -F web cf-typegen` (CI verifica que estén al día).

Para aplicar migraciones a la nube, pasa `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` solo a ese comando (ganan sobre `apps/web/.env`):

```bash
TURSO_DATABASE_URL=libsql://… TURSO_AUTH_TOKEN=… bun -F @alina/db db:migrate
```

No corras `seed:users` ni E2E contra la nube: borran pedidos.

## Apagar

Ctrl+C en la terminal de `turso dev`. Los datos quedan en `local.db`; bórralo (`rm local.db*`) para empezar de cero y repite los pasos 3 y 4.

## Pruebas

- `bun -F @alina/api test:integration` crea una DB `file:` temporal, aplica las migraciones y la borra al terminar. No usa `apps/web/.env`.
- `bun packages/api/integration/run.ts --e2e` levanta su propio `turso dev` con una DB temporal y la app en el puerto 3104.

## Gotchas

- Las pantallas en vivo (cocina, caja, mesera, admin) se refrescan por sondeo cada ~5 s.
- Si `bun dev` levanta en otro puerto (3002, 3003…), un servidor viejo sigue ocupando el 3001: mátalo (`lsof -ti:3001 | xargs kill -9`) y reintenta.
- Si `turso dev` falla con "address already in use", otro proceso ocupa el 8080: usa `--port` y ajusta `TURSO_DATABASE_URL`.
- `seed:users` y `global-setup.ts` borran pedidos: nunca los apuntes a una DB compartida (ver Safety Notes en `AGENTS.md`).
