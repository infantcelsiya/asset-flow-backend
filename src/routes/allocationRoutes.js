const express = require('express');
const {
  allocateAsset,
  listAllocations,
  returnAsset,
} = require('../controllers/allocationController');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const {
  createAllocationSchema,
  returnAllocationSchema,
} = require('../validators/operationsValidator');

const router = express.Router();

router.use(authenticate);

router.get('/', listAllocations);
router.post(
  '/',
  authorizeRoles('Admin', 'Asset Manager'),
  validate(createAllocationSchema),
  allocateAsset
);
router.post(
  '/:id/return',
  authorizeRoles('Admin', 'Asset Manager'),
  validate(returnAllocationSchema),
  returnAsset
);

module.exports = router;
