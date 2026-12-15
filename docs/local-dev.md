# Desarrollo local (Cloudflare Workers + Turso)

La app corre como un Worker de Cloudflare sobre una base libSQL (Turso). En local, `vite dev` ejecuta ese Worker en `workerd` y `turso dev` sirve la base. No hace falta Docker ni iniciar sesión en Cloudflare o Turso.

## Requisitos

- Bun 1.4.5 (`bun --version`; la versión está fijada en `packageManager`).
- Turso CLI (`turso --version`), que incluye el servidor local `sqld`: `brew install tursodatabase/tap/turso` o `curl -sSfL https://get.tur.so/install.sh | bash`.
- Para E2E, Chromium de Playwright (una vez por máquina): `bunx playwright install chromium` desde `apps/web`.

## Encender (clon nuevo)

```bash
# 1. Dependencias
bun install

# 2. Base de datos local en http://127.0.0.1:8080, guardada en ./local.db (ignorada por git).
#    Déjala corriendo en su propia terminal.
turso dev --db-file local.db

# 3. Variables locales (crea apps/web/.env si no existe)
cp apps/web/.env.example apps/web/.env

# 4. Aplicar las migraciones (primera vez y tras cada migración nueva)
bun run db:migrate

# 5. Usuarios de prueba (borra los pedidos de la DB local)
bun -F @alina/db seed:users

# 6. Configuración de notificaciones por defecto (sin ella no suena ni aparece
#    ninguna notificación). No borra nada y conserva lo que el admin cambió.
bun -F @alina/db seed:notification-config

# 7. App
bun -F web dev
```

Listo cuando `GET http://localhost:3001/login` responde 200. Usuarios y password en `AGENTS.md` (E2E Playwright Workflow).

## Servicios locales

| Servicio | URL                   |
| -------- | --------------------- |
| App      | http://localhost:3001 |
| DB       | http://127.0.0.1:8080 |

La app sirve también la API: tRPC en `/trpc` y Better Auth en `/api/auth`. `bun run db:studio` abre Drizzle Studio sobre la DB de `apps/web/.env`.

## Variables y secretos

`apps/web/.env` es el único archivo de variables en local y decide a qué DB apunta todo:

- `bun -F web dev`: el plugin de Vite de Cloudflare se lo pasa al Worker, que lo lee a través de `cloudflare:workers`.
- Scripts de Bun (`db:migrate`, `db:studio`, `seed:users`, `seed:notification-config`, `test:e2e`): lo leen con dotenv; las variables ya definidas en el entorno ganan.

No crees `apps/web/.dev.vars`: si existe, Wrangler lo usa en lugar de `.env` y el Worker vería variables distintas de las de los scripts. Desplegado, el Worker toma las variables de sus secrets (ver Producción); `VITE_SITE_URL` se fija al construir.

## Tiempo real

Las pantallas en vivo (cocina, caja, mesera, admin) se actualizan sin recargar. El transporte vive en `packages/realtime` y corre dentro del mismo Worker: `bun -F web dev` no necesita otro servicio.

## Agentes (MCP)

La app es también un servidor MCP en `/mcp`, con Better Auth como servidor OAuth (ADR 0007). Para conectar Claude Code a la app local:

```bash
claude mcp add --transport http alina-local http://localhost:3001/mcp
```

Al conectar se abre el login de Alina y una página de consentimiento; el agente actúa con el rol de quien inició sesión. Los clientes se identifican con un Client ID Metadata Document (su `client_id` es la URL https del documento; Alina solo lo descarga de hosts públicos, sin seguir redirecciones, en 5 s y hasta 5 KB) o se registran como clientes públicos. Los access tokens duran 1 hora y los refresh tokens 30 días; cada refresh token sirve una sola vez. Los campos de entrada y salida de las herramientas van en snake_case (`encargo_id`, `selling_price`); el dinero y las cantidades, como cadenas decimales exactas. Cada llamada a una herramienta deja una línea `mcp_tool_call` en el log del Worker. Cada persona ve y revoca sus apps en el menú de perfil, "Aplicaciones conectadas"; una app revocada recibe 401 en su siguiente llamada y debe pedir consentimiento otra vez.

### CLI `alina`

`apps/cli` es un cliente MCP del mismo `/mcp`: sus comandos salen de `tools/list`, así que una herramienta nueva en el servidor aparece sin tocar el CLI. Se compila a un solo binario y se instala en `~/.local/bin` (o en `ALINA_INSTALL_DIR`); no se publica en ningún registro.

```bash
bun -F @alina/cli install-local                  # compila apps/cli/dist/alina y lo copia al PATH
alina login --server http://localhost:3001      # o ALINA_URL; por defecto, producción
alina whoami
alina tools                                      # herramientas con su descripción
alina list_categories --json                     # --json imprime el contenido estructurado
alina create_category --name Postres --sort-order 2   # una opción por campo (--sort-order o --sort_order)
echo '{"name":"Panes"}' | alina create_category --input -   # entrada anidada como JSON
alina logout
```

`login` usa el device authorization grant: muestra un código que apruebas en `/device` con tu sesión de Alina abierta. Los tokens se guardan en el llavero del sistema (servicio `alina`, una entrada por servidor; en Linux necesita libsecret) y se renuevan solos. Si una herramienta exige `operation_id` y no lo pasas, el CLI genera uno y lo imprime en stderr para reintentar con `--operation-id`. Un error de la API sale por stderr con su mensaje en español y código de salida 1.

## Pruebas

