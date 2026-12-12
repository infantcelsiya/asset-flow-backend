const express = require('express');
const {
  getOrganization,
  updateOrganizationSettings,
  listDepartments,
  createDepartment,
  updateDepartment,
  getDepartmentDetails,
  listEmployees,
  createEmployee,
  updateEmployee,
} = require('../controllers/orgController');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const {
  updateOrgSettingsSchema,
  departmentSchema,
  createEmployeeSchema,
  updateEmployeeSchema,
} = require('../validators/orgValidator');

const router = express.Router();

router.use(authenticate);

router.get('/settings', getOrganization);
router.put(
  '/settings',
  authorizeRoles('Admin'),
  validate(updateOrgSettingsSchema),
  updateOrganizationSettings
);

router.get('/departments', listDepartments);
router.post(
  '/departments',
  authorizeRoles('Admin'),
  validate(departmentSchema),
  createDepartment
);
router.put(
  '/departments/:id',
  authorizeRoles('Admin'),
  validate(departmentSchema.partial()),
  updateDepartment
);
router.get(
  '/departments/:id',
  authorizeRoles('Admin', 'Asset Manager', 'Department Head'),
  getDepartmentDetails
);

router.get('/employees', listEmployees);
router.post(
  '/employees',
  authorizeRoles('Admin'),
  validate(createEmployeeSchema),
  createEmployee
);
router.put(
  '/employees/:id',
  authorizeRoles('Admin'),
  validate(updateEmployeeSchema),
  updateEmployee
);

module.exports = router;
