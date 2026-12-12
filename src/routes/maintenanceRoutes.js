const express = require('express');
const {
  submitMaintenance,
  listMaintenance,
  reviewMaintenance,
  assignTechnician,
  updateMaintenanceProgress,
} = require('../controllers/maintenanceController');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { upload, setUploadFolder } = require('../middleware/uploadMiddleware');
const {
  createMaintenanceSchema,
  reviewMaintenanceSchema,
  assignTechnicianSchema,
  updateMaintenanceProgressSchema,
} = require('../validators/maintenanceAuditValidator');

const router = express.Router();

router.use(authenticate);

router.get('/', listMaintenance);
router.post(
  '/',
  setUploadFolder('maintenance'),
  upload.single('evidence'),
  validate(createMaintenanceSchema),
  submitMaintenance
);
router.post(
  '/:id/review',
  authorizeRoles('Admin', 'Asset Manager'),
  validate(reviewMaintenanceSchema),
  reviewMaintenance
);
router.post(
  '/:id/assign-technician',
  authorizeRoles('Admin', 'Asset Manager'),
  validate(assignTechnicianSchema),
  assignTechnician
);
router.post(
  '/:id/progress',
  authorizeRoles('Admin', 'Asset Manager'),
  validate(updateMaintenanceProgressSchema),
  updateMaintenanceProgress
);

module.exports = router;
