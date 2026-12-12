const Organization = require('../models/Organization');
const Department = require('../models/Department');
const User = require('../models/User');
const Asset = require('../models/Asset');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');
const { sanitizeUser } = require('./authController');
const { logActivity } = require('../services/activityLogService');

const getOrganization = asyncHandler(async (req, res) => {
  const organization = await Organization.findById(req.user.organization._id).lean();
  return sendSuccess(res, 200, 'Organization retrieved', { organization });
});

const updateOrganizationSettings = asyncHandler(async (req, res) => {
  const {
    name,
    requireEmployeeApproval,
    requireDepartmentHeadApprovalForTransfers,
    lowStockThreshold,
  } = req.body;

  const org = await Organization.findById(req.user.organization._id);
  if (!org) throw new AppError('Organization not found', 404);

  if (name !== undefined) org.name = name;
  if (requireEmployeeApproval !== undefined) {
    org.settings.requireEmployeeApproval = requireEmployeeApproval;
  }
  if (requireDepartmentHeadApprovalForTransfers !== undefined) {
    org.settings.requireDepartmentHeadApprovalForTransfers =
      requireDepartmentHeadApprovalForTransfers;
  }
  if (lowStockThreshold !== undefined) {
    org.settings.lowStockThreshold = lowStockThreshold;
  }

  await org.save();

  await logActivity({
    organization: org._id,
    user: req.user._id,
    action: 'Updated organization settings',
    module: 'organization',
    recordId: org._id,
  });

  return sendSuccess(res, 200, 'Organization settings updated', { organization: org });
});

const listDepartments = asyncHandler(async (req, res) => {
  const departments = await Department.find({
    organization: req.user.organization._id,
  })
    .populate('head', 'fullName email role')
    .sort({ name: 1 })
    .lean();

  const counts = await User.aggregate([
    { $match: { organization: req.user.organization._id, department: { $ne: null } } },
    { $group: { _id: '$department', employeeCount: { $sum: 1 } } },
  ]);

  const assetCounts = await Asset.aggregate([
    { $match: { organization: req.user.organization._id, department: { $ne: null } } },
    { $group: { _id: '$department', assetCount: { $sum: 1 } } },
  ]);

  const empMap = new Map(counts.map((c) => [c._id.toString(), c.employeeCount]));
  const astMap = new Map(assetCounts.map((c) => [c._id.toString(), c.assetCount]));

  const enriched = departments.map((d) => ({
    ...d,
    employeeCount: empMap.get(d._id.toString()) || 0,
    assetCount: astMap.get(d._id.toString()) || 0,
  }));

  return sendSuccess(res, 200, 'Departments retrieved', { departments: enriched });
});

const createDepartment = asyncHandler(async (req, res) => {
  const { name, code, description, headId } = req.body;
  const orgId = req.user.organization._id;

  const existing = await Department.findOne({
    organization: orgId,
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
  });

  if (existing) {
    throw new AppError('A department with this name already exists in your organization', 409);
  }

  if (headId) {
    const headUser = await User.findOne({ _id: headId, organization: orgId });
    if (!headUser) throw new AppError('Selected Department Head not found', 404);
  }

  const department = await Department.create({
    name,
    code: code || name.slice(0, 4).toUpperCase(),
    description,
    organization: orgId,
    head: headId || null,
  });

  if (headId) {
    await User.findByIdAndUpdate(headId, {
      department: department._id,
      role: 'Department Head',
    });
  }

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Created department ${name}`,
    module: 'department',
    recordId: department._id,
  });

  const populated = await Department.findById(department._id).populate('head', 'fullName email role');
  return sendSuccess(res, 201, 'Department created', { department: populated });
});

const updateDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { name, code, description, headId } = req.body;
  const orgId = req.user.organization._id;

  const dept = await Department.findOne({ _id: id, organization: orgId });
  if (!dept) throw new AppError('Department not found', 404);

  if (name && name.toLowerCase() !== dept.name.toLowerCase()) {
    const duplicate = await Department.findOne({
      _id: { $ne: id },
      organization: orgId,
      name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });
    if (duplicate) {
      throw new AppError('Another department with this name already exists', 409);
    }
    dept.name = name;
  }

  if (code !== undefined) dept.code = code;
  if (description !== undefined) dept.description = description;

  if (headId !== undefined) {
    if (headId) {
      const headUser = await User.findOne({ _id: headId, organization: orgId });
      if (!headUser) throw new AppError('Selected Department Head not found', 404);
      dept.head = headId;
      await User.findByIdAndUpdate(headId, {
        department: dept._id,
        role: headUser.role === 'Admin' ? 'Admin' : 'Department Head',
      });
    } else {
      dept.head = null;
    }
  }

  await dept.save();

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Updated department ${dept.name}`,
    module: 'department',
    recordId: dept._id,
  });

  const populated = await Department.findById(dept._id).populate('head', 'fullName email role');
  return sendSuccess(res, 200, 'Department updated', { department: populated });
});

