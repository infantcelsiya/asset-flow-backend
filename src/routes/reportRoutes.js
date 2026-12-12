const express = require('express');
const { getReport } = require('../controllers/reportController');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(authenticate);
router.use(authorizeRoles('Admin', 'Asset Manager', 'Department Head'));

router.get('/:type', getReport);

module.exports = router;
