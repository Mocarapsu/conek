
const express = require('express');
const path = require('path');
const { startWorker } = require('./workers/conektaStatusWorker');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const app = express();
const PORT = Number(process.env.PORT || 3000);

// healthcheck
app.get('/health', (_req, res) => res.status(200).send('ok'));

// webhook (raw body handling is inside the router)
// ⚠️  IMPORTANTE: debe coincidir con la URL registrada en panel.conekta.com
//     La URL completa en Conekta debe ser: https://xxxx.ngrok-free.app/webhook/conekta
app.use('/webhook/conekta', require('./webhooks/conekta'));

app.listen(PORT, () => {
  console.log(`[conekta-webhook] listening on port ${PORT}`);
});

// Iniciar worker
startWorker();