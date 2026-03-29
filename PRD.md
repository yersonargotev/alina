# PRD Técnica — Productos ready_to_serve + entrega parcial formal

## 1. Título

Soporte para productos listos para entregar (ready_to_serve) y entrega parcial formal por ítem

———

## 2. Contexto técnico actual

Verificado en el código actual:

- El producto no tiene un campo para definir tipo de fulfillment
  - packages/db/src/schema/pos.ts
- El flujo está centrado en cocina y estados agregados del pedido
  - packages/api/src/lib/order-state-machine.ts
- Cocina asume que los pedidos activos relevantes pasan por su tablero
  - apps/web/src/routes/cocina/index.tsx
- Mesera crea pedidos sin distinguir productos listos vs productos con preparación
  - apps/web/src/routes/mesera/nuevo-pedido.tsx
- Caja cobra cuando el pedido llega a delivered
  - flujo actual alineado con order-state-machine.ts

### Conclusión técnica

El sistema actual está modelado como si todos los ítems compartieran el mismo ciclo operativo.
Este requerimiento obliga a migrar hacia un modelo donde:

- el producto define su modo de fulfillment,
- el ítem tiene estado propio,
- el pedido deriva su estado desde los ítems,
- y pago depende de entrega total.

———

## 3. Problema técnico

Hoy el sistema mezcla demasiado en una sola línea de estados:

- preparación,
- disponibilidad,
- entrega,
- cobro.

Eso funciona mientras todos los productos se comportan igual.
Pero en cuanto introduces productos ya listos y entrega parcial, ese modelo deja de representar la realidad.

———

## 4. Objetivo técnico

Rediseñar el modelo de fulfillment de pedidos para soportar:

1. productos que no requieren cocina,
2. entrega parcial formal por ítem,
3. estado agregado del pedido derivado desde sus ítems,
4. cobro solo después de entrega total.

———

## 5. Decisiones cerradas

### 5.1 Modelo de producto

Se agregará un campo:

fulfillmentMode

Valores:

- kitchen_required
- ready_to_serve

### 5.2 Entrega parcial

Se modelará formalmente a nivel de ítem.

### 5.3 Regla de cobro

Caja solo puede cobrar cuando todos los ítems estén entregados.

### 5.4 Pedidos solo con productos listos

Si todos los ítems son ready_to_serve, el pedido queda ready automáticamente.

———

## 6. Alcance

## Incluye

- cambios en modelo de producto,
- cambios en modelo de order item,
- derivación de estado agregado del pedido,
- exclusión de ítems ready_to_serve del tablero de cocina,
- UI para marcar entrega por ítem,
- bloqueo de pago hasta entrega total,
- reportes segmentados por fulfillment mode,
- métricas de entrega parcial.

## No incluye

- pago parcial,
- división de factura,
- estaciones múltiples de preparación,
- split de pedido en múltiples órdenes,
- reestructuración total de reportes históricos previos.

———

## 7. Modelo de dominio propuesto

## 7.1 Entidad Product

### Nuevos atributos

- fulfillmentMode: "kitchen_required" | "ready_to_serve"

### Reglas

- kitchen_required: el ítem requiere flujo de cocina
- ready_to_serve: el ítem no aparece en cocina y queda listo para entregar desde su creación

———

## 7.2 Entidad OrderItem

El modelo debe dejar de ser solo “estado de preparación”.

### Propuesta

Separar explícitamente dos dimensiones:

#### A. Preparation status

type PreparationStatus =
| "not_required"
| "pending"
| "preparing"
| "ready";

#### B. Delivery status

type DeliveryStatus =
| "pending_delivery"
| "delivered";

### Reglas

- Si el producto es ready_to_serve, el ítem nace con:
  - preparationStatus = "not_required"
  - deliveryStatus = "pending_delivery"
- Si el producto es kitchen_required, el ítem nace con:
  - preparationStatus = "pending"
  - deliveryStatus = "pending_delivery"

### Observación importante

NO recomiendo sobrecargar el campo actual status del ítem para representar todo.
Eso sería una mala decisión.
Lo correcto es separar conceptos.

———

## 7.3 Entidad Order

El pedido debe tener un estado agregado derivado.

### Estado agregado recomendado

type OrderStatus =
| "pending"
| "in_progress"
| "partially_ready"
| "ready"
| "partially_delivered"
| "delivered"
| "paid"
| "cancelled";

### Semántica

- pending: ningún ítem de cocina ha empezado, y no hay nada entregado
- in_progress: al menos un ítem de cocina está en preparación
- partially_ready: hay ítems listos para entregar, pero no todos
- ready: todos los ítems están listos para entregar, ninguno o no todos entregados
- partially_delivered: algunos ítems ya fueron entregados, pero no todos
- delivered: todos los ítems fueron entregados
- paid: pedido cobrado
- cancelled: pedido cancelado

