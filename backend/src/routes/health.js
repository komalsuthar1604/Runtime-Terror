'use strict';

const express = require('express');

function healthRouter() {
  const router = express.Router();
  router.get('/', (req, res) => res.json({ ok: true }));
  return router;
}

module.exports = { healthRouter };
