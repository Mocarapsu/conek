# Fix Sales Not Appearing in DB
Status: [In Progress]

1. [x] Analyze files ✓
2. [ ] Edit `conekta-node/db.js`: Change DB_NAME='pagina'
3. [ ] Start Node server: cd conekta-node && npm start (ngrok for webhook)
4. [ ] Edit `ajax/venta.php`: Remove crearVenta() call in 'crear'; return cart_snapshot
5. [ ] Edit `js/app.js`: Add cart_snapshot to Conekta metadata in compra
6. [ ] Edit `conekta-node/lib/saleCreator.js`: Use metadata.ref as id_venta_ref, update estatus='pagada' if exists
7. [ ] Create conekta_payments table in pagina DB
8. [ ] Test payment flow, check ventas table
9. [ ] Clean orphan 'pendiente' sales
