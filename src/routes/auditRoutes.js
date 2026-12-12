const express = require('express');
const {
  createAudit,
  listAudits,
  getAuditDetails,
  verifyAuditItem,
  closeAudit,
  markMissingAssetLost,
} = require('../controllers/auditController');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { upload, setUploadFolder } = require('../middleware/uploadMiddleware');
const {
  createAuditSchema,
  verifyAuditItemSchema,
} = require('../validators/maintenanceAuditValidator');

const router = express.Router();

router.use(authenticate);
router.use(authorizeRoles('Admin', 'Asset Manager'));

router.get('/', listAudits);
router.get('/:id', getAuditDetails);
router.post('/', validate(createAuditSchema), createAudit);
router.post(
  '/:id/items/:itemId/verify',
  setUploadFolder('audits'),
  upload.single('evidence'),
  validate(verifyAuditItemSchema),
  verifyAuditItem
);
router.post('/:id/close', closeAudit);
router.post('/:id/items/:itemId/mark-lost', markMissingAssetLost);

module.exports = router;