const getDepartmentDetails = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const orgId = req.user.organization._id;

  if (req.user.role === 'Department Head' && req.user.department?._id?.toString() !== id) {
    throw new AppError('You can only view your own department details', 403);
  }

  const department = await Department.findOne({ _id: id, organization: orgId })
    .populate('head', 'fullName email phone')
    .lean();

  if (!department) throw new AppError('Department not found', 404);

  const [employees, assets] = await Promise.all([
    User.find({ organization: orgId, department: id })
      .select('fullName email phone role status employeeId')
      .sort({ fullName: 1 })
      .lean(),
    Asset.find({ organization: orgId, department: id })
      .select('assetTag name category status trackingType availableQuantity totalQuantity location')
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  return sendSuccess(res, 200, 'Department details retrieved', {
    department,
    employees,
    assets,
  });
});

const listEmployees = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { search = '', departmentId = '', role = '', status = '', page = 1, limit = 20 } = req.query;

  const query = { organization: orgId };

  if (req.user.role === 'Department Head') {
    query.department = req.user.department?._id || null;
  } else if (departmentId) {
    query.department = departmentId;
  }

  if (role) query.role = role;
  if (status) query.status = status;

  if (search) {
    const regex = new RegExp(search.trim(), 'i');
    query.$or = [{ fullName: regex }, { email: regex }, { employeeId: regex }];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

  const [users, total] = await Promise.all([
    User.find(query)
      .populate('department', 'name code')
      .populate('organization', 'name code')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum),
    User.countDocuments(query),
  ]);

  return sendSuccess(
    res,
    200,
    'Employees retrieved',
    { employees: users.map(sanitizeUser) },
    { total, page: pageNum, totalPages: Math.ceil(total / limitNum) || 1 }
  );
});

const createEmployee = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { fullName, email, phone, password, role, departmentId, employeeId, status } = req.body;

  const existing = await User.findOne({ email });
  if (existing) {
    throw new AppError('An account with this email already exists', 409);
  }

  if (departmentId) {
    const dept = await Department.findOne({ _id: departmentId, organization: orgId });
    if (!dept) throw new AppError('Department not found in your organization', 404);
  }

  const user = await User.create({
    fullName,
    email,
    phone,
    password,
    role,
    organization: orgId,
    department: departmentId || null,
    employeeId,
    status,
  });

  if (role === 'Department Head' && departmentId) {
    await Department.findByIdAndUpdate(departmentId, { head: user._id });
  }

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Added employee ${fullName} (${role})`,
    module: 'employee',
    recordId: user._id,
  });

  const populated = await User.findById(user._id)
    .populate('department', 'name code')
    .populate('organization', 'name code');

  return sendSuccess(res, 201, 'Employee created', { employee: sanitizeUser(populated) });
});

const updateEmployee = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const orgId = req.user.organization._id;
  const { fullName, phone, role, departmentId, employeeId, status } = req.body;

  const user = await User.findOne({ _id: id, organization: orgId });
  if (!user) throw new AppError('Employee not found', 404);

  if (departmentId) {
    const dept = await Department.findOne({ _id: departmentId, organization: orgId });
    if (!dept) throw new AppError('Department not found', 404);
    user.department = departmentId;
  } else if (departmentId === null || departmentId === '') {
    user.department = null;
  }

  if (fullName !== undefined) user.fullName = fullName;
  if (phone !== undefined) user.phone = phone;
  if (role !== undefined) user.role = role;
  if (employeeId !== undefined) user.employeeId = employeeId;
  if (status !== undefined) user.status = status;

  await user.save();

  if (user.role === 'Department Head' && user.department) {
    await Department.findByIdAndUpdate(user.department, { head: user._id });
  }

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Updated employee ${user.fullName}`,
    module: 'employee',
    recordId: user._id,
  });

  const populated = await User.findById(user._id)
    .populate('department', 'name code')
    .populate('organization', 'name code');

  return sendSuccess(res, 200, 'Employee updated', { employee: sanitizeUser(populated) });
});

module.exports = {
  getOrganization,
  updateOrganizationSettings,
  listDepartments,
  createDepartment,
  updateDepartment,
  getDepartmentDetails,
  listEmployees,
  createEmployee,
  updateEmployee,
};