> Si quieres una recomendación arquitectónica fuerte: el OrderStatus debería ser derivado desde los ítems, no arbitrariamente actualizado desde varios puntos
> del sistema.

———

## 8. Reglas de derivación de estado agregado

## 8.1 Definiciones

Un ítem está ready for delivery si:

- preparationStatus = "ready" o
- preparationStatus = "not_required"

Un ítem está delivered si:

- deliveryStatus = "delivered"

———

## 8.2 Reglas de cálculo del pedido

### Caso A — Todos los ítems entregados

→ order.status = "delivered"

### Caso B — Algunos entregados, no todos

→ order.status = "partially_delivered"

### Caso C — Ningún ítem entregado, todos listos para entrega

→ order.status = "ready"

### Caso D — Ningún ítem entregado, algunos listos para entrega, otros no

→ order.status = "partially_ready"

### Caso E — Existe al menos un ítem preparing

→ order.status = "in_progress"

### Caso F — Todos los ítems de cocina siguen pending, y no hay ítems listos entregables todavía

→ order.status = "pending"

———

## 9. Reglas funcionales detalladas

## 9.1 Creación de pedido

### Escenario 1 — Solo ready_to_serve

Al crear el pedido:

- no se envía nada a cocina,
- todos los ítems nacen como listos para entrega,
- el pedido queda automáticamente en ready.

### Escenario 2 — Solo kitchen_required

Al crear el pedido:

- todos los ítems nacen en pending,
- el pedido queda en pending.

### Escenario 3 — Pedido mixto

Al crear el pedido:

- ítems ready_to_serve quedan listos para entrega,
- ítems kitchen_required quedan pending,
- el pedido debe quedar partially_ready.

———

## 9.2 Cocina

Cocina solo ve ítems:

- de productos kitchen_required
- no entregados
- cuya preparación no haya terminado o requiera seguimiento

### Acciones de cocina

- pending -> preparing
- preparing -> ready

### Restricción

Cocina no puede:

- marcar entrega,
- cobrar,
- ver productos ready_to_serve como trabajo pendiente.

———

## 9.3 Mesera

Mesera debe poder:

### A. Ver por ítem

- tipo de fulfillment,
- estado de preparación,
- estado de entrega.

### B. Ejecutar acciones

- marcar ítem como entregado,
- marcar múltiples ítems como entregados,
- visualizar que un pedido está parcialmente entregado.

### Restricciones

Mesera no debe poder marcar como entregado un ítem que:

- sigue pending,
- sigue preparing.

Sí debe poder marcar como entregado un ítem que:

- está ready, o
- está not_required.

———

## 9.4 Caja

Caja puede visualizar:

- total del pedido,
- estado agregado,
- cantidad de ítems entregados vs total.

### Regla crítica

Caja solo puede procesar pago si order.status = "delivered".

### Restricción

Si el pedido está:

- pending
- in_progress
- partially_ready
- ready
- partially_delivered

entonces:

- el pago debe bloquearse.

———

## 10. Cambios de API esperados

## 10.1 Products API

### Cambios

- products.create
- products.update

### Nuevo campo

- fulfillmentMode

### Validaciones

- valor obligatorio
- default recomendado: kitchen_required

———

## 10.2 Orders API

### Crear pedido

Al crear ítems:

- snapshotear también fulfillmentMode del producto, o derivarlo al momento de construir el ítem.

> RECOMIENDO snapshotearlo en el ítem.
> ¿Por qué? Porque el pedido debe preservar la verdad histórica aunque luego cambies el producto.

### Update item preparation status

Debe aplicar solo a ítems kitchen_required.

### Nueva mutación recomendada

orders.markItemsDelivered

Input sugerido:

{
orderId: string;
itemIds: string[];
}

### Reglas

- todos los ítems deben pertenecer al pedido,
- todos deben estar listos para entrega,
- ninguno debe estar ya entregado.

### Efecto

- actualiza deliveryStatus de ítems,
- recalcula order.status.

———

## 11. Persistencia / cambios de schema

## 11.1 Product

Agregar:

- fulfillment_mode

## 11.2 Order item

Agregar:

- preparation_status
- delivery_status
- snapshot de fulfillment_mode recomendado

### Opción recomendada

order_item.fulfillment_mode
order_item.preparation_status
order_item.delivery_status

### Por qué

Porque evita depender de joins o del estado actual del producto para interpretar pedidos históricos.

———

## 12. UI / UX técnica

## 12.1 Admin — productos

Agregar selector:

- Requiere cocina
- Listo para entregar

## 12.2 Mesera — nuevo pedido

Mostrar badge por producto:

