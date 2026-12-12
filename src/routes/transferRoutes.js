const express = require('express');
const {
  requestTransfer,
  listTransfers,
  reviewTransfer,
} = require('../controllers/transferController');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const {
  createTransferSchema,
  reviewTransferSchema,
} = require('../validators/operationsValidator');

const router = express.Router();

router.use(authenticate);

router.get('/', listTransfers);
router.post('/', validate(createTransferSchema), requestTransfer);
router.post(
  '/:id/review',
  authorizeRoles('Admin', 'Asset Manager', 'Department Head'),
  validate(reviewTransferSchema),
  reviewTransfer
);

module.exports = router;
