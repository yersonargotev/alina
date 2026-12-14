# Desarrollo local (Supabase local)

## Requisitos

Docker en ejecución y Supabase CLI (`supabase --version`).

## Encender

```bash
# 1. Levantar la pila local (primera vez descarga imágenes, tarda minutos)
cd packages/db && supabase start

# 2. Apuntar la app a local (crea apps/web/.env si no existe)
cp apps/web/.env.example apps/web/.env

# 3. Aplicar schema (solo la primera vez o tras `supabase db reset`)
bun run db:push
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres" bun -e "
import { Client } from 'pg';
import { readFileSync } from 'fs';
const c = new Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
for (const f of ['src/migrations/0001_admin_plugin.sql','src/migrations/0005_cash_shifts.sql','src/migrations/0010_stock_corrections.sql']) {
  await c.query(readFileSync(f,'utf8').replaceAll('--> statement-breakpoint',';'));
}
await c.end();
"

# 4. Usuarios de prueba
bun -F @alina/db seed:users

# 5. App
bun -F web dev
```

Listo cuando `GET http://localhost:3001/login` responde 200. Usuarios y password en `AGENTS.md` (E2E Playwright Workflow).

## Servicios locales

| Servicio | URL                                                     |
| -------- | ------------------------------------------------------- |
| App      | http://localhost:3001                                   |
| API      | http://127.0.0.1:54321                                  |
| Studio   | http://127.0.0.1:54323                                  |
| DB       | postgresql://postgres:postgres@127.0.0.1:54322/postgres |

## Cambiar entre nube y local

`apps/web/.env` es el único archivo que decide a qué DB apunta todo (drizzle, seed, E2E). Guarda cada variante con sufijo y copia la que necesites:

```bash
cp apps/web/.env apps/web/.env.cloud.bak   # una vez, para no perder la nube
cp apps/web/.env.cloud.bak apps/web/.env    # volver a nube
cp apps/web/.env.example apps/web/.env      # volver a local
```

## Apagar

```bash
supabase stop   # desde packages/db; detiene los contenedores
```

## Gotchas

- Las pantallas en vivo (cocina, caja, mesera, admin) se refrescan por sondeo cada ~5 s; no dependen de Supabase Realtime.
- `0010_stock_corrections.sql` instala los triggers de versión del inventario. Aplícalo después de `db:push`: los conteos necesitan estos triggers para detectar operaciones intermedias, aunque la cantidad final vuelva a ser la misma.
- `0002_add_payment_method.sql` falla si el schema ya trae la columna (`db:push` la crea); por eso el paso 3 no la corre.
- Si `bun dev` levanta en otro puerto (3002, 3003…), un servidor viejo sigue ocupando el 3001: mátalo (`lsof -ti:3001 | xargs kill -9`) y reintenta.
- `seed:users` y `global-setup.ts` borran pedidos: nunca los apuntes a una DB compartida (ver Safety Notes en `AGENTS.md`).