- Unitarias (como en CI): `git ls-files -z '*.test.ts' '*.test.tsx' | VITE_SITE_URL=http://127.0.0.1:3104 xargs -0 -n1 bun test --no-env-file`.
- Integración: `bun -F @alina/api test:integration` crea una DB `file:` temporal, aplica las migraciones y la borra al terminar. No usa `apps/web/.env`. Para correr solo algunas suites: `bun -F @alina/api test:integration -- pricing harness`.
- E2E: `bun packages/api/integration/run.ts --e2e` levanta su propio `turso dev` con una DB temporal, siembra usuarios y datos, y corre Playwright contra la app en el puerto 3104. No usa `apps/web/.env` y es lo que corre CI. Con `--serve` en lugar de `--e2e` deja esa app temporal abierta para probar a mano.
- `bun -F web test:e2e` corre Playwright contra la DB de `apps/web/.env` (app en el 3001; la levanta si no está corriendo). Su `global-setup.ts` borra todos los pedidos y turnos de caja de esa DB.

## Producción (Cloudflare Workers + Turso Cloud)

`apps/web/wrangler.jsonc` lista los secrets requeridos y fija `placement.region` en `aws:us-east-1`, la región de la DB: cada sentencia de una transacción es un viaje al primario de Turso mientras se tiene el único lock de escritura.

Cada push a `main` que pasa CI se despliega solo: el job `deploy` de `.github/workflows/ci.yml` aplica las migraciones a Turso Cloud y después corre `bun -F web deploy`. Los secrets del Worker (abajo) siguen viviendo en Cloudflare; el deploy no los toca.

Configuración única del environment `production` en GitHub:

| Nombre | Tipo | Valor |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | secret | token con la plantilla "Edit Cloudflare Workers" |
| `TURSO_DATABASE_URL` | secret | `libsql://…turso.io` |
| `TURSO_AUTH_TOKEN` | secret | token de la DB (`turso db tokens create <db>`) |
| `CLOUDFLARE_ACCOUNT_ID` | variable | ID de la cuenta (`bunx wrangler whoami`) |
| `VITE_SITE_URL` | variable | `https://alina.<subdominio>.workers.dev` |

```bash
gh secret set CLOUDFLARE_API_TOKEN --env production   # cada comando pide el valor
gh secret set TURSO_DATABASE_URL --env production
gh secret set TURSO_AUTH_TOKEN --env production
gh variable set CLOUDFLARE_ACCOUNT_ID --env production --body <id>
gh variable set VITE_SITE_URL --env production --body https://alina.<subdominio>.workers.dev
```

Secrets del Worker y deploy manual (cuenta en Workers Paid; desde `apps/web`):

```bash
bunx wrangler whoami                       # sesión propia de Wrangler; si falta: bunx wrangler login
# Una vez, y cada vez que cambien. Cada comando pide el valor.
bunx wrangler secret put TURSO_DATABASE_URL         # libsql://…turso.io
bunx wrangler secret put TURSO_AUTH_TOKEN           # token de la DB
bunx wrangler secret put BETTER_AUTH_SECRET         # openssl rand -base64 32
bunx wrangler secret put BETTER_AUTH_URL            # https://alina.<subdominio>.workers.dev
bunx wrangler secret put CORS_ORIGIN                # el mismo origen
bunx wrangler secret put BETTER_AUTH_ALLOWED_HOSTS  # alina.<subdominio>.workers.dev (nunca *.workers.dev)
# Solo si hace falta desplegar sin pasar por CI:
VITE_SITE_URL=https://alina.<subdominio>.workers.dev bun run deploy
```

Con `BETTER_AUTH_URL` en `https://` las cookies son `Secure` y el rate limit de login queda activo, contado por `cf-connecting-ip`; en `http://localhost` ambos se apagan. Tras cambiar `wrangler.jsonc`, regenera los tipos con `bun -F web cf-typegen` (CI verifica que estén al día).

CI aplica las migraciones en cada deploy. Para aplicarlas a mano, pasa `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` solo a ese comando (ganan sobre `apps/web/.env`); no los guardes en `apps/web/.env`:

```bash
TURSO_DATABASE_URL=libsql://… TURSO_AUTH_TOKEN=… bun -F @alina/db db:migrate
```

Una base nueva no muestra notificaciones hasta cargar su configuración por defecto. Hazlo una vez tras las migraciones, igual que arriba; solo inserta las filas que falten, así que no pisa lo que el admin haya cambiado (también puede restaurarla desde Admin → Notificaciones):

```bash
TURSO_DATABASE_URL=libsql://… TURSO_AUTH_TOKEN=… bun -F @alina/db seed:notification-config
```

No corras `seed:users` ni E2E contra la nube: borran pedidos.

## Apagar y empezar de cero

Ctrl+C en las terminales de la app y de `turso dev`. Los datos quedan en `local.db`; para empezar de cero, con `turso dev` apagado bórralo (`rm local.db*`) y repite los pasos 2, 4, 5 y 6.

## Gotchas

- Si `bun dev` levanta en otro puerto (3002, 3003…), un servidor viejo sigue ocupando el 3001: mátalo (`lsof -ti:3001 | xargs kill -9`) y reintenta.
- Si `turso dev` falla con "address already in use", otro proceso ocupa el 8080: usa `--port` y ajusta `TURSO_DATABASE_URL` en `apps/web/.env`.
- `seed:users` y `global-setup.ts` borran pedidos: nunca los apuntes a una DB compartida (ver Safety Notes en `AGENTS.md`).
