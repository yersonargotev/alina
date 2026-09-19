# Corte de inventario

Procedimiento para operadores. Aplícalo solo sobre un destino descartable
durante el ensayo, y sobre producción únicamente con autorización explícita.

## Qué no hace este corte

- No copia el contador de cocina a existencias físicas.
- No supone que un contador de cocina representa insumos.
- No cancela pedidos abiertos.
- No vuelve a descontar un pedido que ya bajó el contador anterior.
- No inventa lotes, fechas, costos ni precios faltantes.
- Restaurar una copia anterior de la base de datos **no** es un rollback de la
  aplicación.

## Antes de escribir

1. Abre **Inventario → Corte de inventario** y revisa cada producto, incluida la
   cantidad **cero**. Un contador nulo es sin seguimiento a propósito; no lo
   conviertas en existencias salvo decisión explícita.
2. Los productos con contador (cero o más) deben vincularse a un artículo físico
   o a una receta. El tipo de entrega (cocina o listo) no cambia esa regla.
3. Si un artículo entra como insumo de receta, registra su apertura en
   inventario. No uses el contador del producto de cocina como cantidad de
   harina, leche u otro insumo.
4. Resuelve en el flujo autorizado los pedidos ya descontados del contador
   anterior. No se cancelan solos ni se vuelven a descontar. Un pedido de
   cocina pendiente se puede cancelar; uno listo se cobra y entrega. El
   cierre se niega mientras quede uno abierto.
5. Registra la apertura física con recepciones o conteos:
   - cantidad real contada;
   - lotes y fechas solo si existen;
   - costo nulo si no hay factura o costo conocido;
   - el historial de precios ya registrado se conserva; no completes huecos.
6. Activa la vinculación de cada producto. Desde ese momento el contador
   anterior deja de escribir. Un artículo físico tiene un solo escritor.

## Cierre

Cuando la revisión no tenga pendientes, cierra el corte. Los productos sin
contador quedan marcados **sin inventario**. El formulario de admin deja de
tratar el contador anterior como autoridad.

## Rollback

- **Antes de pedidos, producción, porciones o retiros nuevos posteriores al
  cierre:** se puede revertir el cierre. Si un artículo aún no tiene reservas
  ni movimientos operativos, se puede deshacer su vinculación. Las recepciones
  de apertura se conservan en el artículo físico. Movimientos anteriores al
  cierre no impiden revertir la marca de corte.
- **Después de movimientos nuevos posteriores al cierre:** no reviertas a una
  copia anterior de la base. Conserva esos movimientos y corrige con el flujo
  de inventario.

## Comprobación

Ensayo mínimo después del cierre: recepción → producción o porciones → venta
inmediata o encargo → revisión, cobro y entrega → reportes de cantidad, valor,
lote e historial, con cuadratura de caja entre sesiones.
