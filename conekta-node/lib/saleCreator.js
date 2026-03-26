// saleCreator.js — adaptado para la BD "pagina"
// Tablas: ventas, ventas_detalle, ticket, ticket_detalles, productos

function parseJsonSafe(val) {
  try { return JSON.parse(val); } catch { return null; }
}

async function createSaleIfNeeded(conn, paymentRow) {
  // 1. Intentamos leer el ID normal (Cambiamos const por let para poder modificarlo)
  let ventaId = Number(paymentRow.venta_id || 0);

  // 2. EL TRUCO: Si dice NULL, sacamos el número de la referencia (ej: "venta_41_abc")
  if (!ventaId && paymentRow.reference && paymentRow.reference.includes('venta_')) {
    ventaId = Number(paymentRow.reference.split('_')[1]); // Esto extrae el "41"
  }

  // 3. Ahora sí, actualizamos a lo desgraciado
  if (ventaId) {
    // 1. Actualiza la tabla ventas
    await conn.execute(
      `UPDATE ventas SET estatus = 'pagada' WHERE id_venta = ? LIMIT 1`,
      [ventaId]
    );
    
    // 2. Usamos LA REFERENCIA en lugar del ID, esto no falla jamás
    await conn.execute(
      `UPDATE conekta_payments SET venta_id = ? WHERE reference = ? LIMIT 1`,
      [ventaId, paymentRow.reference]
    );
    
    console.log(`[saleCreator] Venta ${ventaId} forzada a pagada exitosamente.`);
    return ventaId;
  }

  // ── Leer cart_snapshot ───────────────────────────────────────
  const cartSnapshot = parseJsonSafe(paymentRow.cart_snapshot || '{}') || {};
  const meta         = parseJsonSafe(paymentRow.metadata    || '{}') || {};
  const context      = (meta && typeof meta === 'object' && meta.context) ? meta.context : {};

  // cart_snapshot puede ser { items: {id:qty} } o directo {id:qty}
  const wrappedItems = cartSnapshot.items;
  const itemsMap     = (wrappedItems && typeof wrappedItems === 'object') ? wrappedItems : cartSnapshot;

  if (!itemsMap || !Object.keys(itemsMap).length) {
    console.warn('[saleCreator] sin items en cart_snapshot', { paymentId: paymentRow.id });
    return null;
  }

  // Parsear {id_producto: cantidad}
  const parsedItems = {};
  for (const [pid, qty] of Object.entries(itemsMap)) {
    const pidNum = Number(pid);
    const qtyNum = Number(qty);
    if (Number.isFinite(pidNum) && pidNum > 0 && qtyNum > 0)
      parsedItems[pidNum] = Math.max(1, qtyNum);
  }
  const productIds = Object.keys(parsedItems).map(Number);
  if (!productIds.length) {
    console.warn('[saleCreator] items invalidos', { paymentId: paymentRow.id });
    return null;
  }

  // ── Obtener precios de la BD ─────────────────────────────────
  const placeholders = productIds.map(() => '?').join(',');
  const [prodRows] = await conn.query(
    `SELECT id_producto, nombre, precio FROM productos WHERE id_producto IN (${placeholders})`,
    productIds
  );
  if (!prodRows.length) {
    console.warn('[saleCreator] productos no encontrados', { productIds, paymentId: paymentRow.id });
    return null;
  }

  const priceMap = new Map(prodRows.map(r => [Number(r.id_producto), { precio: Number(r.precio), nombre: r.nombre }]));

  const detalles = [];
  for (const pid of productIds) {
    const prod = priceMap.get(pid);
    if (!prod) continue;
    const qty = parsedItems[pid];
    detalles.push({ id_producto: pid, nombre: prod.nombre, cantidad: qty, precio: prod.precio });
  }
  if (!detalles.length) {
    console.warn('[saleCreator] sin detalles validos', { paymentId: paymentRow.id });
    return null;
  }

  // ── id_usuario ───────────────────────────────────────────────
  const id_usuario = Number(context.usuario_id ?? paymentRow.id_usuario ?? 1) || 1;

  // ── Crear venta (Si no existía antes) ────────────────────────
  const [ventaResult] = await conn.execute(
    `INSERT INTO ventas (id_usuario, fecha, estatus) VALUES (?, NOW(), 'pagada')`,
    [id_usuario]
  );
  const newVentaId = ventaResult.insertId;
  console.log('[saleCreator] venta creada', { newVentaId, paymentId: paymentRow.id });

  // ── Detalle de venta ─────────────────────────────────────────
  for (const d of detalles) {
    await conn.execute(
      `INSERT INTO ventas_detalle (id_venta, id_producto, cantidad) VALUES (?, ?, ?)`,
      [newVentaId, d.id_producto, d.cantidad]
    );
    // Reducir stock
    await conn.execute(
      `UPDATE productos SET stock = stock - ? WHERE id_producto = ?`,
      [d.cantidad, d.id_producto]
    );
  }

  // ── Crear ticket ─────────────────────────────────────────────
  const [ticketResult] = await conn.execute(
    `INSERT INTO ticket (id_venta) VALUES (?)`,
    [newVentaId]
  );
  const newTicketId = ticketResult.insertId;

  // ── Detalle de ticket ─────────────────────────────────────────
  for (const d of detalles) {
    const importe = d.precio * d.cantidad;
    await conn.execute(
      `INSERT INTO ticket_detalles (id_ticket, nombre_producto, cantidad, precio, importe) VALUES (?, ?, ?, ?, ?)`,
      [newTicketId, d.nombre, d.cantidad, d.precio, importe]
    );
  }

  // ── Actualizar conekta_payments con ticket e id_venta ─────────
  await conn.execute(
    `UPDATE conekta_payments SET id_ticket = ?, venta_id = ? WHERE id = ? LIMIT 1`,
    [newTicketId, newVentaId, paymentRow.id]
  );

  console.log('[saleCreator] ticket creado', { newTicketId, newVentaId });
  return newVentaId;
}

module.exports = { createSaleIfNeeded };