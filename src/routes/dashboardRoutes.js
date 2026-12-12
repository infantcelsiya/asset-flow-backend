const express = require('express');
const { getDashboardData } = require('../controllers/dashboardController');
const { authenticate } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(authenticate);
router.get('/', getDashboardData);

module.exports = router;