- Listo
- Cocina

## 12.3 Mesera — detalle de mesa/pedido

Mostrar por ítem:

- preparación,
- entrega,
- acciones de entrega.

Ejemplos de etiquetas:

- Listo para entregar
- En preparación
- Entregado

## 12.4 Cocina

Filtrar ítems ready_to_serve fuera del tablero.

## 12.5 Caja

Mostrar:

- 3/5 ítems entregados
- Pago bloqueado hasta entrega completa

———

## 13. Notificaciones

## Requerimientos

- No notificar a cocina por ítems ready_to_serve
- Seguir notificando eventos de preparación para ítems de cocina
- Evaluar nuevo evento:
  - partial_delivery
  - o simplemente recalcular UI sin evento dedicado

### Recomendación

Primera fase:

- no crear evento de notificación separado para entrega parcial,
- usar realtime por cambio en order_item.

———

## 14. Reportes y métricas

## Nuevas dimensiones

- ventas por fulfillmentMode
- ítems vendidos por fulfillmentMode
- pedidos solo ready_to_serve
- pedidos mixtos
- tiempo a primer entregado
- tiempo a entrega total
- tasa de entrega parcial

———

## 15. Historias de usuario

### HU-01 — Admin configura fulfillment

Como admin
quiero definir si un producto requiere cocina o no
para que el sistema refleje el flujo real del negocio.

### HU-02 — Mesera crea pedido mixto

Como mesera
quiero que un pedido con productos listos y productos de cocina se procese correctamente
para entregar de inmediato lo que ya está disponible sin perder trazabilidad.

### HU-03 — Cocina ve solo su trabajo real

Como cocina
quiero ver únicamente los ítems que requieren preparación
para evitar ruido operativo.

### HU-04 — Mesera registra entrega parcial

Como mesera
quiero marcar ítems específicos como entregados
para reflejar la entrega real al cliente.

### HU-05 — Caja cobra solo entrega total

Como caja
quiero cobrar solo pedidos totalmente entregados
para mantener consistencia operativa y contable.

### HU-06 — Administración analiza métricas separadas

Como administrador
quiero distinguir productos listos vs productos con cocina
para analizar mejor la operación.

———

## 16. Criterios de aceptación técnicos

### AC-01

Dado un producto nuevo, cuando admin lo crea, entonces puede seleccionar fulfillmentMode.

### AC-02

Dado un producto ready_to_serve, cuando se crea un pedido con ese producto, entonces el ítem no aparece en cocina.

### AC-03

Dado un pedido con solo ítems ready_to_serve, cuando se crea, entonces el pedido queda en ready.

### AC-04

Dado un pedido mixto, cuando se crea, entonces los ítems ready_to_serve quedan listos para entrega y los demás entran a cocina.

### AC-05

Dado un ítem no listo, cuando mesera intenta marcarlo como entregado, entonces el sistema rechaza la acción.

### AC-06

Dado un ítem listo para entrega, cuando mesera lo marca como entregado, entonces su deliveryStatus pasa a delivered.

### AC-07

Dado un pedido con algunos ítems entregados y otros no, entonces el pedido queda en partially_delivered.

### AC-08

Dado un pedido con todos los ítems entregados, entonces el pedido queda en delivered.

### AC-09

Dado un pedido no completamente entregado, cuando caja intenta cobrar, entonces el sistema bloquea el pago.

### AC-10

Dado un pedido completamente entregado, cuando caja cobra, entonces el pedido pasa a paid.

———

## 17. Riesgos técnicos

1. Migrar desde un modelo de estado único a uno derivado
2. Compatibilidad con lógica existente de notificaciones
3. Cambios en tests del state machine
4. Complejidad adicional en UI de mesera
5. Posible duplicación de reglas entre backend y frontend si no se centraliza bien

———

## 18. Recomendaciones de arquitectura

1. Mover la verdad al backend
   - el backend valida y deriva estado agregado
2. Snapshotear fulfillment en order item
   - evita corrupción histórica
3. Separar preparación y entrega
   - FUNDAMENTAL
4. Derivar estado agregado
   - no mantenerlo manualmente en múltiples lugares sin una función central
5. Crear funciones puras de derivación
   - ejemplo:

   deriveOrderStatus(items)
   isItemReadyForDelivery(item)
   canOrderBePaid(order, items)

———

## 19. Secuencia sugerida de implementación

### Fase 1

- schema de producto
- schema de order item
- derivación de estados
- creación de pedidos con nuevos defaults

### Fase 2

- cocina filtra correctamente
- mesera ve indicadores
- mesera marca ítems entregados

### Fase 3

- caja bloquea pago hasta entrega total
- reportes y métricas nuevas
- ajustes de notificaciones

———
